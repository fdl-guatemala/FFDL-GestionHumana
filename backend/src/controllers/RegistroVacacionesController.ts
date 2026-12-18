import type { Request, Response } from "express";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import fs from "fs";
import path from "path";
import { RegistroVacacionesService } from "../service/RegistroVacacionesService.ts";
import { NotificacionAusenciaService } from "../service/NotificacionAusenciaService.ts";
import { guardarPdfYEvidenciasEnCarpeta } from "../service/generarExpedientePdf.ts";

const require = createRequire(import.meta.url);
const archiverMod = require("archiver");

function crearInstanciaZip(options?: Record<string, unknown>) {
  if (typeof archiverMod?.ZipArchive === "function") {
    return new archiverMod.ZipArchive(options);
  }
  if (typeof archiverMod?.Archiver === "function") {
    return new archiverMod.Archiver("zip", options);
  }
  if (typeof archiverMod === "function") {
    return archiverMod("zip", options);
  }
  if (typeof archiverMod?.default === "function") {
    return archiverMod.default("zip", options);
  }
  throw new Error(
    `archiver no exportó un constructor válido. Claves encontradas: ${Object.keys(archiverMod ?? {}).join(", ")}`
  );
}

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

export class RegistroVacacionesController {
  private readonly registroService: RegistroVacacionesService;
  private readonly notificacionService: NotificacionAusenciaService;
  private readonly carpetaExpedientesBase = path.resolve(
    __dirname,
    "../../uploads/expedientes"
  );

  constructor(
    registroService = new RegistroVacacionesService(),
    notificacionService = new NotificacionAusenciaService()
  ) {
    this.registroService = registroService;
    this.notificacionService = notificacionService;
  }

