import type { Request, Response } from "express";
import path from "path";
import { fileURLToPath } from "node:url";
import { RegistroVacacionesService } from "../service/RegistroVacacionesService.ts";
import { NotificacionAusenciaService } from "../service/NotificacionAusenciaService.ts";
import { NotificacionEtapaService } from "../service/NotificacionEtapaService.ts";
import { AuthService } from "../service/AuthService.ts";
import { guardarPdfYEvidenciasEnCarpeta } from "../service/generarExpedientePdf.ts";
import { generarReporteGeneralZip } from "../service/generarReporteGeneralZip.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FilaAusenciaNormalizada {
  fecha: string;
  horario: string;
  dias: number;
  cantidadTexto: string;
  tipoPermiso: string;
  motivo: string;
}

export class SolicitudController {
  private readonly registroService: RegistroVacacionesService;
  private readonly notificacionService: NotificacionAusenciaService;
  private readonly etapaService: NotificacionEtapaService;
  private readonly authService: AuthService;
  private readonly carpetaExpedientesBase = path.resolve(
    __dirname,
    "../../uploads/expedientes"
  );

  constructor(
    registroService = new RegistroVacacionesService(),
    notificacionService = new NotificacionAusenciaService(),
    etapaService = new NotificacionEtapaService(),
    authService = new AuthService()
  ) {
    this.registroService = registroService;
    this.notificacionService = notificacionService;
    this.etapaService = etapaService;
    this.authService = authService;
  }

  private extraerNumeroPositivo(valor: unknown): number {
    if (typeof valor === "number") {
      return Number.isFinite(valor) && valor > 0 ? valor : 0;
    }

    if (typeof valor === "string") {
      const limpio = valor.trim().replace(",", ".");
      if (!limpio) return 0;

      const directo = Number(limpio);
      if (Number.isFinite(directo) && directo > 0) return directo;

      const match = limpio.match(/(\d+(?:\.\d+)?)/);
      if (match) {
        const num = Number(match[1]);
        if (Number.isFinite(num) && num > 0) return num;
      }
    }

    return 0;
  }

  private formatearFechaLegible(valor: unknown): string {
    if (!valor) return "";

    if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
      const d = String(valor.getUTCDate()).padStart(2, "0");
      const m = String(valor.getUTCMonth() + 1).padStart(2, "0");
      const y = valor.getUTCFullYear();
      return `${d}/${m}/${y}`;
    }

    const texto = String(valor).trim();
    if (!texto) return "";

    const ddMmYyyy = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (ddMmYyyy) {
      return `${ddMmYyyy[1].padStart(2, "0")}/${ddMmYyyy[2].padStart(2, "0")}/${ddMmYyyy[3]}`;
    }

    const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;

