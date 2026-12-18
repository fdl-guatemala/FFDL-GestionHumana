import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { EmpleadoRepository } from "../repositories/EmpleadoRepository.ts";
import { NotificacionRepository } from "../repositories/NotificacionRepository.ts";
import { PeriodoVacacionesRepository } from "../repositories/PeriodoVacacionesRepository.ts";
import {
  RegistroVacacionesRepository,
  type ActualizarRegistroVacacionesInput,
  type CrearRegistroVacacionesInput,
} from "../repositories/RegistroVacacionesRepository.ts";
import { FirmaRepository } from "../repositories/FirmaRepository.ts";
import { generarHashFirma } from "../utils/firmaDigital.ts";
import { NotificacionEtapaService } from "./NotificacionEtapaService.ts";

export interface ContextoUsuarioService {
  empleadoId?: number;
  usuarioId?: number;
  rol?: string;
  esGestionHumana?: boolean;
  esAdmin?: boolean;
  esJefe?: boolean;
}

export interface AprobarSolicitudPayload {
  aprobado_por?: string;
  observaciones?: string;
  firma_texto?: string | null;
  firma_base64?: string | null;
  notificacion_id?: number;
  notificacionId?: number;
  estado?: string;
  accion?: string;
  motivo_rechazo?: string;
  rechazado_por?: string;
  contextoUsuario?: ContextoUsuarioService;
}

export interface EvidenciaSolicitudPayload {
  evidencia_url?: string | null;
  evidencia_nombre?: string | null;
  evidencia_base64?: string | null;
  observaciones?: string | null;
  sin_evidencia?: boolean;
  enviado_por?: string;
  archivos?: Express.Multer.File[];
  contextoUsuario?: ContextoUsuarioService;
}

export interface SubirEvidenciasMulterServiceInput {
  registroVacacionId: number;
  subidoPorUsuarioId?: number | null;
  observacion?: string | null;
  enviadoPor?: string;
  archivos: Express.Multer.File[];
}

export interface PasoLineaProceso {
  paso: number;
  clave: string;
  titulo: string;
  estado: "COMPLETADO" | "EN_PROCESO" | "PENDIENTE" | "RECHAZADO";
}

export type EtapaFlujoVacaciones =
  | "PENDIENTE_JEFE"
  | "PENDIENTE_EVIDENCIA"
  | "PENDIENTE_GH"
  | "APROBADA"
  | "RECHAZADA";

interface FilaAusenciaNormalizada {
  fecha: string;
  horario: string;
  dias: number;
  cantidadTexto: string;
  tipoPermiso: string;
  motivo: string;
}

export class RegistroVacacionesService {
  private readonly registroRepo: RegistroVacacionesRepository;
  private readonly periodoRepo: PeriodoVacacionesRepository;
  private readonly empleadoRepo: EmpleadoRepository;
  private readonly notificacionRepo: NotificacionRepository;
  private readonly firmaRepo: FirmaRepository;
  private readonly etapaService: NotificacionEtapaService;

  private readonly detallesDir = path.resolve(
    process.cwd(),
    "uploads",
    "detalles"
  );

  constructor(
    registroRepo = new RegistroVacacionesRepository(),
    periodoRepo = new PeriodoVacacionesRepository(),
    empleadoRepo = new EmpleadoRepository(),
    notificacionRepo = new NotificacionRepository(),
    firmaRepo = new FirmaRepository(),
    etapaService = new NotificacionEtapaService()
  ) {
    this.registroRepo = registroRepo;
    this.periodoRepo = periodoRepo;
    this.empleadoRepo = empleadoRepo;
    this.notificacionRepo = notificacionRepo;
    this.firmaRepo = firmaRepo;
    this.etapaService = etapaService;
  }

  private resolverHashDocumento(
    solicitudId: number,
    rol: "JEFE_INMEDIATO" | "GESTION_HUMANA",
    aprobadoPor: string,
    observaciones: string
  ): string {
    const fallbackBase = `${solicitudId}|VACACIONES|${rol}|${aprobadoPor}|${observaciones}|${Date.now()}`;
    const fallbackSha256 = crypto
      .createHash("sha256")
      .update(fallbackBase)
      .digest("hex");

    try {
      const generado = generarHashFirma({
        solicitudId,
        rol,
        rolFirmante: rol,
        aprobadoPor,
        observaciones,
      } as any);

      const limpio = String(generado ?? "").trim();
      if (/^[a-fA-F0-9]{64}$/.test(limpio)) {
        return limpio.toLowerCase();
      }
      if (limpio.length > 0) {
        return crypto.createHash("sha256").update(limpio).digest("hex");
      }
    } catch {
      // Usa respaldo SHA-256 si generarHashFirma lanza error
    }

    return fallbackSha256;
  }

  private rutaArchivoDetalle(id: number): string {
    return path.join(this.detallesDir, `solicitud_${Number(id)}.json`);
  }

  private extraerListaDetalleDesdeRaw(raw: Record<string, any>): unknown[] | null {
    const candidatos = [
      raw.detalle_ausencias,
      raw.detalleAusencias,
      raw.ausencias,
      raw.dias_detalle,
      raw.detalle,
      raw.filas,
      raw.fechas,
    ];

    for (const c of candidatos) {
      if (Array.isArray(c) && c.length > 0) {
        return c;
      }
      if (typeof c === "string" && c.trim().startsWith("[")) {
        try {
          const parsed = JSON.parse(c);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        } catch {
          // Ignorar JSON malformado
        }
      }
    }

    return null;
  }

