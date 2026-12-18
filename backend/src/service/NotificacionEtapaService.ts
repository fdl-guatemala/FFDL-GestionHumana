import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import type { RowDataPacket } from "mysql2/promise";
import { CorreoService } from "./CorreoService.ts";

export interface DatosSolicitudNotificacion {
  solicitudId?: number | null;
  codigoSolicitante: string;
  nombreSolicitante: string;
  correoSolicitante?: string | null;
  sucursal?: string | null;
  cargo?: string | null;
  tipoAusencia?: string | null;
  tipoPermiso?: string | null;
  motivo?: string | null;
  fechaDisfrute?: string | null;
  diasTomados?: number | string | null;
  companeroNombre?: string | null;
  companeroCodigo?: string | null;
  companeroCorreo?: string | null;
  jefeNombre?: string | null;
  jefeCodigo?: string | null;
  jefeCorreo?: string | null;
  observaciones?: string | null;
  requiereEvidencia?: boolean;
  fechaLimiteEvidencia?: string | null;
  urlProceso?: string | null;
}

interface ColaboradorCatalogo {
  nombre: string;
  nombreNorm: string;
  puesto: string;
  correo: string;
}

function normalizarNombre(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(lcda?\.?|licda?\.?|lic\.?|mgtr\.?|ing\.?)\b/gi, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export class NotificacionEtapaService {
  private readonly correoService: CorreoService;
  private cacheCatalogo: ColaboradorCatalogo[] | null = null;

  constructor(correoService = new CorreoService()) {
    this.correoService = correoService;
  }

  private cargarCatalogoCorreos(): ColaboradorCatalogo[] {
    if (this.cacheCatalogo) return this.cacheCatalogo;

    const rutasCandidatas = [
      path.resolve(process.cwd(), "Correos.xlsx"),
      path.resolve(process.cwd(), "src/data/Correos.xlsx"),
      path.resolve(process.cwd(), "../Correos.xlsx"),
    ];

    const ruta = rutasCandidatas.find((p) => fs.existsSync(p));
    if (!ruta) {
      this.cacheCatalogo = [];
      return [];
    }

    try {
      const workbook = XLSX.readFile(ruta);
      const hojaNombre =
        workbook.SheetNames.find((n) =>
          n.toLowerCase().includes("colaborador")
        ) ?? workbook.SheetNames[0];
      const hoja = workbook.Sheets[hojaNombre];
      const filas = XLSX.utils.sheet_to_json<Record<string, unknown>>(hoja);

      const lista: ColaboradorCatalogo[] = [];
      for (const fila of filas) {
        const nombre = String(
          fila["Nombre"] ?? fila["nombre"] ?? ""
        ).trim();
        const puesto = String(
          fila["__EMPTY"] ??
            fila["Puesto"] ??
            fila["Cargo"] ??
            fila["puesto"] ??
            ""
        ).trim();
        const correo = String(
          fila["Correo"] ?? fila["correo"] ?? ""
        ).trim();

        if (correo.includes("@")) {
          lista.push({
            nombre,
            nombreNorm: normalizarNombre(nombre),
            puesto,
            correo,
          });
        }
      }

      this.cacheCatalogo = lista;
      return lista;
    } catch (error) {
      console.error(
        "[NotificacionEtapaService.cargarCatalogoCorreos]",
        error
      );
      this.cacheCatalogo = [];
      return [];
    }
  }

  private buscarCorreoEnCatalogoPorNombre(
    nombre?: string | null
  ): string | null {
    if (!nombre?.trim()) return null;
    const objetivo = normalizarNombre(nombre);
    if (!objetivo) return null;

    const catalogo = this.cargarCatalogoCorreos();
    const exacto = catalogo.find((c) => c.nombreNorm === objetivo);
    if (exacto) return exacto.correo;

    const parcial = catalogo.find(
      (c) =>
        c.nombreNorm &&
        (c.nombreNorm.includes(objetivo) || objetivo.includes(c.nombreNorm))
    );
    return parcial?.correo ?? null;
  }

  private async completarDatosYCorreos(
    datos: DatosSolicitudNotificacion
  ): Promise<DatosSolicitudNotificacion> {
    const enriquecido: DatosSolicitudNotificacion = { ...datos };

    try {
      const dbModule = await import("../config/database.ts");
      const pool = dbModule.pool;

      if (pool && enriquecido.codigoSolicitante) {
        const [rows] = await pool.query<RowDataPacket[]>(
          `SELECT nombre_completo, puesto, jefe_inmediato, lugar, correo
           FROM empleados
           WHERE codigo_empleado = ?
           LIMIT 1`,
          [enriquecido.codigoSolicitante]
        );

        const emp = rows[0] as
          | {
              nombre_completo?: string | null;
              puesto?: string | null;
              jefe_inmediato?: string | null;
              lugar?: string | null;
              correo?: string | null;
            }
          | undefined;

        if (emp) {
          if (!enriquecido.nombreSolicitante && emp.nombre_completo) {
            enriquecido.nombreSolicitante = emp.nombre_completo;
          }
          if (!enriquecido.cargo && emp.puesto) {
            enriquecido.cargo = emp.puesto;
          }
          if (!enriquecido.sucursal && emp.lugar) {
            enriquecido.sucursal = emp.lugar;
          }
          if (!enriquecido.jefeNombre && emp.jefe_inmediato) {
            enriquecido.jefeNombre = emp.jefe_inmediato;
          }
          if (!enriquecido.correoSolicitante && emp.correo) {
            enriquecido.correoSolicitante = emp.correo;
          }
        }

        if (!enriquecido.jefeCorreo && enriquecido.jefeNombre) {
          const [jefeRows] = await pool.query<RowDataPacket[]>(
            `SELECT nombre_completo, correo
             FROM empleados
             WHERE LOWER(TRIM(nombre_completo)) = LOWER(TRIM(?))
               AND correo IS NOT NULL
               AND correo <> ''
             LIMIT 1`,
            [enriquecido.jefeNombre]
          );
          const jefeDb = jefeRows[0] as
            | { nombre_completo?: string; correo?: string }
            | undefined;
          if (jefeDb?.nombre_completo) {
            enriquecido.jefeNombre = jefeDb.nombre_completo.trim();
          }
          if (jefeDb?.correo?.includes("@")) {
            enriquecido.jefeCorreo = jefeDb.correo.trim();
          }
        }
      }
    } catch (error) {
      console.error(
        "[NotificacionEtapaService.completarDatosYCorreos]",
        error
      );
    }

    if (!enriquecido.correoSolicitante) {
      enriquecido.correoSolicitante = this.buscarCorreoEnCatalogoPorNombre(
        enriquecido.nombreSolicitante
      );
    }

    if (!enriquecido.jefeCorreo) {
      enriquecido.jefeCorreo = this.buscarCorreoEnCatalogoPorNombre(
        enriquecido.jefeNombre
      );
    }

    if (!enriquecido.companeroCorreo) {
      enriquecido.companeroCorreo = this.buscarCorreoEnCatalogoPorNombre(
        enriquecido.companeroNombre
      );
    }

    return enriquecido;
  }

  private async obtenerCorreosGestionHumana(): Promise<string[]> {
    return Array.from(
      new Set([
        "oficialgh@ffdldeguatemala.org",
        "gerenciagghh@ffdldeguatemala.org",
      ])
    );
  }

  private async registrarNotificacionBD(params: {
    solicitudId?: number | null;
    codigoSolicitante: string;
    nombreSolicitante: string;
    sucursal?: string | null;
    cargo?: string | null;
    destinatarioTipo: "jefe_inmediato" | "gestion_humana" | "gerente_general";
    destinatarioNombre?: string | null;
    destinatarioCodigo?: string | null;
    titulo: string;
    mensaje: string;
    estadoAprobacion?: "pendiente" | "aprobado" | "rechazado";
  }): Promise<void> {
    try {
      const dbModule = await import("../config/database.ts");
      const pool = dbModule.pool;
      if (!pool) return;

      await pool.query(
        `INSERT INTO notificaciones_ausencias (
          solicitud_id,
          codigo_solicitante,
          nombre_solicitante,
          sucursal,
          cargo,
          destinatario_tipo,
          destinatario_nombre,
          destinatario_codigo,
          titulo,
          mensaje,
          estado_aprobacion,
          leida
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
        [
          params.solicitudId ?? null,
          params.codigoSolicitante,
          params.nombreSolicitante,
          params.sucursal ?? null,
          params.cargo ?? null,
          params.destinatarioTipo,
          params.destinatarioNombre ?? null,
          params.destinatarioCodigo ?? null,
          params.titulo,
          params.mensaje,
          params.estadoAprobacion ?? "pendiente",
        ]
      );
    } catch (error) {
      console.error("[NotificacionEtapaService.registrarNotificacionBD]", error);
    }
  }

  private resolverTipoPermiso(d: DatosSolicitudNotificacion): string {
    const rawAny = d as unknown as Record<string, unknown>;
    const candidato = String(
      d.tipoPermiso ??
        d.tipoAusencia ??
        rawAny["tipo_permiso"] ??
        rawAny["tipo_ausencia"] ??
        ""
    ).trim();

    if (!candidato) {
      return "Vacaciones";
    }

    const normalizado = candidato
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    if (
      normalizado.includes("vacacion") ||
      normalizado === "asuntos personales" ||
      normalizado === "asunto personal"
    ) {
      return "Vacaciones";
    }

    return candidato;
  }

  private resumenSolicitud(d: DatosSolicitudNotificacion): string {
    const tipoPermiso = this.resolverTipoPermiso(d);
    const motivo =
      String(d.motivo ?? d.observaciones ?? "").trim() || "No especificado";

    return [
      d.solicitudId ? `Solicitud #: ${d.solicitudId}` : null,
      `Solicitante: ${d.nombreSolicitante} (${d.codigoSolicitante})`,
      d.sucursal ? `Sucursal/Lugar: ${d.sucursal}` : null,
      d.cargo ? `Puesto: ${d.cargo}` : null,
      `Tipo de permiso: ${tipoPermiso}`,
      `Motivo: ${motivo}`,
      d.fechaDisfrute ? `Fecha(s): ${d.fechaDisfrute}` : null,
      d.diasTomados !== undefined && d.diasTomados !== null
        ? `Días: ${d.diasTomados}`
        : null,
      d.companeroNombre ? `Compañero de cobertura: ${d.companeroNombre}` : null,
      d.jefeNombre ? `Jefe inmediato: ${d.jefeNombre}` : null,
      d.observaciones && d.observaciones.trim() !== motivo
        ? `Observaciones: ${d.observaciones.trim()}`
        : null,
    ]
      .filter(Boolean)
      .join("\n");
  }

  private textoRecordatorioEvidencia(d: DatosSolicitudNotificacion): string | null {
    if (!d.requiereEvidencia) return null;
    const limite = d.fechaLimiteEvidencia
      ? ` Fecha límite de evidencia: ${d.fechaLimiteEvidencia}.`
      : "";
    return `Recordatorio de evidencia: Como el Jefe Inmediato ya aprobó la solicitud, recuerda enviar/subir tu constancia o evidencia en el sistema para continuar el proceso.${limite}`;
  }

  private async despacharCorreo(
    para: string | string[],
    asunto: string,
    texto: string
  ): Promise<void> {
    const correoAny = this.correoService as unknown as {
      enviarCorreo?: (opts: {
        para: string | string[];
        asunto: string;
        texto: string;
      }) => Promise<unknown>;
      sendMail?: (opts: {
        para: string | string[];
        asunto: string;
        texto: string;
      }) => Promise<unknown>;
    };

    if (typeof correoAny.enviarCorreo === "function") {
      await correoAny.enviarCorreo({ para, asunto, texto });
    } else if (typeof correoAny.sendMail === "function") {
      await correoAny.sendMail({ para, asunto, texto });
    }
  }

  /**
   * Etapa 1: Al crear la solicitud -> notifica a Compañero, registra en BD,
   * envía al Colaborador su correo de revisión y al Jefe Inmediato correspondiente su aviso.
   */
  async notificarSolicitudCreada(
    datos: DatosSolicitudNotificacion
  ): Promise<void> {
    const d = await this.completarDatosYCorreos(datos);
    const detalle = this.resumenSolicitud(d);

    if (d.companeroCorreo) {
      await this.despacharCorreo(
        d.companeroCorreo,
        `Cobertura asignada — Solicitud de ${d.nombreSolicitante}`,
        `Hola ${d.companeroNombre ?? "compañero/a"},\n\nSe ha registrado una solicitud de ausencia/vacaciones donde figuras como cobertura:\n\n${detalle}`
      );
    }

    await this.registrarNotificacionBD({
      solicitudId: d.solicitudId,
      codigoSolicitante: d.codigoSolicitante,
      nombreSolicitante: d.nombreSolicitante,
      sucursal: d.sucursal,
      cargo: d.cargo,
      destinatarioTipo: "jefe_inmediato",
      destinatarioNombre: d.jefeNombre,
      destinatarioCodigo: d.jefeCodigo,
      titulo: `Nueva solicitud de ${d.nombreSolicitante}`,
      mensaje: detalle,
      estadoAprobacion: "pendiente",
    });

    if (d.correoSolicitante && d.correoSolicitante.trim().includes("@")) {
      await this.correoService.enviarSolicitudAusenciaRevision({
        para: d.correoSolicitante.trim(),
        nombreColaborador: d.nombreSolicitante || d.codigoSolicitante,
        urlProceso: d.urlProceso ?? undefined,
      });
    }

    if (d.jefeCorreo && d.jefeCorreo.trim().includes("@")) {
      await this.correoService.enviarSolicitudAusenciaJefeInmediato({
        para: d.jefeCorreo.trim(),
        nombreColaborador: d.nombreSolicitante || d.codigoSolicitante,
        nombreJefeInmediato: d.jefeNombre || "Jefe Inmediato",
        urlProceso: d.urlProceso ?? undefined,
      });
    }
  }

  /**
   * Etapa 2: Al resolver el Jefe Inmediato -> envía al Colaborador el correo
   * "Solicitud de ausencia-Revisada" y, si fue aprobada, envía exclusivamente a Gestión Humana
   * su correo de revisión y aprobación.
   */
  async notificarResolucionJefe(
    datos: DatosSolicitudNotificacion,
    aprobado: boolean,
    comentarioJefe?: string
  ): Promise<void> {
    const d = await this.completarDatosYCorreos(datos);
    const estadoTexto = aprobado
      ? "APROBADA por Jefe Inmediato (Pendiente de evidencia / Gestión Humana)"
      : "RECHAZADA por Jefe Inmediato";
    const recordatorioEvidencia = aprobado
      ? this.textoRecordatorioEvidencia(d)
      : null;

    const detalle = [
      this.resumenSolicitud(d),
      `Estado de etapa: ${estadoTexto}`,
      comentarioJefe ? `Comentario del jefe: ${comentarioJefe}` : null,
      recordatorioEvidencia,
    ]
      .filter(Boolean)
      .join("\n");

    if (d.correoSolicitante && d.correoSolicitante.trim().includes("@")) {
      await this.correoService.enviarSolicitudAusenciaRevisada({
        para: d.correoSolicitante.trim(),
        nombreColaborador: d.nombreSolicitante || d.codigoSolicitante,
        urlProceso: d.urlProceso ?? undefined,
      });
    }

    if (aprobado) {
      const correosRRHH = await this.obtenerCorreosGestionHumana();
      if (correosRRHH.length > 0) {
        await this.correoService.enviarSolicitudAusenciaGestionHumana({
          para: correosRRHH,
          nombreColaborador: d.nombreSolicitante || d.codigoSolicitante,
          urlProceso: d.urlProceso ?? undefined,
        });
      }

      await this.registrarNotificacionBD({
        solicitudId: d.solicitudId,
        codigoSolicitante: d.codigoSolicitante,
        nombreSolicitante: d.nombreSolicitante,
        sucursal: d.sucursal,
        cargo: d.cargo,
        destinatarioTipo: "gestion_humana",
        destinatarioNombre: "Gestión Humana",
        titulo: `Solicitud aprobada por Jefatura — ${d.nombreSolicitante}`,
        mensaje: detalle,
        estadoAprobacion: "pendiente",
      });
    }
  }

  /**
   * Etapa 3: Al resolver Gestión Humana -> envía al Colaborador el correo
   * "Solicitud de ausencia-Revisada" y registra/notifica la resolución final.
   */
  async notificarResolucionGestionHumana(
    datos: DatosSolicitudNotificacion,
    aprobado: boolean,
    comentarioRRHH?: string
  ): Promise<void> {
    const d = await this.completarDatosYCorreos(datos);
    const estadoFinal = aprobado ? "APROBADA" : "RECHAZADA";
    const detalle = [
      this.resumenSolicitud(d),
      `Resolución final de Gestión Humana: ${estadoFinal}`,
      comentarioRRHH ? `Comentario de Gestión Humana: ${comentarioRRHH}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    await this.registrarNotificacionBD({
      solicitudId: d.solicitudId,
      codigoSolicitante: d.codigoSolicitante,
      nombreSolicitante: d.nombreSolicitante,
      sucursal: d.sucursal,
      cargo: d.cargo,
      destinatarioTipo: "gestion_humana",
      destinatarioNombre: d.nombreSolicitante,
      destinatarioCodigo: d.codigoSolicitante,
      titulo: `Resolución final (${estadoFinal}) — ${d.nombreSolicitante}`,
      mensaje: detalle,
      estadoAprobacion: aprobado ? "aprobado" : "rechazado",
    });

    if (d.correoSolicitante && d.correoSolicitante.trim().includes("@")) {
      await this.correoService.enviarSolicitudAusenciaRevisada({
        para: d.correoSolicitante.trim(),
        nombreColaborador: d.nombreSolicitante || d.codigoSolicitante,
        urlProceso: d.urlProceso ?? undefined,
      });
    }

    const correosRRHH = await this.obtenerCorreosGestionHumana();
    const destinosInternos = Array.from(
      new Set(
        [d.jefeCorreo, ...correosRRHH].filter((c): c is string =>
          Boolean(c && c.trim().includes("@"))
        )
      )
    );

    if (destinosInternos.length > 0) {
      await this.despacharCorreo(
        destinosInternos,
        `Resolución final (${estadoFinal}) — Solicitud de ${d.nombreSolicitante}`,
        `Hola,\n\nSe ha registrado la resolución final de Gestión Humana:\n\n${detalle}`
      );
    }
  }
}