    return texto;
  }

  private obtenerListaFilas(raw: Record<string, any>): any[] {
    const listas = [
      raw.detalle_ausencias,
      raw.detalleAusencias,
      raw.ausencias,
      raw.dias_detalle,
      raw.detalle,
      raw.filas,
      raw.fechas,
    ];

    for (const lista of listas) {
      if (Array.isArray(lista) && lista.length > 0) {
        return lista;
      }
      if (typeof lista === "string" && lista.trim().startsWith("[")) {
        try {
          const parsed = JSON.parse(lista);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        } catch {
          // Ignorar JSON inválido
        }
      }
    }

    return [];
  }

  private normalizarFilasAusencia(raw: Record<string, any>): FilaAusenciaNormalizada[] {
    const filasRaw = this.obtenerListaFilas(raw);
    const tipoDefault = String(
      raw.tipo_ausencia ?? raw.tipoAusencia ?? "Vacaciones"
    ).trim();
    const motivoDefault = String(raw.motivo ?? "—").trim();

    return filasRaw
      .map((item: any, idx: number): FilaAusenciaNormalizada | null => {
        if (typeof item === "string") {
          const fecha = this.formatearFechaLegible(item);
          if (!fecha) return null;
          return {
            fecha,
            horario: "Jornada completa (07:00 - 16:00)",
            dias: 1,
            cantidadTexto: "1 día",
            tipoPermiso: tipoDefault || "Vacaciones",
            motivo: motivoDefault || "—",
          };
        }

        if (!item || typeof item !== "object") return null;

        const fecha = this.formatearFechaLegible(
          item.fecha_ausencia ??
            item.fechaAusencia ??
            item.fecha_disfrute ??
            item.fecha ??
            ""
        );
        if (!fecha) return null;

        const horario = String(
          item.horario_ausencia ??
            item.horarioAusencia ??
            item.horario ??
            item.jornada ??
            "Jornada completa (07:00 - 16:00)"
        ).trim();

        const unidad = String(
          item.unidad_tiempo ?? item.unidadTiempo ?? "días"
        )
          .trim()
          .toLowerCase();
        const esHoras = unidad.startsWith("hora");

        const cantRaw =
          item.cantidad_solicitada ??
          item.cantidadSolicitada ??
          item.dias_tomados ??
          item.diasTomados ??
          item.dias ??
          item.horas ??
          item.numero_dias_horas ??
          null;

        const numCant = this.extraerNumeroPositivo(cantRaw);
        const descTexto = String(
          item.dias_horas_solicitadas ?? item.diasHorasSolicitadas ?? ""
        ).trim();

        const esMediaJornada =
          numCant === 0.5 ||
          (esHoras && numCant === 4) ||
          /media\s*jornada|medio\s*d[ií]a|0\.5|0,5|4\s*horas|08:00\s*[-–a]\s*12:00|13:00\s*[-–a]\s*17:00/i.test(
            `${horario} ${descTexto}`
          );

        const dias = esMediaJornada
          ? 0.5
          : numCant > 0
            ? esHoras
              ? Number((numCant / 8).toFixed(2))
              : numCant
            : 1;

        const cantidadTexto =
          descTexto ||
          (esMediaJornada
            ? "0.5 días (4 horas)"
            : numCant > 0
              ? `${numCant} ${esHoras ? (numCant === 1 ? "hora" : "horas") : numCant === 1 ? "día" : "días"}`
              : `${dias} ${dias === 1 ? "día" : "días"}`);

        const tipoPermiso = String(
          item.tipo_permiso ??
            item.tipoPermiso ??
            item.tipo_ausencia ??
            tipoDefault ??
            "Vacaciones"
        ).trim();

        const motivo = String(
          item.motivo ?? motivoDefault ?? "—"
        ).trim();

        return {
          fecha: fecha || `Fecha #${idx + 1}`,
          horario: horario || "—",
          dias,
          cantidadTexto,
          tipoPermiso: tipoPermiso || "Vacaciones",
          motivo: motivo || "—",
        };
      })
      .filter((x): x is FilaAusenciaNormalizada => x !== null);
  }

  private extraerDiasTomados(raw: Record<string, any>): number {
    const filas = this.normalizarFilasAusencia(raw);
    if (filas.length > 0) {
      const suma = filas.reduce((acc, f) => acc + f.dias, 0);
      if (suma > 0) return Number(suma.toFixed(2));
    }

    const candidatos = [
      raw.dias_tomados,
      raw.diasTomados,
      raw.dias,
      raw.total_dias,
      raw.totalDias,
      raw.dias_solicitados,
      raw.diasSolicitados,
      raw.cantidad_dias,
      raw.cantidadDias,
      raw.horas_solicitadas,
      raw.numero_dias_horas,
    ];

    for (const c of candidatos) {
      const n = this.extraerNumeroPositivo(c);
      if (n > 0) return n;
    }

    return 0;
  }

  private obtenerFechaDisfrute(raw: Record<string, any>): string {
    const filas = this.normalizarFilasAusencia(raw);
    if (filas.length > 0) {
      return filas
        .map((f) =>
          f.dias === 0.5 ? `${f.fecha} (${f.horario}, 0.5 día)` : f.fecha
        )
        .join(", ");
    }

    const candidatos = [
      raw.fecha_disfrute,
      raw.fechaDisfrute,
      raw.fecha_ausencia,
      raw.fechaAusencia,
      raw.fecha_inicio,
      raw.fechaInicio,
    ];

    for (const c of candidatos) {
      if (Array.isArray(c) && c.length > 0) {
        const unido = c
          .map((x) => this.formatearFechaLegible(x))
          .filter(Boolean)
          .join(", ");
        if (unido) return unido;
      }
      if (typeof c === "string" && c.trim()) {
        return c.trim();
      }
    }

    return typeof raw.fecha_solicitud === "string"
      ? raw.fecha_solicitud.trim()
      : "";
  }

  private incrustarDetalleEnObservaciones(
    obsActual: unknown,
    filas: FilaAusenciaNormalizada[]
  ): string {
    const baseLimpia = String(obsActual ?? "")
      .replace(/\[FECHAS_DETALLE:[\s\S]*?\]/g, "")
      .trim();

    if (filas.length === 0) {
      return baseLimpia;
    }

    const jsonCompacto = JSON.stringify(
      filas.map((f) => ({
        fecha: f.fecha,
        horario: f.horario,
        dias: f.dias,
        cantidadTexto: f.cantidadTexto,
        tipoPermiso: f.tipoPermiso,
        motivo: f.motivo,
      }))
    );

    const marcador = `[FECHAS_DETALLE:${jsonCompacto}]`;
    return baseLimpia ? `${baseLimpia} ${marcador}` : marcador;
  }

  private normalizarPayload(body: any): Record<string, any> {
    const raw = body && typeof body === "object" ? { ...body } : {};

    delete raw.estado;
    delete raw.estado_constancia;
    delete raw.estado_aprobacion;
    delete raw.estado_jefe;
    delete raw.estado_evidencia;
    delete raw.evidencia_enviada;
    delete raw.estado_gh;
    delete raw.aprobado_por;
    delete raw.firma_jefe_inmediato;
    delete raw.firma_gh;
    delete raw.firma_gestion_humana;

    const filas = this.normalizarFilasAusencia(raw);

    const diasTomados = this.extraerDiasTomados(raw);
    if (diasTomados > 0) {
      raw.dias_tomados = diasTomados;
      if (raw.dias === undefined || raw.dias === null || raw.dias === "") {
        raw.dias = diasTomados;
      }
    }

    const fechaDisfrute = this.obtenerFechaDisfrute(raw);
    if (fechaDisfrute) {
      raw.fecha_disfrute = fechaDisfrute;
      raw.fechaDisfrute = fechaDisfrute;
    }

    if (filas.length > 0) {
      raw.observaciones = this.incrustarDetalleEnObservaciones(
        raw.observaciones,
        filas
      );
    }

    const empId = Number(raw.empleado_id ?? raw.empleadoId ?? 0);
    if (Number.isFinite(empId) && empId > 0) {
      raw.empleado_id = empId;
    }

    const perId = Number(raw.periodo_id ?? raw.periodoId ?? 0);
    if (Number.isFinite(perId) && perId > 0) {
      raw.periodo_id = perId;
    }

    return raw;
  }

  crear = async (req: Request, res: Response): Promise<void> => {
    try {
      const payload = this.normalizarPayload(req.body);
      const creado = await this.registroService.crearRegistro(payload as any);

      const creadoObj = (creado ?? {}) as Record<string, any>;
      const registroObj =
        creadoObj["registro"] && typeof creadoObj["registro"] === "object"
          ? (creadoObj["registro"] as Record<string, any>)
          : {};

      const fuente: Record<string, any> = {
        ...registroObj,
        ...creadoObj,
        ...(payload ?? {}),
      };

      const fechaUnificadaFinal =
        this.obtenerFechaDisfrute(fuente) ||
        String(fuente["fecha_disfrute"] ?? fuente["fechaDisfrute"] ?? "").trim();

      const diasFinales =
        this.extraerDiasTomados(fuente) || fuente["dias_tomados"] || null;

      const solicitudId =
        Number(
          creadoObj["id"] ??
            creadoObj["insertId"] ??
            registroObj["id"] ??
            fuente["solicitud_id"] ??
            0
        ) || null;

      if (solicitudId) {
        try {
          await guardarPdfYEvidenciasEnCarpeta(this.carpetaExpedientesBase, {
            id: solicitudId,
            nombre_colaborador:
              fuente["nombre_colaborador"] ?? fuente["nombre_solicitante"],
            fecha_solicitud:
              fuente["fecha_solicitud"] ?? fechaUnificadaFinal,
            sucursal: fuente["sucursal"],
            cargo: fuente["cargo"],
            detalle_ausencias: fuente["detalle_ausencias"],
            seleccion_x: fuente["seleccion_x"],
            evidencia_descripcion: fuente["evidencia_descripcion"],
            evidencias: fuente["evidencias"],
            dias_disponibles_vacaciones:
              fuente["dias_disponibles_vacaciones"],
            observaciones: fuente["observaciones"],
            firma_colaborador: fuente["firma_colaborador"],
            nombre_jefe_inmediato: fuente["nombre_jefe_inmediato"],
          });
        } catch (pdfErr) {
          console.error("[SolicitudController expediente PDF]:", pdfErr);
        }
      }

      try {
        const empleadoId =
          Number(fuente["empleado_id"] ?? fuente["empleadoId"] ?? 0) || null;

        const codigoSolicitante = String(
          fuente["codigo_solicitante"] ??
            fuente["codigo_empleado"] ??
            fuente["empleado_codigo"] ??
            fuente["codigo"] ??
            (empleadoId ? String(empleadoId) : "")
        ).trim();

        const nombreSolicitante = String(
          fuente["nombre_solicitante"] ??
            fuente["nombre_colaborador"] ??
            fuente["nombre_empleado"] ??
            fuente["empleado_nombre"] ??
            fuente["nombre_completo"] ??
            "Colaborador"
        ).trim();

        if (codigoSolicitante || empleadoId) {
          const codigoFinal = codigoSolicitante || String(empleadoId);

          await this.notificacionService.crearNotificacionesParaSolicitud({
            solicitud_id: solicitudId,
            codigo_solicitante: codigoFinal,
            nombre_solicitante: nombreSolicitante,
            sucursal: String(fuente["sucursal"] ?? "").trim(),
            cargo: String(fuente["cargo"] ?? "").trim(),
            codigo_jefe_inmediato:
              fuente["codigo_jefe_inmediato"] ?? fuente["jefe_codigo"],
            nombre_jefe_inmediato:
              fuente["nombre_jefe_inmediato"] ?? fuente["jefe_inmediato"],
          });

          await this.etapaService.notificarSolicitudCreada({
            solicitudId,
            codigoSolicitante: codigoFinal,
            nombreSolicitante,
            correoSolicitante:
              String(
                fuente["correo_solicitante"] ?? fuente["correo"] ?? ""
              ).trim() || null,
            sucursal: String(fuente["sucursal"] ?? "").trim() || null,
            cargo: String(fuente["cargo"] ?? "").trim() || null,
            tipoAusencia:
              String(
                fuente["tipo_ausencia"] ?? fuente["tipoAusencia"] ?? "Vacaciones"
              ).trim() || "Vacaciones",
            fechaDisfrute: fechaUnificadaFinal || null,
            diasTomados: diasFinales,
            jefeNombre:
              String(
                fuente["nombre_jefe_inmediato"] ?? fuente["jefe_inmediato"] ?? ""
              ).trim() || null,
            jefeCodigo:
              String(
                fuente["codigo_jefe_inmediato"] ?? fuente["jefe_codigo"] ?? ""
              ).trim() || null,
            companeroNombre:
              String(
                fuente["companero_nombre"] ?? fuente["nombre_companero"] ?? ""
              ).trim() || null,
            companeroCodigo:
              String(
                fuente["companero_codigo"] ?? fuente["codigo_companero"] ?? ""
              ).trim() || null,
            observaciones: String(fuente["observaciones"] ?? "").trim() || null,
            requiereEvidencia: Boolean(fuente["requiere_constancia"]),
            fechaLimiteEvidencia: fuente["fecha_limite_evidencia"]
              ? String(fuente["fecha_limite_evidencia"])
              : null,
          });

          void this.authService
            .notificarPorCodigoEmpleado(
              codigoFinal,
              "Solicitud registrada / En revisión",
              `Tu solicitud${solicitudId ? ` #${solicitudId}` : ""} fue registrada y enviada a revisión.`
            )
            .catch((err) =>
              console.error("Error al enviar notificación por correo:", err)
            );
        }
      } catch (notifErr) {
        console.error("[SolicitudController notificacion]:", notifErr);
      }

      res.status(201).json(creado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al procesar la solicitud";
      let status = 500;
      if (mensaje === "Periodo de vacaciones no encontrado") status = 404;
      else if (
        mensaje.includes("Faltan campos") ||
        mensaje.includes("dias_tomados") ||
        mensaje.includes("no pertenece") ||
        mensaje.includes("Días insuficientes")
      ) {
        status = 400;
      }
      res.status(status).json({ message: mensaje });
    }
  };

  aprobar = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params["id"]);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de solicitud inválido." });
        return;
      }

      const body = req.body && typeof req.body === "object" ? req.body : {};
      const accionNorm = String(body.accion ?? body.estado ?? "")
        .trim()
        .toLowerCase();
      const servicioAny = this.registroService as Record<string, any>;

      const payloadServicio = {
        ...body,
        aprobado_por:
          body.aprobado_por ??
          body.aprobado_por_jefe ??
          body.aprobado_por_gh ??
          body.firma_jefe ??
          body.firma_gh ??
          body.firma_texto ??
          null,
        firma_texto:
          body.firma_texto ??
          body.firma_jefe ??
          body.firma_gh ??
          null,
      };

      let resultado: any;

      if (accionNorm.includes("rechaz")) {
        if (typeof servicioAny["rechazarSolicitud"] === "function") {
          resultado = await servicioAny["rechazarSolicitud"](id, payloadServicio);
        } else if (typeof servicioAny["rechazar"] === "function") {
          resultado = await servicioAny["rechazar"](id, payloadServicio);
        } else {
          resultado = await this.registroService.actualizarRegistro(id, {
            estado: "Rechazada",
            ...(body.observaciones ? { observaciones: body.observaciones } : {}),
          } as any);
        }
      } else if (
        accionNorm.includes("gh") ||
        accionNorm.includes("gestion") ||
        accionNorm === "aprobada"
      ) {
        if (typeof servicioAny["aprobarPorGestionHumana"] === "function") {
          resultado = await servicioAny["aprobarPorGestionHumana"](
            id,
            payloadServicio
          );
        } else if (typeof servicioAny["aprobarGH"] === "function") {
          resultado = await servicioAny["aprobarGH"](id, payloadServicio);
        } else {
          resultado = await this.registroService.aprobarPorJefe(
            id,
            payloadServicio
          );
        }
      } else {
        resultado = await this.registroService.aprobarPorJefe(
          id,
          payloadServicio
        );
      }

      res.status(200).json(resultado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "No se pudo procesar la aprobación de la solicitud.";
      let status = 500;
      const msgLower = mensaje.toLowerCase();
      if (msgLower.includes("no encontrado") || msgLower.includes("no existe")) {
        status = 404;
      } else if (
        msgLower.includes("inválido") ||
        msgLower.includes("faltan") ||
        msgLower.includes("ya fue aprobada") ||
        msgLower.includes("rechazada")
      ) {
        status = 400;
      }
      res.status(status).json({ message: mensaje });
    }
  };

  listar = async (_req: Request, res: Response): Promise<void> => {
    try {
      const registros = await this.registroService.listarRegistros();
      res.status(200).json(registros);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al listar solicitudes";
      res.status(500).json({ message: mensaje });
    }
  };

  descargarReporteGeneral = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const fechaCorteIso =
        typeof req.query["fechaCorte"] === "string"
          ? req.query["fechaCorte"].trim()
          : undefined;

      const { stream, nombreArchivo } = await generarReporteGeneralZip({
        fechaCorteIso,
      });

      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreArchivo}"`
      );

      stream.on("error", (err) => {
        console.error("[SolicitudController descargarReporteGeneral]:", err);
        if (!res.headersSent) {
          res.status(500).json({ message: "Error al generar el archivo ZIP." });
        }
      });

      stream.pipe(res);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al descargar el reporte general";
      res.status(500).json({ message: mensaje });
    }
  };
}