  private extraerNumeroPositivo(valor: unknown): number {
    if (typeof valor === "number") {
      return Number.isFinite(valor) && valor > 0 ? valor : 0;
    }

    if (typeof valor === "string") {
      const limpio = valor.trim().replace(",", ".");
      if (!limpio) return 0;

      const directo = Number(limpio);
      if (Number.isFinite(directo) && directo > 0) {
        return directo;
      }

      const match = limpio.match(/(\d+(?:\.\d+)?)/);
      if (match) {
        const extraido = Number(match[1]);
        if (Number.isFinite(extraido) && extraido > 0) {
          return extraido;
        }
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

  private normalizarFilasAusencia(
    raw: Record<string, any>
  ): FilaAusenciaNormalizada[] {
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

        const motivo = String(item.motivo ?? motivoDefault ?? "—").trim();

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

    for (const candidato of candidatos) {
      const num = this.extraerNumeroPositivo(candidato);
      if (num > 0) {
        return num;
      }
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

    // Nunca permitir que al crear llegue preaprobada desde el cliente
    delete raw.estado;
    delete raw.estado_aprobacion;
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

    if (!raw.fecha_inicio && raw.fechaInicio) {
      raw.fecha_inicio = raw.fechaInicio;
    }

    if (!raw.fecha_fin && raw.fechaFin) {
      raw.fecha_fin = raw.fechaFin;
    }

    if (!raw.codigo_empleado && raw.codigoEmpleado) {
      raw.codigo_empleado = raw.codigoEmpleado;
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

  private extraerDatosSolicitante(reqBody: any, creado: any) {
    const creadoObj = (creado ?? {}) as Record<string, any>;
    const registroObj =
      creadoObj["registro"] && typeof creadoObj["registro"] === "object"
        ? (creadoObj["registro"] as Record<string, any>)
        : {};

    const fuente: Record<string, any> = {
      ...registroObj,
      ...creadoObj,
      ...(reqBody ?? {}),
    };

    const solicitudId =
      Number(
        creadoObj["id"] ??
          creadoObj["insertId"] ??
          registroObj["id"] ??
          fuente["solicitud_id"] ??
          0
      ) || null;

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

    const sucursal = String(
      fuente["sucursal"] ?? fuente["lugar"] ?? fuente["sede"] ?? ""
    ).trim();

    const cargo = String(
      fuente["cargo"] ?? fuente["puesto"] ?? fuente["rol"] ?? ""
    ).trim();

    const fechaInicio = this.obtenerFechaDisfrute(fuente);

    const fechaFin = String(
      fuente["fecha_fin"] ?? fuente["fechaFin"] ?? ""
    ).trim();

    const diasTomados =
      fuente["dias_tomados"] ?? fuente["diasTomados"] ?? fuente["dias"] ?? "";

    const partesResumen: string[] = [];
    if (fechaInicio && fechaFin) {
      partesResumen.push(`${fechaInicio} al ${fechaFin}`);
    } else if (fechaInicio) {
      partesResumen.push(fechaInicio);
    }
    if (diasTomados !== "") {
      partesResumen.push(`${diasTomados} día(s)`);
    }

    return {
      solicitudId,
      empleadoId,
      codigoSolicitante,
      nombreSolicitante,
      sucursal,
      cargo,
      codigoJefe: fuente["codigo_jefe_inmediato"] ?? fuente["jefe_codigo"],
      nombreJefe: fuente["nombre_jefe_inmediato"] ?? fuente["jefe_inmediato"],
      detalleResumen: partesResumen.join(" · ") || undefined,
    };
  }

  private extraerEstadoResolucion(
    reqBody: any,
    resultado: any
  ): "aprobado" | "rechazado" {
    const raw = String(
      reqBody?.estado ??
        reqBody?.accion ??
        reqBody?.estado_aprobacion ??
        resultado?.estado ??
        resultado?.estado_aprobacion ??
        "aprobado"
    )
      .trim()
      .toLowerCase();

    return raw === "rechazado" || raw === "rechazar" ? "rechazado" : "aprobado";
  }

  listar = async (_req: Request, res: Response): Promise<void> => {
    try {
      const registros = await this.registroService.listarRegistros();
      res.status(200).json(registros);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al obtener registros de vacaciones";
      res.status(500).json({ message: mensaje });
    }
  };

  obtenerPorId = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const registro = await this.registroService.obtenerRegistro(id);
      res.status(200).json(registro);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al buscar registro de vacaciones";
      const status =
        mensaje === "Registro de vacaciones no encontrado" ? 404 : 500;
      res.status(status).json({ message: mensaje });
    }
  };

  listarPorEmpleado = async (req: Request, res: Response): Promise<void> => {
    try {
      const empleadoId = Number(req.params.empleadoId);
      if (!Number.isInteger(empleadoId) || empleadoId <= 0) {
        res.status(400).json({ message: "ID de empleado inválido" });
        return;
      }

      const registros = await this.registroService.listarPorEmpleado(empleadoId);
      res.status(200).json(registros);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al obtener vacaciones del empleado";
      res.status(500).json({ message: mensaje });
    }
  };

  crear = async (req: Request, res: Response): Promise<void> => {
    try {
      const payload = this.normalizarPayload(req.body);
      const creado = await this.registroService.crearRegistro(payload as any);

      try {
        const datos = this.extraerDatosSolicitante(payload, creado);
        if (datos.solicitudId) {
          await guardarPdfYEvidenciasEnCarpeta(this.carpetaExpedientesBase, {
            id: datos.solicitudId,
            nombre_colaborador: datos.nombreSolicitante,
            fecha_solicitud:
              payload["fecha_solicitud"] ?? payload["fecha_disfrute"],
            sucursal: datos.sucursal,
            cargo: datos.cargo,
            detalle_ausencias: payload["detalle_ausencias"],
            seleccion_x: payload["seleccion_x"],
            evidencia_descripcion: payload["evidencia_descripcion"],
            evidencias: payload["evidencias"],
            dias_disponibles_vacaciones:
              payload["dias_disponibles_vacaciones"],
            observaciones: payload["observaciones"],
            firma_colaborador: payload["firma_colaborador"],
            nombre_jefe_inmediato: datos.nombreJefe,
          });
        }
      } catch (pdfError) {
        console.error("[Expediente PDF al crear solicitud]:", pdfError);
      }

      try {
        const datos = this.extraerDatosSolicitante(payload, creado);
        if (datos.codigoSolicitante || datos.empleadoId) {
          await this.notificacionService.crearNotificacionesParaSolicitud({
            solicitud_id: datos.solicitudId,
            codigo_solicitante:
              datos.codigoSolicitante || String(datos.empleadoId),
            nombre_solicitante: datos.nombreSolicitante,
            sucursal: datos.sucursal,
            cargo: datos.cargo,
            codigo_jefe_inmediato: datos.codigoJefe,
            nombre_jefe_inmediato: datos.nombreJefe,
            detalle_resumen: datos.detalleResumen,
          });
        }
      } catch (notifError) {
        console.error(
          "[Notificacion al crear solicitud de vacaciones]:",
          notifError
        );
      }

      res.status(201).json(creado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al crear registro de vacaciones";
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

  actualizar = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const payload = this.normalizarPayload(req.body);
      const serviceAny = this.registroService as any;
      const actualizado =
        typeof serviceAny.actualizarRegistro === "function"
          ? await serviceAny.actualizarRegistro(id, payload)
          : await serviceAny.actualizar(id, payload);
      res.status(200).json(actualizado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al actualizar registro de vacaciones";
      let status = 500;
      if (
        mensaje === "Registro de vacaciones no encontrado" ||
        mensaje === "Periodo de vacaciones no encontrado"
      ) {
        status = 404;
      } else if (
        mensaje.includes("dias_tomados") ||
        mensaje.includes("no pertenece") ||
        mensaje.includes("Días insuficientes")
      ) {
        status = 400;
      }
      res.status(status).json({ message: mensaje });
    }
  };

  eliminar = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const serviceAny = this.registroService as any;
      const resultado =
        typeof serviceAny.eliminarRegistro === "function"
          ? await serviceAny.eliminarRegistro(id)
          : await serviceAny.eliminar(id);
      res.status(200).json(resultado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al eliminar registro de vacaciones";
      const status =
        mensaje === "Registro de vacaciones no encontrado" ? 404 : 500;
      res.status(status).json({ message: mensaje });
    }
  };

  aprobarPorJefe = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const resultado = await this.registroService.aprobarPorJefe(id, req.body);

      try {
        const notificacionId = Number(
          req.body?.notificacion_id ?? req.body?.notificacionId ?? 0
        );
        const accion = this.extraerEstadoResolucion(req.body, resultado);
        if (notificacionId > 0) {
          await this.notificacionService.resolverNotificacion(
            notificacionId,
            accion
          );
        }
      } catch (notifError) {
        console.error("[Notificacion al resolver por jefe]:", notifError);
      }

      res.status(200).json(resultado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al aprobar solicitud por jefe inmediato";
      let status = 500;
      if (mensaje === "Registro de vacaciones no encontrado") status = 404;
      else if (mensaje.includes("estado") || mensaje.includes("pendiente")) {
        status = 400;
      }
      res.status(status).json({ message: mensaje });
    }
  };

  registrarEvidencia = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const body =
        req.body && typeof req.body === "object" ? { ...req.body } : {};
      if (
        !body.evidencia_base64 &&
        (body.evidenciaBase64 || body.archivo_base64)
      ) {
        body.evidencia_base64 = body.evidenciaBase64 ?? body.archivo_base64;
      }
      if (
        !body.evidencia_nombre &&
        (body.evidenciaNombre || body.archivo_nombre)
      ) {
        body.evidencia_nombre = body.evidenciaNombre ?? body.archivo_nombre;
      }
      if (!body.evidencia_url && body.evidenciaUrl) {
        body.evidencia_url = body.evidenciaUrl;
      }

      const resultado = await this.registroService.registrarEvidencia(
        id,
        body
      );

      try {
        if (body.evidencia_base64) {
          await guardarPdfYEvidenciasEnCarpeta(this.carpetaExpedientesBase, {
            id,
            evidencia_descripcion:
              body.evidencia_nombre || body.observaciones || "",
            evidencias: [
              {
                nombre: body.evidencia_nombre || `Evidencia_${id}.bin`,
                dataUrl: body.evidencia_base64,
              },
            ],
          });
        }
      } catch (evidErr) {
        console.error("[Guardar evidencia en carpeta]:", evidErr);
      }

      res.status(200).json(resultado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al registrar evidencia de la solicitud";
      let status = 500;
      if (mensaje === "Registro de vacaciones no encontrado") status = 404;
      else if (
        mensaje.includes("Primero debe") ||
        mensaje.includes("rechazada") ||
        mensaje.includes("ya fue aprobada")
      ) {
        status = 400;
      }
      res.status(status).json({ message: mensaje });
    }
  };

  subirEvidencias = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const archivos = (req.files as Express.Multer.File[] | undefined) ?? [];
      if (archivos.length === 0) {
        res.status(400).json({
          message: "Debes adjuntar al menos una foto o archivo PDF de evidencia",
        });
        return;
      }

      const observacion =
        typeof req.body?.observacion === "string"
          ? req.body.observacion
          : typeof req.body?.observaciones === "string"
            ? req.body.observaciones
            : null;

      const rawUserId =
        req.body?.subido_por_usuario_id ?? req.body?.subidoPorUsuarioId ?? null;
      const subidoPorUsuarioId =
        rawUserId !== null && rawUserId !== "" && Number.isFinite(Number(rawUserId))
          ? Number(rawUserId)
          : null;

      const enviadoPor =
        typeof req.body?.enviado_por === "string"
          ? req.body.enviado_por
          : undefined;

      const resultado = await this.registroService.subirEvidenciasAusencia({
        registroVacacionId: id,
        subidoPorUsuarioId,
        observacion,
        enviadoPor,
        archivos,
      });

      res.status(201).json(resultado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al subir evidencias de la solicitud";
      let status = 500;
      if (mensaje === "Registro de vacaciones no encontrado") status = 404;
      else if (
        mensaje.includes("inválido") ||
        mensaje.includes("adjuntar") ||
        mensaje.includes("Primero debe") ||
        mensaje.includes("rechazada") ||
        mensaje.includes("ya fue aprobada")
      ) {
        status = 400;
      }
      res.status(status).json({ message: mensaje });
    }
  };

  obtenerEvidencias = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const evidencias =
        await this.registroService.obtenerEvidenciasPorRegistroId(id);
      res.status(200).json({ ok: true, evidencias });
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al obtener evidencias de la solicitud";
      const status =
        mensaje === "Registro de vacaciones no encontrado" ? 404 : 500;
      res.status(status).json({ message: mensaje });
    }
  };