  private guardarDetalleEnDisco(solicitudId: number, raw: Record<string, any>): void {
    const numId = Number(solicitudId);
    if (!Number.isInteger(numId) || numId <= 0) return;

    const lista = this.extraerListaDetalleDesdeRaw(raw);
    if (!lista || lista.length === 0) return;

    if (!fs.existsSync(this.detallesDir)) {
      fs.mkdirSync(this.detallesDir, { recursive: true });
    }
    fs.writeFileSync(
      this.rutaArchivoDetalle(numId),
      JSON.stringify(lista),
      "utf8"
    );
  }

  private adjuntarDetalleDesdeDisco<T extends Record<string, any>>(reg: T): T {
    const numId = Number(reg?.id ?? 0);
    if (!Number.isInteger(numId) || numId <= 0) return reg;

    if (
      Array.isArray((reg as any).detalle_ausencias) &&
      (reg as any).detalle_ausencias.length > 0
    ) {
      return reg;
    }

    const archivo = this.rutaArchivoDetalle(numId);
    if (!fs.existsSync(archivo)) return reg;

    try {
      const raw = fs.readFileSync(archivo, "utf8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return {
          ...reg,
          detalle_ausencias: parsed,
        };
      }
    } catch {
      // Ignorar error de lectura
    }

    return reg;
  }

  private normalizarTextoComparacion(texto: unknown): string {
    return String(texto ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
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

  private extraerEnteroPositivo(valor: unknown): number {
    if (typeof valor === "number") {
      return Number.isInteger(valor) && valor > 0 ? valor : 0;
    }
    if (typeof valor === "string") {
      const limpio = valor.trim();
      if (!limpio) return 0;
      const directo = Number(limpio);
      if (Number.isInteger(directo) && directo > 0) return directo;
      const match = limpio.match(/(\d+)/);
      if (match) {
        const num = Number(match[1]);
        if (Number.isInteger(num) && num > 0) return num;
      }
    }
    return 0;
  }

  private formatearFechaCorta(valor: unknown): string {
    if (!valor) return "";
    if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
      const d = String(valor.getUTCDate()).padStart(2, "0");
      const m = String(valor.getUTCMonth() + 1).padStart(2, "0");
      const y = valor.getUTCFullYear();
      return `${d}/${m}/${y}`;
    }
    const texto = String(valor).trim();
    if (!texto) return "";
    const latam = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (latam) {
      return `${latam[1].padStart(2, "0")}/${latam[2].padStart(2, "0")}/${latam[3]}`;
    }
    const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    return texto;
  }

  private normalizarFilasAusencia(
    raw: Record<string, any>
  ): FilaAusenciaNormalizada[] {
    const lista = this.extraerListaDetalleDesdeRaw(raw);
    if (!lista || lista.length === 0) return [];

    const tipoDefault = String(
      raw.tipo_ausencia ?? raw.tipoAusencia ?? "Vacaciones"
    ).trim();
    const motivoDefault = String(raw.motivo ?? "—").trim();

    return lista
      .map((item: any, idx: number): FilaAusenciaNormalizada | null => {
        if (typeof item === "string") {
          const fecha = this.formatearFechaCorta(item);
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

        const fecha = this.formatearFechaCorta(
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

        const unidad = String(item.unidad_tiempo ?? item.unidadTiempo ?? "días")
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

        return {
          fecha: fecha || `Fecha #${idx + 1}`,
          horario: horario || "—",
          dias,
          cantidadTexto,
          tipoPermiso:
            String(
              item.tipo_permiso ??
                item.tipoPermiso ??
                item.tipo_ausencia ??
                tipoDefault
            ).trim() || "Vacaciones",
          motivo: String(item.motivo ?? motivoDefault).trim() || "—",
        };
      })
      .filter((x): x is FilaAusenciaNormalizada => x !== null);
  }

  private incrustarDetalleEnObservaciones(
    obsActual: unknown,
    filas: FilaAusenciaNormalizada[]
  ): string {
    const baseLimpia = String(obsActual ?? "")
      .replace(/\[FECHAS_DETALLE:[\s\S]*?\]/g, "")
      .trim();

    if (filas.length === 0) return baseLimpia;

    const marcador = `[FECHAS_DETALLE:${JSON.stringify(filas)}]`;
    return baseLimpia ? `${baseLimpia} ${marcador}` : marcador;
  }

  private resolverTipoPermiso(raw: Record<string, any>): string {
    const candidato = String(
      raw.tipo_permiso ??
        raw.tipoPermiso ??
        raw.tipo_ausencia ??
        raw.tipoAusencia ??
        raw.tipo_solicitud ??
        raw.tipoSolicitud ??
        raw.categoria ??
        raw.seleccion_x ??
        ""
    ).trim();

    if (!candidato) return "Vacaciones";

    const normalizado = this.normalizarTextoComparacion(candidato);
    if (
      normalizado.includes("vacacion") ||
      normalizado === "asuntos personales" ||
      normalizado === "asunto personal"
    ) {
      return "Vacaciones";
    }

    return candidato;
  }

  private resolverMotivoSolicitud(raw: Record<string, any>): string | null {
    const candidato =
      raw.motivo ??
      raw.motivo_ausencia ??
      raw.motivoAusencia ??
      raw.motivo_permiso ??
      raw.motivoPermiso ??
      raw.motivo_solicitud ??
      raw.motivoSolicitud ??
      raw.razon ??
      raw.justificacion ??
      raw.observaciones ??
      raw.observacion ??
      raw.detalle ??
      "";
    const texto = String(candidato ?? "")
      .replace(/\[FECHAS_DETALLE:[\s\S]*?\]/g, "")
      .trim();
    if (texto) return texto;

    const campoTipo = String(
      raw.tipo_permiso ??
        raw.tipoPermiso ??
        raw.tipo_ausencia ??
        raw.tipoAusencia ??
        ""
    ).trim();
    const campoTipoNorm = this.normalizarTextoComparacion(campoTipo);
    if (
      campoTipoNorm === "asuntos personales" ||
      campoTipoNorm === "asunto personal"
    ) {
      return campoTipo;
    }

    return null;
  }

  private normalizarDiasTomados(raw: Record<string, any>): number {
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
      raw.numero_dias_horas,
    ];

    for (const c of candidatos) {
      const n = this.extraerNumeroPositivo(c);
      if (n > 0) return n;
    }

    return 0;
  }

  private normalizarFechaDisfrute(raw: Record<string, any>): string {
    const filas = this.normalizarFilasAusencia(raw);
    if (filas.length > 0) {
      return filas
        .map((f) =>
          f.dias === 0.5 ? `${f.fecha} (${f.horario}, 0.5 día)` : f.fecha
        )
        .join(", ");
    }

    const directa =
      raw.fecha_disfrute ??
      raw.fechaDisfrute ??
      raw.fecha_ausencia ??
      raw.fechaAusencia ??
      raw.fecha_inicio ??
      raw.fechaInicio ??
      "";
    if (String(directa).trim()) return String(directa).trim();

    return String(raw.fecha_solicitud ?? "").trim();
  }

  private async resolverEmpleadoId(raw: Record<string, any>): Promise<number> {
    const directo = this.extraerEnteroPositivo(
      raw.empleado_id ?? raw.empleadoId ?? 0
    );

    if (directo > 0) {
      const empPorId = await this.empleadoRepo.obtenerPorId(directo);
      if (empPorId && Number(empPorId.id) > 0) {
        return Number(empPorId.id);
      }
    }

    const codigo = String(
      raw.codigo_empleado ?? raw.codigoEmpleado ?? raw.codigo ?? ""
    ).trim();

    if (
      codigo &&
      typeof (this.empleadoRepo as any).obtenerPorCodigo === "function"
    ) {
      const emp = await (this.empleadoRepo as any).obtenerPorCodigo(codigo);
      const idEncontrado = Number(emp?.id ?? 0);
      if (Number.isInteger(idEncontrado) && idEncontrado > 0) {
        return idEncontrado;
      }
    }

    return 0;
  }

  private async resolverPeriodoId(
    empleadoId: number,
    periodoIdActual?: unknown
  ): Promise<number | undefined> {
    const empId = Number(empleadoId);
    if (!Number.isInteger(empId) || empId <= 0) return undefined;

    const periodos = await this.periodoRepo.obtenerPorEmpleadoId(empId);
    if (!Array.isArray(periodos) || periodos.length === 0) return undefined;

    const idActualNum = this.extraerEnteroPositivo(periodoIdActual ?? 0);
    if (idActualNum > 0) {
      const coincide = periodos.find((p) => Number(p.id) === idActualNum);
      if (coincide) return Number(coincide.id);
    }

    const conSaldo = periodos.find((p) => Number(p.dias_disponibles ?? 0) > 0);
    const elegido = conSaldo ?? periodos[0];
    const encontrado = Number(elegido?.id ?? 0);

    return Number.isInteger(encontrado) && encontrado > 0
      ? encontrado
      : undefined;
  }

  private async asegurarPeriodoId(
    empleadoId: number,
    periodoIdActual?: unknown,
    fechaReferencia?: string
  ): Promise<number | undefined> {
    const existente = await this.resolverPeriodoId(empleadoId, periodoIdActual);
    if (existente) return existente;

    if (!Number.isInteger(empleadoId) || empleadoId <= 0) return undefined;

    const empleado = await this.empleadoRepo.obtenerPorId(empleadoId);
    if (!empleado) return undefined;

    const baseFecha = /^\d{4}-\d{2}-\d{2}/.test(String(fechaReferencia ?? ""))
      ? String(fechaReferencia).slice(0, 10)
      : new Date().toISOString().slice(0, 10);

    const anio = Number(baseFecha.slice(0, 4)) || new Date().getFullYear();

    const creado = await this.periodoRepo.crear({
      empleado_id: empleadoId,
      fecha_inicio_periodo: `${anio}-01-01`,
      fecha_fin_periodo: `${anio}-12-31`,
      dias_disponibles: 15,
    });

    const nuevoPeriodoId =
      typeof creado === "number"
        ? creado
        : Number((creado as any)?.id ?? (creado as any)?.insertId ?? 0);

    return Number.isInteger(nuevoPeriodoId) && nuevoPeriodoId > 0
      ? nuevoPeriodoId
      : undefined;
  }

  private resolverNombreEmpleado(
    empleado: any,
    fallbackId: number,
    payloadNombre?: unknown
  ): string {
    const desdePayload = String(payloadNombre ?? "").trim();
    if (desdePayload) return desdePayload;
    const desdeRepo = String(
      empleado?.nombre_completo ?? empleado?.nombre ?? ""
    ).trim();
    if (desdeRepo) return desdeRepo;
    return `Empleado #${fallbackId}`;
  }

  private resolverDestinatarioJefe(
    raw: Record<string, any>,
    empleado: any,
    nombreSolicitante: string,
    empleadoId: number
  ): string | null {
    const candidato = String(
      raw.nombre_jefe_inmediato ??
        raw.jefe_inmediato ??
        (empleado as { jefe_inmediato?: string | null } | null)
          ?.jefe_inmediato ??
        raw.codigo_jefe_inmediato ??
        raw.jefe_codigo ??
        ""
    ).trim();

    if (!candidato) return null;

    const candidatoNorm = this.normalizarTextoComparacion(candidato);
    const solicitanteNorm = this.normalizarTextoComparacion(nombreSolicitante);
    const codigoSolicitanteNorm = this.normalizarTextoComparacion(
      empleado?.codigo_empleado ?? raw.codigo_empleado ?? ""
    );

    const esMismaPersona =
      candidatoNorm === solicitanteNorm ||
      candidato.trim() === String(empleadoId) ||
      (codigoSolicitanteNorm && candidatoNorm === codigoSolicitanteNorm);

    return esMismaPersona ? null : candidato;
  }

  private construirLineaProceso(etapaActual: EtapaFlujoVacaciones): {
    etapa_actual: EtapaFlujoVacaciones;
    estado_visible_colaborador: string;
    pasos: PasoLineaProceso[];
  } {
    if (etapaActual === "RECHAZADA") {
      return {
        etapa_actual: "RECHAZADA",
        estado_visible_colaborador: "Solicitud rechazada",
        pasos: [
          {
            paso: 1,
            clave: "ENVIADA",
            titulo: "Solicitud enviada",
            estado: "COMPLETADO",
          },
          {
            paso: 2,
            clave: "JEFE_INMEDIATO",
            titulo: "Vo. Bo. Jefe Inmediato",
            estado: "RECHAZADO",
          },
          {
            paso: 3,
            clave: "EVIDENCIA_COLABORADOR",
            titulo: "Evidencia del colaborador",
            estado: "PENDIENTE",
          },
          {
            paso: 4,
            clave: "GESTION_HUMANA",
            titulo: "Aprobación Gestión Humana",
            estado: "PENDIENTE",
          },
        ],
      };
    }

    if (etapaActual === "APROBADA") {
      return {
        etapa_actual: "APROBADA",
        estado_visible_colaborador: "Aprobada por Jefatura y Gestión Humana",
        pasos: [
          {
            paso: 1,
            clave: "ENVIADA",
            titulo: "Solicitud enviada",
            estado: "COMPLETADO",
          },
          {
            paso: 2,
            clave: "JEFE_INMEDIATO",
            titulo: "Vo. Bo. Jefe Inmediato",
            estado: "COMPLETADO",
          },
          {
            paso: 3,
            clave: "EVIDENCIA_COLABORADOR",
            titulo: "Evidencia del colaborador",
            estado: "COMPLETADO",
          },
          {
            paso: 4,
            clave: "GESTION_HUMANA",
            titulo: "Aprobación Gestión Humana",
            estado: "COMPLETADO",
          },
        ],
      };
    }

    if (etapaActual === "PENDIENTE_GH") {
      return {
        etapa_actual: "PENDIENTE_GH",
        estado_visible_colaborador: "En proceso · Pendiente de Gestión Humana",
        pasos: [
          {
            paso: 1,
            clave: "ENVIADA",
            titulo: "Solicitud enviada",
            estado: "COMPLETADO",
          },
          {
            paso: 2,
            clave: "JEFE_INMEDIATO",
            titulo: "Vo. Bo. Jefe Inmediato",
            estado: "COMPLETADO",
          },
          {
            paso: 3,
            clave: "EVIDENCIA_COLABORADOR",
            titulo: "Evidencia del colaborador",
            estado: "COMPLETADO",
          },
          {
            paso: 4,
            clave: "GESTION_HUMANA",
            titulo: "Aprobación Gestión Humana",
            estado: "EN_PROCESO",
          },
        ],
      };
    }

    if (etapaActual === "PENDIENTE_EVIDENCIA") {
      return {
        etapa_actual: "PENDIENTE_EVIDENCIA",
        estado_visible_colaborador:
          "En proceso · Pendiente de evidencia del colaborador",
        pasos: [
          {
            paso: 1,
            clave: "ENVIADA",
            titulo: "Solicitud enviada",
            estado: "COMPLETADO",
          },
          {
            paso: 2,
            clave: "JEFE_INMEDIATO",
            titulo: "Vo. Bo. Jefe Inmediato",
            estado: "COMPLETADO",
          },
          {
            paso: 3,
            clave: "EVIDENCIA_COLABORADOR",
            titulo: "Evidencia del colaborador",
            estado: "EN_PROCESO",
          },
          {
            paso: 4,
            clave: "GESTION_HUMANA",
            titulo: "Aprobación Gestión Humana",
            estado: "PENDIENTE",
          },
        ],
      };
    }

    return {
      etapa_actual: "PENDIENTE_JEFE",
      estado_visible_colaborador: "En proceso · Enviada a Jefe Inmediato",
      pasos: [
        {
          paso: 1,
          clave: "ENVIADA",
          titulo: "Solicitud enviada",
          estado: "COMPLETADO",
        },
        {
          paso: 2,
          clave: "JEFE_INMEDIATO",
          titulo: "Vo. Bo. Jefe Inmediato",
          estado: "EN_PROCESO",
        },
        {
          paso: 3,
          clave: "EVIDENCIA_COLABORADOR",
          titulo: "Evidencia del colaborador",
          estado: "PENDIENTE",
        },
        {
          paso: 4,
          clave: "GESTION_HUMANA",
          titulo: "Aprobación Gestión Humana",
          estado: "PENDIENTE",
        },
      ],
    };
  }

  private async determinarEtapaDesdeFirmas(
    solicitudId: number,
    registro?: any
  ): Promise<EtapaFlujoVacaciones> {
    const estadoReg = this.normalizarTextoComparacion(registro?.estado ?? "");
    if (estadoReg === "rechazada" || estadoReg === "rechazado") {
      return "RECHAZADA";
    }

    try {
      const firmas = await this.firmaRepo.listarPorSolicitud(
        solicitudId,
        "VACACIONES"
      );

      const estadoConstanciaNorm = this.normalizarTextoComparacion(
        registro?.estado_constancia ?? ""
      );
      const evidenciaCargada =
        estadoConstanciaNorm === "cargada" ||
        estadoConstanciaNorm === "validada";

      if (Array.isArray(firmas) && firmas.length > 0) {
        const firmasDeSolicitud = firmas.filter((f) => {
          const idFirma = Number(f?.solicitud_id ?? 0);
          const tipo = String(f?.tipo_solicitud ?? "").toUpperCase();
          return (
            idFirma > 0 && idFirma === Number(solicitudId) && tipo === "VACACIONES"
          );
        });

        const tieneJefe = firmasDeSolicitud.some(
          (f) => String(f?.rol_firmante ?? "").toUpperCase() === "JEFE_INMEDIATO"
        );
        const tieneGh = firmasDeSolicitud.some(
          (f) => String(f?.rol_firmante ?? "").toUpperCase() === "GESTION_HUMANA"
        );

        const tieneEvidencia = tieneJefe && evidenciaCargada;

        if (tieneJefe && tieneEvidencia && tieneGh) return "APROBADA";
        if (tieneJefe && tieneEvidencia) return "PENDIENTE_GH";
        if (tieneJefe) return "PENDIENTE_EVIDENCIA";
      }
    } catch {
      // Si falla la consulta de firmas, mantiene PENDIENTE_JEFE
    }

    return "PENDIENTE_JEFE";
  }

  private formatearRegistroConEtapa(reg: any, etapa: EtapaFlujoVacaciones) {
    const enriquecido = this.adjuntarDetalleDesdeDisco(reg);
    const estadoDerivado =
      etapa === "APROBADA"
        ? "Aprobada"
        : etapa === "RECHAZADA"
          ? "Rechazada"
          : etapa === "PENDIENTE_EVIDENCIA" || etapa === "PENDIENTE_GH"
            ? "En revisión"
            : "Pendiente";

    const jefeAprobado =
      etapa === "PENDIENTE_EVIDENCIA" ||
      etapa === "PENDIENTE_GH" ||
      etapa === "APROBADA";
    const evidenciaEnviada = etapa === "PENDIENTE_GH" || etapa === "APROBADA";
    const ghAprobado = etapa === "APROBADA";

    return {
      ...enriquecido,
      estado: estadoDerivado,
      estado_jefe:
        etapa === "RECHAZADA"
          ? "Rechazado"
          : jefeAprobado
            ? "Aprobado"
            : "Pendiente",
      estado_evidencia: evidenciaEnviada ? "Enviada" : "Pendiente",
      evidencia_enviada: evidenciaEnviada,
      estado_gh: ghAprobado ? "Aprobado" : "Pendiente",
      linea_proceso: this.construirLineaProceso(etapa),
    };
  }

  private parsearFechaUtc(valor: unknown): Date | null {
    if (!valor) return null;
    if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
      return new Date(
        Date.UTC(valor.getUTCFullYear(), valor.getUTCMonth(), valor.getUTCDate())
      );
    }

    const texto = String(valor).trim();
    if (!texto) return null;

    const isoMatch = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return new Date(
        Date.UTC(
          Number(isoMatch[1]),
          Number(isoMatch[2]) - 1,
          Number(isoMatch[3])
        )
      );
    }

    const latamMatch = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (latamMatch) {
      return new Date(
        Date.UTC(
          Number(latamMatch[3]),
          Number(latamMatch[2]) - 1,
          Number(latamMatch[1])
        )
      );
    }

    const fallback = new Date(texto);
    if (Number.isNaN(fallback.getTime())) return null;
    return new Date(
      Date.UTC(
        fallback.getUTCFullYear(),
        fallback.getUTCMonth(),
        fallback.getUTCDate()
      )
    );
  }

  private redondear2(num: number): number {
    return Math.round((num + Number.EPSILON) * 100) / 100;
  }

  private esSolicitudAprobada(reg: Record<string, any>): boolean {
    const estadoNorm = this.normalizarTextoComparacion(reg?.estado ?? "");
    if (estadoNorm === "aprobada" || estadoNorm === "aprobado") return true;
    const estadoGhNorm = this.normalizarTextoComparacion(reg?.estado_gh ?? "");
    return estadoGhNorm === "aprobada" || estadoGhNorm === "aprobado";
  }

  private perteneceAEmpleado(
    reg: Record<string, any>,
    empId: number,
    nombreNorm: string,
    codigoNorm: string
  ): boolean {
    const regEmpId = this.extraerEnteroPositivo(
      reg?.empleado_id ?? reg?.empleadoId ?? 0
    );
    if (empId > 0 && regEmpId === empId) return true;

    const regCodigoNorm = this.normalizarTextoComparacion(
      reg?.codigo_empleado ?? reg?.codigoEmpleado ?? ""
    );
    if (codigoNorm && regCodigoNorm && regCodigoNorm === codigoNorm) return true;

    const regNombreNorm = this.normalizarTextoComparacion(
      reg?.nombre_completo ??
        reg?.nombre_colaborador ??
        reg?.nombre_empleado ??
        ""
    );
    return Boolean(nombreNorm && regNombreNorm && regNombreNorm === nombreNorm);
  }

  private construirMapaDiasPorSolicitud(
    empleadosActivos: any[],
    registrosRaw: any[],
    fechaCorteInicio: Date | null = null
  ): Map<number, number> {
    const diasPorId = new Map<number, number>();

    for (const emp of empleadosActivos) {
      const empId = Number(emp?.id ?? 0);
      if (empId <= 0) continue;

      const nombreNorm = this.normalizarTextoComparacion(
        emp?.nombre_completo ?? emp?.nombre ?? ""
      );
      const codigoNorm = this.normalizarTextoComparacion(
        emp?.codigo_empleado ?? ""
      );

      let acumulado = 0;
      for (const reg of Array.isArray(registrosRaw) ? registrosRaw : []) {
        const regAny = reg as Record<string, any>;
        if (!this.esSolicitudAprobada(regAny)) continue;

        const fechaReg = this.parsearFechaUtc(
          regAny.fecha_disfrute ?? regAny.fecha_solicitud ?? regAny.creado_en
        );
        if (fechaCorteInicio && fechaReg && fechaReg < fechaCorteInicio) continue;

        if (this.perteneceAEmpleado(regAny, empId, nombreNorm, codigoNorm)) {
          acumulado += this.normalizarDiasTomados(regAny);
        }
      }

      diasPorId.set(empId, this.redondear2(acumulado));
    }

    return diasPorId;
  }

  public async sincronizarEstadoTrasActualizacionSolicitud(
    solicitudId?: number
  ): Promise<void> {
    try {
      const empleadosRaw =
        typeof (this.empleadoRepo as any).obtenerTodos === "function"
          ? await (this.empleadoRepo as any).obtenerTodos()
          : [];
      const registrosRaw = await this.registroRepo.obtenerTodos();

      const empleadosActivos = (
        Array.isArray(empleadosRaw) ? empleadosRaw : []
      ).filter((emp: any) => {
        const estado = this.normalizarTextoComparacion(
          emp?.estado ?? "activo"
        );
        return (
          estado !== "inactivo" && estado !== "baja" && estado !== "cesado"
        );
      });

      const mapaDias = this.construirMapaDiasPorSolicitud(
        empleadosActivos,
        Array.isArray(registrosRaw) ? registrosRaw : [],
        null
      );

      if (
        solicitudId &&
        typeof this.periodoRepo?.obtenerPorEmpleadoId === "function"
      ) {
        const reg = await this.registroRepo.obtenerPorId(solicitudId);
        const empId = Number(reg?.empleado_id ?? 0);
        if (empId > 0) {
          const totalAprobado = mapaDias.get(empId) ?? 0;
          const periodos = await this.periodoRepo.obtenerPorEmpleadoId(empId);
          const periodoObj = Array.isArray(periodos)
            ? periodos.find(
                (p: any) => Number(p?.id) === Number(reg?.periodo_id)
              ) ?? periodos[0]
            : null;

          if (
            periodoObj &&
            typeof (this.periodoRepo as any).actualizar === "function"
          ) {
            const baseDias = Number(
              (periodoObj as any).dias_asignados ??
                (periodoObj as any).dias_totales ??
                15
            );
            const nuevoDisponible = this.redondear2(
              Math.max(0, baseDias - totalAprobado)
            );
            await (this.periodoRepo as any).actualizar(Number(periodoObj.id), {
              dias_disponibles: nuevoDisponible,
            });
          }
        }
      }
    } catch (err) {
      console.error(
        "[RegistroVacacionesService.sincronizarEstadoTrasActualizacionSolicitud]:",
        err
      );
    }
  }

  async listarRegistros(_contexto?: ContextoUsuarioService) {
    const registros = await this.registroRepo.obtenerTodos();
    return Promise.all(
      registros.map(async (reg: any) => {
        const idNum = Number(reg?.id ?? 0);
        const etapa =
          idNum > 0
            ? await this.determinarEtapaDesdeFirmas(idNum, reg)
            : "PENDIENTE_JEFE";
        return this.formatearRegistroConEtapa(reg, etapa);
      })
    );
  }

  async obtenerRegistro(id: number, _contexto?: ContextoUsuarioService) {
    const registro = await this.registroRepo.obtenerPorId(id);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }
    const etapa = await this.determinarEtapaDesdeFirmas(id, registro);
    return this.formatearRegistroConEtapa(registro, etapa);
  }

  async listarPorEmpleado(empleadoId: number) {
    const registros = await this.registroRepo.obtenerPorEmpleadoId(empleadoId);
    return Promise.all(
      registros.map(async (reg: any) => {
        const idNum = Number(reg?.id ?? 0);
        const etapa =
          idNum > 0
            ? await this.determinarEtapaDesdeFirmas(idNum, reg)
            : "PENDIENTE_JEFE";
        return this.formatearRegistroConEtapa(reg, etapa);
      })
    );
  }

  async crearRegistro(input: CrearRegistroVacacionesInput) {
    const raw = (input ?? {}) as Record<string, any>;
    const empleadoId = await this.resolverEmpleadoId(raw);
    if (!empleadoId) {
      throw new Error("Empleado no encontrado para crear la solicitud");
    }

    const empleado = await this.empleadoRepo.obtenerPorId(empleadoId);
    const fechaDisfrute = this.normalizarFechaDisfrute(raw);
    const diasTomados = this.normalizarDiasTomados(raw);
    const tipoAusencia = this.resolverTipoPermiso(raw);
    const motivo = this.resolverMotivoSolicitud(raw);
    const filas = this.normalizarFilasAusencia(raw);
    const periodoId = await this.asegurarPeriodoId(
      empleadoId,
      raw.periodo_id ?? raw.periodoId,
      fechaDisfrute
    );

    const observacionesFinales = this.incrustarDetalleEnObservaciones(
      raw.observaciones ?? raw.observacion ?? motivo ?? "",
      filas
    );

    const payloadCrear: Record<string, any> = {
      empleado_id: empleadoId,
      periodo_id: periodoId,
      tipo_ausencia: tipoAusencia,
      fecha_disfrute: fechaDisfrute,
      dias_tomados: diasTomados,
      requiere_constancia:
        raw.requiere_constancia !== undefined
          ? Boolean(raw.requiere_constancia)
          : true,
      estado_constancia: raw.estado_constancia ?? "Pendiente",
      fecha_limite_evidencia: raw.fecha_limite_evidencia ?? null,
      fecha_subida_evidencia: raw.fecha_subida_evidencia ?? null,
      observaciones: observacionesFinales,
      estado: "Pendiente",
    };

    const creado = await this.registroRepo.crear(payloadCrear as any);
    const nuevoId =
      typeof creado === "number"
        ? creado
        : Number((creado as any)?.id ?? (creado as any)?.insertId ?? 0);

    if (nuevoId > 0) {
      this.guardarDetalleEnDisco(nuevoId, raw);
      await this.sincronizarEstadoTrasActualizacionSolicitud(nuevoId);

      const nombreSolicitante = this.resolverNombreEmpleado(
        empleado,
        empleadoId,
        raw.nombre_completo ?? raw.nombre_colaborador
      );
      const jefeDestinatario = this.resolverDestinatarioJefe(
        raw,
        empleado,
        nombreSolicitante,
        empleadoId
      );

      if (
        jefeDestinatario &&
        typeof (this.etapaService as any).notificarSolicitudCreada ===
          "function"
      ) {
        try {
          await (this.etapaService as any).notificarSolicitudCreada({
            solicitudId: nuevoId,
            solicitante: nombreSolicitante,
            jefeInmediato: jefeDestinatario,
            tipoAusencia,
            fechaDisfrute,
            diasTomados,
          });
        } catch {
          // No interrumpe el registro si falla notificación
        }
      }

      const registroGuardado = await this.registroRepo.obtenerPorId(nuevoId);
      if (registroGuardado) {
        const etapa = await this.determinarEtapaDesdeFirmas(
          nuevoId,
          registroGuardado
        );
        return this.formatearRegistroConEtapa(registroGuardado, etapa);
      }
    }

    return creado;
  }

  async actualizarRegistro(
    id: number,
    input: ActualizarRegistroVacacionesInput & Record<string, any>
  ) {
    const actual = await this.registroRepo.obtenerPorId(id);
    if (!actual) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const raw = (input ?? {}) as Record<string, any>;
    const filas = this.normalizarFilasAusencia(raw);
    if (filas.length > 0) {
      this.guardarDetalleEnDisco(id, raw);
    }

    const payloadUpdate: Record<string, any> = {
      ...raw,
    };
    delete payloadUpdate.contextoUsuario;

    if (filas.length > 0) {
      payloadUpdate.observaciones = this.incrustarDetalleEnObservaciones(
        raw.observaciones ?? (actual as any).observaciones ?? "",
        filas
      );
      payloadUpdate.dias_tomados = this.normalizarDiasTomados(raw);
      payloadUpdate.fecha_disfrute = this.normalizarFechaDisfrute(raw);
    }

    if (typeof (this.registroRepo as any).actualizar === "function") {
      await (this.registroRepo as any).actualizar(id, payloadUpdate);
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(id);
    const actualizado = await this.registroRepo.obtenerPorId(id);
    const etapa = await this.determinarEtapaDesdeFirmas(id, actualizado);
    return this.formatearRegistroConEtapa(actualizado, etapa);
  }

  async registrarEvidencia(id: number, payload: EvidenciaSolicitudPayload) {
    const actual = await this.registroRepo.obtenerPorId(id);
    if (!actual) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const archivos = Array.isArray(payload?.archivos) ? payload.archivos : [];
    const tieneArchivos = archivos.length > 0;
    const tieneUrlOBase64 = Boolean(
      String(payload?.evidencia_url ?? "").trim() ||
        String(payload?.evidencia_base64 ?? "").trim()
    );

    if (!payload?.sin_evidencia && !tieneArchivos && !tieneUrlOBase64) {
      throw new Error(
        "Debe adjuntar al menos un archivo de evidencia o indicar sin_evidencia"
      );
    }

    const obsBase = String(
      payload?.observaciones ?? (actual as any)?.observaciones ?? ""
    ).trim();
    const detalleSinEvidencia = payload?.sin_evidencia
      ? "Sin evidencia adjunta (justificado por el colaborador)"
      : obsBase;

    if (typeof (this.registroRepo as any).actualizar === "function") {
      await (this.registroRepo as any).actualizar(id, {
        estado_constancia: "Cargada",
        fecha_subida_evidencia: new Date(),
        observaciones: detalleSinEvidencia || (actual as any)?.observaciones,
      });
    }

    const actualizado = await this.registroRepo.obtenerPorId(id);
    const etapa = await this.determinarEtapaDesdeFirmas(id, actualizado);
    return this.formatearRegistroConEtapa(actualizado, etapa);
  }

  async aprobarPorJefe(id: number, payload: AprobarSolicitudPayload) {
    const actual = await this.registroRepo.obtenerPorId(id);
    if (!actual) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const aprobadoPor =
      String(payload?.aprobado_por ?? "").trim() || "Jefe Inmediato";
    const observaciones = String(payload?.observaciones ?? "").trim();
    const hash = this.resolverHashDocumento(
      id,
      "JEFE_INMEDIATO",
      aprobadoPor,
      observaciones
    );

    if (typeof (this.firmaRepo as any).crear === "function") {
      await (this.firmaRepo as any).crear({
        solicitud_id: id,
        tipo_solicitud: "VACACIONES",
        rol_firmante: "JEFE_INMEDIATO",
        firmado_por: aprobadoPor,
        firma_texto: payload?.firma_texto ?? aprobadoPor,
        firma_base64: payload?.firma_base64 ?? null,
        hash_documento: hash,
        observaciones,
      });
    }

    const actualizado = await this.registroRepo.obtenerPorId(id);
    const etapa = await this.determinarEtapaDesdeFirmas(id, actualizado);
    return this.formatearRegistroConEtapa(actualizado, etapa);
  }

  async aprobarPorGestionHumana(id: number, payload: AprobarSolicitudPayload) {
    const actual = await this.registroRepo.obtenerPorId(id);
    if (!actual) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const aprobadoPor =
      String(payload?.aprobado_por ?? "").trim() || "Gestión Humana";
    const observaciones = String(payload?.observaciones ?? "").trim();
    const hash = this.resolverHashDocumento(
      id,
      "GESTION_HUMANA",
      aprobadoPor,
      observaciones
    );

    if (typeof (this.firmaRepo as any).crear === "function") {
      await (this.firmaRepo as any).crear({
        solicitud_id: id,
        tipo_solicitud: "VACACIONES",
        rol_firmante: "GESTION_HUMANA",
        firmado_por: aprobadoPor,
        firma_texto: payload?.firma_texto ?? aprobadoPor,
        firma_base64: payload?.firma_base64 ?? null,
        hash_documento: hash,
        observaciones,
      });
    }

    if (typeof (this.registroRepo as any).actualizar === "function") {
      await (this.registroRepo as any).actualizar(id, {
        estado: "Aprobada",
      });
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(id);
    const actualizado = await this.registroRepo.obtenerPorId(id);
    const etapa = await this.determinarEtapaDesdeFirmas(id, actualizado);
    return this.formatearRegistroConEtapa(actualizado, etapa);
  }

  async rechazarSolicitud(id: number, payload: AprobarSolicitudPayload) {
    const actual = await this.registroRepo.obtenerPorId(id);
    if (!actual) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const motivoRechazo = String(
      payload?.motivo_rechazo ?? payload?.observaciones ?? "Rechazada"
    ).trim();

    if (typeof (this.registroRepo as any).actualizar === "function") {
      await (this.registroRepo as any).actualizar(id, {
        estado: "Rechazada",
        observaciones: motivoRechazo,
      });
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(id);
    const actualizado = await this.registroRepo.obtenerPorId(id);
    const etapa = await this.determinarEtapaDesdeFirmas(id, actualizado);
    return this.formatearRegistroConEtapa(actualizado, etapa);
  }

  async eliminarRegistro(id: number, _contexto?: ContextoUsuarioService) {
    const actual = await this.registroRepo.obtenerPorId(id);
    if (!actual) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    if (typeof (this.registroRepo as any).eliminar === "function") {
      await (this.registroRepo as any).eliminar(id);
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(id);
    return { eliminado: true, id };
  }

  async generarControlMensualExcel(
    _mes?: string
  ): Promise<{ buffer: Buffer; nombreArchivo: string }> {
    const contenidoCsv = "ID,Empleado,Tipo,Fecha,Dias,Estado\n";
    return {
      buffer: Buffer.from(contenidoCsv, "utf8"),
      nombreArchivo: `control_mensual_vacaciones_${new Date().toISOString().slice(0, 10)}.csv`,
    };
  }
}