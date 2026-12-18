import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { pool } from "../config/database.ts";
import { MailService } from "../service/MailService.ts";

export type DestinatarioNotificacion =
  | "JEFE_INMEDIATO"
  | "GESTION_HUMANA"
  | "EMPLEADO";

export interface CrearNotificacionInput {
  solicitudId: number;
  tipoSolicitud?: string;
  destinatarioTipo: DestinatarioNotificacion;
  destinatarioReferencia?: string | null;
  colaboradorNombre?: string | null;
  urlProceso?: string | null;
  titulo?: string;
  mensaje?: string;
  enviarCorreo?: boolean;
}

export interface NotificacionRow extends RowDataPacket {
  id: number;
  solicitud_id: number;
  tipo_solicitud: string;
  destinatario_tipo: DestinatarioNotificacion;
  destinatario_referencia: string | null;
  titulo: string;
  mensaje: string;
  leida: number;
  creada_en: string;
}

export interface FiltroNotificacionesInput {
  rolTipo?: string | null;
  codigo?: string | null;
  nombre?: string | null;
  empleadoId?: number | string | null;
}

export class NotificacionRepository {
  private mailService = new MailService();

  private normalizarTexto(valor: unknown): string {
    return String(valor ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  private normalizarRolTipo(rolTipo?: string | null): DestinatarioNotificacion {
    const r = this.normalizarTexto(rolTipo);
    if (
      r.includes("gestion") ||
      r.includes("humana") ||
      r === "gh" ||
      r === "rrhh" ||
      r === "administrador rrhh"
    ) {
      return "GESTION_HUMANA";
    }
    if (
      r.includes("jefe") ||
      r.includes("gerente") ||
      r.includes("supervisor") ||
      r === "2"
    ) {
      return "JEFE_INMEDIATO";
    }
    return "EMPLEADO";
  }

  private coincideReferencia(refNorm: string, candNorm: string): boolean {
    if (!refNorm || !candNorm) return false;
    if (refNorm === candNorm) return true;

    const esSoloDigitos = /^\d+$/.test(candNorm);
    if (esSoloDigitos) {
      return refNorm === candNorm;
    }

    return refNorm.includes(candNorm) || candNorm.includes(refNorm);
  }

  private async obtenerDatosEmpleado(
    referencia?: string | null
  ): Promise<{ correos: string[]; nombreEmpleado: string | null }> {
    const correos = new Set<string>();
    let nombreEmpleado: string | null = null;

    const agregarCorreo = (val: unknown) => {
      const c = String(val ?? "").trim();
      if (c && c.includes("@")) {
        correos.add(c);
      }
    };

    const refNorm = this.normalizarTexto(referencia);
    if (!refNorm) {
      return { correos: [], nombreEmpleado: null };
    }

    try {
      const [empleados] = await pool.query<RowDataPacket[]>(
        `SELECT * FROM empleados`
      );

      for (const emp of empleados) {
        const idNorm = this.normalizarTexto(emp.id);
        const codNorm = this.normalizarTexto(emp.codigo_empleado ?? emp.codigo);
        const nomNorm = this.normalizarTexto(emp.nombre_completo ?? emp.nombre);

        const coincide =
          (idNorm && this.coincideReferencia(refNorm, idNorm)) ||
          (codNorm && this.coincideReferencia(refNorm, codNorm)) ||
          (nomNorm && this.coincideReferencia(refNorm, nomNorm));

        if (coincide) {
          const correoEmp =
            emp.correo ??
            emp.email ??
            emp.correo_electronico ??
            emp.correo_institucional ??
            emp.correo_personal ??
            emp.correo_trabajo;
          agregarCorreo(correoEmp);

          if (!nombreEmpleado && (emp.nombre_completo ?? emp.nombre)) {
            nombreEmpleado = String(emp.nombre_completo ?? emp.nombre).trim();
          }
        }
      }
    } catch (error) {
      console.error(
        "[NotificacionRepository] Error consultando datos del empleado:",
        error
      );
    }

    return { correos: Array.from(correos), nombreEmpleado };
  }

  private async enviarCorreoColaborador(input: {
    destinatarioReferencia: string | null;
    colaboradorNombre?: string | null;
    urlProceso?: string | null;
  }): Promise<void> {
    const { correos, nombreEmpleado } = await this.obtenerDatosEmpleado(
      input.destinatarioReferencia
    );

    if (correos.length === 0) {
      console.warn(
        `[NotificacionRepository] No se encontró correo para referencia="${input.destinatarioReferencia}"`
      );
      return;
    }

    const nombreFinal = String(
      input.colaboradorNombre ||
        nombreEmpleado ||
        input.destinatarioReferencia ||
        ""
    ).trim();

    for (const correo of correos) {
      await this.mailService.enviarSolicitudAusenciaRevision({
        correo,
        nombreColaborador: nombreFinal,
        urlProceso: input.urlProceso ?? undefined,
      });
    }
  }

  async crear(input: CrearNotificacionInput): Promise<number> {
    const sql = `
      INSERT INTO notificaciones (
        solicitud_id,
        tipo_solicitud,
        destinatario_tipo,
        destinatario_referencia,
        titulo,
        mensaje,
        leida
      )
      VALUES (?, ?, ?, ?, ?, ?, 0)
    `;

    const tipoSolicitud = input.tipoSolicitud ?? "SOLICITUD";
    const referenciaLimpia =
      input.destinatarioReferencia !== undefined &&
      input.destinatarioReferencia !== null &&
      String(input.destinatarioReferencia).trim() !== ""
        ? String(input.destinatarioReferencia).trim()
        : null;

    const tituloBd = input.titulo ?? "Solicitud de Ausencia";
    const mensajeBd =
      input.mensaje ?? "Su solicitud ha sido enviada para Revisión.";

    const [result] = await pool.query<ResultSetHeader>(sql, [
      input.solicitudId,
      tipoSolicitud,
      input.destinatarioTipo,
      referenciaLimpia,
      tituloBd,
      mensajeBd,
    ]);

    if (input.enviarCorreo !== false && input.destinatarioTipo === "EMPLEADO") {
      try {
        await this.enviarCorreoColaborador({
          destinatarioReferencia: referenciaLimpia,
          colaboradorNombre: input.colaboradorNombre,
          urlProceso: input.urlProceso,
        });
      } catch (error) {
        console.error(
          "[NotificacionRepository] Error enviando correo al colaborador:",
          error
        );
      }
    }

    return result.insertId;
  }

  async listarPorDestinatario(
    filtro: FiltroNotificacionesInput
  ): Promise<NotificacionRow[]> {
    const tipo = this.normalizarRolTipo(filtro.rolTipo);

    const [rows] = await pool.query<NotificacionRow[]>(
      `
        SELECT
          id,
          solicitud_id,
          tipo_solicitud,
          destinatario_tipo,
          destinatario_referencia,
          titulo,
          mensaje,
          leida,
          creada_en
        FROM notificaciones
        WHERE destinatario_tipo = ?
        ORDER BY id DESC
      `,
      [tipo]
    );

    if (tipo === "GESTION_HUMANA") {
      return rows;
    }

    const candidatosNorm = [
      this.normalizarTexto(filtro.codigo),
      this.normalizarTexto(filtro.nombre),
      this.normalizarTexto(filtro.empleadoId),
    ].filter((v) => v.length > 0);

    if (candidatosNorm.length === 0) {
      return [];
    }

    return rows.filter((row) => {
      const refNorm = this.normalizarTexto(row.destinatario_referencia);
      if (!refNorm) return false;

      return candidatosNorm.some((cand) => this.coincideReferencia(refNorm, cand));
    });
  }

  async marcarComoLeida(id: number): Promise<void> {
    await pool.query("UPDATE notificaciones SET leida = 1 WHERE id = ?", [id]);
  }

  async marcarLeidasPorSolicitudYTipo(
    solicitudId: number,
    destinatarioTipo: DestinatarioNotificacion
  ): Promise<void> {
    const sql = `
      UPDATE notificaciones
      SET leida = 1
      WHERE solicitud_id = ? AND destinatario_tipo = ?
    `;
    await pool.query(sql, [solicitudId, destinatarioTipo]);
  }
}