  aprobarPorGestionHumana = async (
    req: Request,
    res: Response
  ): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const resultado = await this.registroService.aprobarPorGestionHumana(
        id,
        req.body
      );

      try {
        const notificacionId = Number(
          req.body?.notificacion_id ?? req.body?.notificacionId ?? 0
        );
        const accion = this.extraerEstadoResolucion(req.body, resultado);
        if (notificacionId > 0) {
          await this.notificacionService.resolverNotificacion(
            notificacionId,
            accion
          );
        }
      } catch (notifError) {
        console.error("[Notificacion al resolver por GH]:", notifError);
      }

      res.status(200).json(resultado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al aprobar solicitud por Gestión Humana";
      let status = 500;
      if (mensaje === "Registro de vacaciones no encontrado") status = 404;
      else if (mensaje.includes("estado") || mensaje.includes("pendiente")) {
        status = 400;
      }
      res.status(status).json({ message: mensaje });
    }
  };

  rechazar = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de registro inválido" });
        return;
      }

      const resultado = await this.registroService.rechazarSolicitud(
        id,
        req.body
      );

      try {
        const notificacionId = Number(
          req.body?.notificacion_id ?? req.body?.notificacionId ?? 0
        );
        if (notificacionId > 0) {
          await this.notificacionService.resolverNotificacion(
            notificacionId,
            "rechazado"
          );
        }
      } catch (notifError) {
        console.error("[Notificacion al rechazar]:", notifError);
      }

      res.status(200).json(resultado);
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al rechazar solicitud de vacaciones";
      let status = 500;
      if (mensaje === "Registro de vacaciones no encontrado") status = 404;
      else if (mensaje.includes("motivo")) status = 400;
      res.status(status).json({ message: mensaje });
    }
  };

  descargarCarpeta = async (req: Request, res: Response): Promise<void> => {
    const solicitudId = Number(req.params.id);
    if (!Number.isInteger(solicitudId) || solicitudId <= 0) {
      res.status(400).json({ message: "ID de solicitud inválido" });
      return;
    }

    try {
      const carpetaSolicitud = path.join(
        this.carpetaExpedientesBase,
        `Solicitud_${solicitudId}`
      );
      const pdfEsperado = path.join(
        carpetaSolicitud,
        `Ficha_Solicitud_${solicitudId}.pdf`
      );

      if (!fs.existsSync(pdfEsperado)) {
        const detalle = await this.registroService.obtenerRegistro(solicitudId);
        const reg =
          (detalle as any)?.data ?? (detalle as any)?.registro ?? detalle ?? {};

        await guardarPdfYEvidenciasEnCarpeta(this.carpetaExpedientesBase, {
          id: solicitudId,
          nombre_colaborador:
            reg.nombre_colaborador ?? reg.nombre_completo ?? "",
          fecha_solicitud: String(
            reg.fecha_solicitud ?? reg.fecha_disfrute ?? ""
          ).slice(0, 10),
          sucursal: reg.sucursal ?? reg.lugar ?? "",
          cargo: reg.cargo ?? reg.puesto ?? "",
          detalle_ausencias: reg.detalle_ausencias ?? [
            {
              fecha_ausencia: String(reg.fecha_disfrute ?? "").slice(0, 10),
              dias_horas_solicitadas: reg.dias_tomados
                ? `${reg.dias_tomados} día(s)`
                : "",
              motivo: reg.motivo ?? "Vacaciones",
              tipo_permiso: reg.tipo_permiso ?? "Permiso personal",
            },
          ],
          evidencia_descripcion:
            reg.evidencia_descripcion ?? reg.evidencia_nombre ?? "",
          dias_disponibles_vacaciones: reg.dias_disponibles ?? null,
          observaciones: reg.observaciones ?? "",
          nombre_jefe_inmediato: reg.jefe_inmediato ?? "",
        });
      }

      if (!fs.existsSync(carpetaSolicitud)) {
        res
          .status(404)
          .json({ message: "No se encontró la carpeta de la solicitud" });
        return;
      }

      res.setHeader("Content-Type", "application/zip");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="Carpeta_Solicitud_${solicitudId}.zip"`
      );

      const archive = crearInstanciaZip({ zlib: { level: 9 } });
      archive.on("error", (err: Error) => {
        throw err;
      });
      archive.pipe(res);
      archive.directory(carpetaSolicitud, `Solicitud_${solicitudId}`);
      await archive.finalize();
    } catch (error) {
      console.error(
        "[RegistroVacacionesController descargarCarpeta]:",
        error
      );
      if (!res.headersSent) {
        res
          .status(500)
          .json({ message: "Error al generar la carpeta de la solicitud" });
      }
    }
  };

  exportarControlMensual = async (req: Request, res: Response): Promise<void> => {
    try {
      const reqAny = req as any;
      const rolCandidato = String(
        reqAny.user?.rol ??
          reqAny.usuario?.rol ??
          req.headers["x-user-rol"] ??
          req.query.rol ??
          ""
      )
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toUpperCase()
        .trim();

      const esGh =
        rolCandidato.includes("GESTION HUMANA") ||
        rolCandidato.includes("GESTION_HUMANA") ||
        rolCandidato.includes("GH") ||
        rolCandidato.includes("RRHH");

      if (!esGh) {
        res.status(403).json({
          message: "Solo Gestión Humana puede generar el control mensual en Excel",
        });
        return;
      }

      const mes = typeof req.query.mes === "string" ? req.query.mes : undefined;
      const serviceAny = this.registroService as any;
      const { buffer, nombreArchivo } =
        await serviceAny.generarControlMensualExcel(mes);

      res.setHeader(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${nombreArchivo}"`
      );
      res.status(200).send(buffer);
    } catch (error) {
      console.error(
        "[RegistroVacacionesController exportarControlMensual]:",
        error
      );
      if (!res.headersSent) {
        res
          .status(500)
          .json({ message: "Error al generar el Excel mensual de vacaciones" });
      }
    }
  };
}