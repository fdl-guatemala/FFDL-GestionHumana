import { EmpleadoRepository } from "../repositories/EmpleadoRepository.ts";
import { NotificacionRepository } from "../repositories/NotificacionRepository.ts";
import { PeriodoVacacionesRepository } from "../repositories/PeriodoVacacionesRepository.ts";
import {
  RegistroVacacionesRepository,
  type ActualizarRegistroVacacionesInput,
  type CrearRegistroVacacionesInput,
  type EvidenciaAusencia,
} from "../repositories/RegistroVacacionesRepository.ts";
import { FirmaRepository } from "../repositories/FirmaRepository.ts";
import { generarHashFirma } from "../utils/firmaDigital.ts";
import { NotificacionEtapaService } from "./NotificacionEtapaService.ts";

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
}

export interface EvidenciaSolicitudPayload {
  evidencia_url?: string | null;
  evidencia_nombre?: string | null;
  evidencia_base64?: string | null;
  observaciones?: string | null;
  sin_evidencia?: boolean;
  enviado_por?: string;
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

export class RegistroVacacionesService {
  private readonly registroRepo: RegistroVacacionesRepository;
  private readonly periodoRepo: PeriodoVacacionesRepository;
  private readonly empleadoRepo: EmpleadoRepository;
  private readonly notificacionRepo: NotificacionRepository;
  private readonly firmaRepo: FirmaRepository;
  private readonly etapaService: NotificacionEtapaService;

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

  private resolverTipoPermiso(raw: Record<string, any>): string {
    const candidato =
      raw.tipo_permiso ??
      raw.tipoPermiso ??
      raw.tipo_ausencia ??
      raw.tipoAusencia ??
      raw.tipo_solicitud ??
      raw.tipoSolicitud ??
      raw.categoria ??
      "Vacaciones";
    const texto = String(candidato ?? "").trim();
    return texto || "Vacaciones";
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
    const texto = String(candidato ?? "").trim();
    return texto ? texto : null;
  }

  private normalizarDiasTomados(raw: Record<string, any>): number {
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

    const listas = [
      raw.detalle_ausencias,
      raw.detalleAusencias,
      raw.ausencias,
      raw.dias_detalle,
      raw.detalle,
      raw.filas,
    ];

    for (const lista of listas) {
      if (Array.isArray(lista) && lista.length > 0) {
        const suma = lista.reduce((acc: number, item: any) => {
          if (typeof item === "number") {
            return Number.isFinite(item) && item > 0 ? acc + item : acc;
          }
          if (typeof item === "string") {
            const n = this.extraerNumeroPositivo(item);
            return acc + (n > 0 ? n : 1);
          }
          if (item && typeof item === "object") {
            const val =
              item.dias_tomados ??
              item.diasTomados ??
              item.dias ??
              item.cantidad ??
              item.total_dias ??
              item.horas ??
              item.dias_horas_solicitadas ??
              item.numero_dias_horas ??
              1;
            const n = this.extraerNumeroPositivo(val);
            return acc + (n > 0 ? n : 1);
          }
          return acc + 1;
        }, 0);
        if (suma > 0) return suma;
      }
    }

    return 0;
  }

  private normalizarFechaDisfrute(raw: Record<string, any>): string {
    const directa =
      raw.fecha_disfrute ??
      raw.fechaDisfrute ??
      raw.fecha_ausencia ??
      raw.fechaAusencia ??
      raw.fecha_inicio ??
      raw.fechaInicio ??
      "";
    if (String(directa).trim()) return String(directa).trim();

    const listas = [raw.detalle_ausencias, raw.detalleAusencias, raw.ausencias];
    for (const lista of listas) {
      if (
        Array.isArray(lista) &&
        lista.length > 0 &&
        lista[0] &&
        typeof lista[0] === "object"
      ) {
        const fechaFila =
          lista[0].fecha_disfrute ??
          lista[0].fecha_ausencia ??
          lista[0].fechaAusencia ??
          lista[0].fecha ??
          "";
        if (String(fechaFila).trim()) return String(fechaFila).trim();
      }
    }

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
    if (!Number.isInteger(empId) || empId <= 0) {
      return undefined;
    }

    const periodos = await this.periodoRepo.obtenerPorEmpleadoId(empId);
    if (!Array.isArray(periodos) || periodos.length === 0) {
      return undefined;
    }

    const idActualNum = this.extraerEnteroPositivo(periodoIdActual ?? 0);
    if (idActualNum > 0) {
      const coincide = periodos.find((p) => Number(p.id) === idActualNum);
      if (coincide) {
        return Number(coincide.id);
      }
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
    if (existente) {
      return existente;
    }

    if (!Number.isInteger(empleadoId) || empleadoId <= 0) {
      return undefined;
    }

    const empleado = await this.empleadoRepo.obtenerPorId(empleadoId);
    if (!empleado) {
      return undefined;
    }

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

    if (!candidato) {
      return null;
    }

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
          { paso: 1, clave: "ENVIADA", titulo: "Solicitud enviada", estado: "COMPLETADO" },
          { paso: 2, clave: "JEFE_INMEDIATO", titulo: "Vo. Bo. Jefe Inmediato", estado: "RECHAZADO" },
          { paso: 3, clave: "EVIDENCIA_COLABORADOR", titulo: "Evidencia del colaborador", estado: "PENDIENTE" },
          { paso: 4, clave: "GESTION_HUMANA", titulo: "Aprobación Gestión Humana", estado: "PENDIENTE" },
        ],
      };
    }

    if (etapaActual === "APROBADA") {
      return {
        etapa_actual: "APROBADA",
        estado_visible_colaborador: "Aprobada por Jefatura y Gestión Humana",
        pasos: [
          { paso: 1, clave: "ENVIADA", titulo: "Solicitud enviada", estado: "COMPLETADO" },
          { paso: 2, clave: "JEFE_INMEDIATO", titulo: "Vo. Bo. Jefe Inmediato", estado: "COMPLETADO" },
          { paso: 3, clave: "EVIDENCIA_COLABORADOR", titulo: "Evidencia del colaborador", estado: "COMPLETADO" },
          { paso: 4, clave: "GESTION_HUMANA", titulo: "Aprobación Gestión Humana", estado: "COMPLETADO" },
        ],
      };
    }

    if (etapaActual === "PENDIENTE_GH") {
      return {
        etapa_actual: "PENDIENTE_GH",
        estado_visible_colaborador: "En proceso · Pendiente de Gestión Humana",
        pasos: [
          { paso: 1, clave: "ENVIADA", titulo: "Solicitud enviada", estado: "COMPLETADO" },
          { paso: 2, clave: "JEFE_INMEDIATO", titulo: "Vo. Bo. Jefe Inmediato", estado: "COMPLETADO" },
          { paso: 3, clave: "EVIDENCIA_COLABORADOR", titulo: "Evidencia del colaborador", estado: "COMPLETADO" },
          { paso: 4, clave: "GESTION_HUMANA", titulo: "Aprobación Gestión Humana", estado: "EN_PROCESO" },
        ],
      };
    }

    if (etapaActual === "PENDIENTE_EVIDENCIA") {
      return {
        etapa_actual: "PENDIENTE_EVIDENCIA",
        estado_visible_colaborador: "En proceso · Pendiente de evidencia del colaborador",
        pasos: [
          { paso: 1, clave: "ENVIADA", titulo: "Solicitud enviada", estado: "COMPLETADO" },
          { paso: 2, clave: "JEFE_INMEDIATO", titulo: "Vo. Bo. Jefe Inmediato", estado: "COMPLETADO" },
          { paso: 3, clave: "EVIDENCIA_COLABORADOR", titulo: "Evidencia del colaborador", estado: "EN_PROCESO" },
          { paso: 4, clave: "GESTION_HUMANA", titulo: "Aprobación Gestión Humana", estado: "PENDIENTE" },
        ],
      };
    }

    return {
      etapa_actual: "PENDIENTE_JEFE",
      estado_visible_colaborador: "En proceso · Enviada a Jefe Inmediato",
      pasos: [
        { paso: 1, clave: "ENVIADA", titulo: "Solicitud enviada", estado: "COMPLETADO" },
        { paso: 2, clave: "JEFE_INMEDIATO", titulo: "Vo. Bo. Jefe Inmediato", estado: "EN_PROCESO" },
        { paso: 3, clave: "EVIDENCIA_COLABORADOR", titulo: "Evidencia del colaborador", estado: "PENDIENTE" },
        { paso: 4, clave: "GESTION_HUMANA", titulo: "Aprobación Gestión Humana", estado: "PENDIENTE" },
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
      ...reg,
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
        Date.UTC(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]))
      );
    }

    const latamMatch = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (latamMatch) {
      return new Date(
        Date.UTC(Number(latamMatch[3]), Number(latamMatch[2]) - 1, Number(latamMatch[1]))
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

  private formatearFechaLatamUtc(fecha: Date): string {
    const dia = fecha.getUTCDate();
    const mes = fecha.getUTCMonth() + 1;
    const anio = fecha.getUTCFullYear();
    return `${dia}/${mes}/${anio}`;
  }

  private calcularFechaCorteUtc(mesParam?: string): Date {
    const ahora = new Date();
    const hoyUtc = new Date(
      Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate())
    );

    if (!mesParam || !mesParam.trim()) {
      return hoyUtc;
    }

    const limpio = mesParam.trim();
    const ymMatch = limpio.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
    if (ymMatch) {
      const anio = Number(ymMatch[1]);
      const mesIndex = Number(ymMatch[2]) - 1;
      if (ymMatch[3]) {
        return new Date(Date.UTC(anio, mesIndex, Number(ymMatch[3])));
      }
      const ultimoDia = new Date(Date.UTC(anio, mesIndex + 1, 0));
      return ultimoDia > hoyUtc ? hoyUtc : ultimoDia;
    }

    return hoyUtc;
  }

  private redondear2(num: number): number {
    return Math.round((num + Number.EPSILON) * 100) / 100;
  }

  private esSolicitudAprobada(reg: Record<string, any>): boolean {
    const estadoNorm = this.normalizarTextoComparacion(reg?.estado ?? "");
    if (estadoNorm === "aprobada" || estadoNorm === "aprobado") {
      return true;
    }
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
    if (empId > 0 && regEmpId === empId) {
      return true;
    }

    const regCodigoNorm = this.normalizarTextoComparacion(
      reg?.codigo_empleado ?? reg?.codigoEmpleado ?? ""
    );
    if (codigoNorm && regCodigoNorm && regCodigoNorm === codigoNorm) {
      return true;
    }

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
        if (fechaCorteInicio && fechaReg && fechaReg < fechaCorteInicio) {
          continue;
        }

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

  async listarRegistros() {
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

  async obtenerRegistro(id: number) {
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
    const fechaDisfrute = this.normalizarFechaDisfrute(raw);
    const diasTomados = this.normalizarDiasTomados(raw);
    const tipoPermiso = this.resolverTipoPermiso(raw);
    const motivoSolicitud = this.resolverMotivoSolicitud(raw);
    const periodoId = await this.asegurarPeriodoId(
      empleadoId,
      raw.periodo_id ?? raw.periodoId,
      fechaDisfrute
    );

    const faltantes: string[] = [];
    if (!Number.isInteger(empleadoId) || empleadoId <= 0) {
      faltantes.push("empleado_id");
    }
    if (!periodoId) {
      faltantes.push("periodo_id");
    }
    if (!fechaDisfrute.trim()) {
      faltantes.push("fecha_disfrute");
    }
    if (!Number.isFinite(diasTomados) || diasTomados <= 0) {
      faltantes.push("dias_tomados (debe ser mayor que 0)");
    }

    if (faltantes.length > 0) {
      throw new Error(
        `Faltan campos obligatorios o son inválidos: ${faltantes.join(", ")}`
      );
    }

    const periodo = await this.periodoRepo.obtenerPorId(periodoId!);
    if (!periodo) {
      throw new Error("Periodo de vacaciones no encontrado");
    }

    if (Number(periodo.empleado_id) !== empleadoId) {
      throw new Error(
        "El periodo seleccionado no pertenece al empleado indicado"
      );
    }

    const disponiblesActuales = Number(periodo.dias_disponibles);

    if (disponiblesActuales < diasTomados) {
      throw new Error(
        `Días insuficientes en el periodo (disponibles: ${disponiblesActuales}, solicitados: ${diasTomados})`
      );
    }

    const empleado = await this.empleadoRepo.obtenerPorId(empleadoId);

    const payloadNormalizado: CrearRegistroVacacionesInput = {
      ...(input as any),
      empleado_id: empleadoId,
      periodo_id: periodoId,
      fecha_disfrute: fechaDisfrute.trim(),
      dias_tomados: diasTomados,
      estado: "Pendiente",
      estado_constancia: "Pendiente",
    };

    const nuevoId = await this.registroRepo.crear(payloadNormalizado);

    await this.periodoRepo.ajustarDiasDisponibles(periodoId!, -diasTomados);

    const nombreEmpleado = this.resolverNombreEmpleado(
      empleado,
      empleadoId,
      raw.nombre_colaborador ?? raw.nombre_solicitante ?? raw.nombre_completo
    );

    const jefeInmediato = this.resolverDestinatarioJefe(
      raw,
      empleado,
      nombreEmpleado,
      empleadoId
    );

    const resumenMotivo = motivoSolicitud ? ` Motivo: ${motivoSolicitud}.` : "";

    try {
      await this.notificacionRepo.crear({
        solicitudId: nuevoId,
        tipoSolicitud: "VACACIONES",
        destinatarioTipo: "JEFE_INMEDIATO",
        destinatarioReferencia: jefeInmediato,
        titulo: `Nueva solicitud (${tipoPermiso}) por aprobar`,
        mensaje: `${nombreEmpleado} solicitó ${diasTomados} día(s) de ${tipoPermiso} para el ${fechaDisfrute.trim()}.${resumenMotivo}`,
      });
    } catch (notifErr) {
      console.error("[Servicio Notificacion crearRegistro]:", notifErr);
    }

    try {
      const etapaAny = this.etapaService as any;
      await etapaAny.notificarSolicitudCreada({
        solicitudId: nuevoId,
        codigoSolicitante: String(
          empleado?.codigo_empleado ?? raw.codigo_empleado ?? empleadoId
        ),
        nombreSolicitante: nombreEmpleado,
        correoSolicitante: (empleado as any)?.correo ?? null,
        sucursal: (empleado as any)?.lugar ?? raw.sucursal ?? null,
        cargo: (empleado as any)?.puesto ?? raw.cargo ?? null,
        tipoAusencia: tipoPermiso,
        tipoPermiso,
        motivo: motivoSolicitud,
        fechaDisfrute: fechaDisfrute.trim(),
        diasTomados,
        jefeNombre: jefeInmediato,
        observaciones: motivoSolicitud,
        requiereEvidencia: Boolean(raw.requiere_constancia),
        fechaLimiteEvidencia: raw.fecha_limite_evidencia
          ? String(raw.fecha_limite_evidencia)
          : null,
      });
    } catch (etapaErr) {
      console.error("[Servicio Etapa crearRegistro]:", etapaErr);
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(nuevoId);

    const creado = await this.registroRepo.obtenerPorId(nuevoId);
    return {
      ...(creado ?? {}),
      id: nuevoId,
      estado: "Pendiente",
      estado_jefe: "Pendiente",
      estado_evidencia: "Pendiente",
      evidencia_enviada: false,
      estado_gh: "Pendiente",
      linea_proceso: this.construirLineaProceso("PENDIENTE_JEFE"),
    };
  }

  async actualizarRegistro(
    id: number,
    input: ActualizarRegistroVacacionesInput
  ) {
    const registro = await this.registroRepo.obtenerPorId(id);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const raw = (input ?? {}) as Record<string, any>;
    const diasNuevos = this.normalizarDiasTomados(raw);
    const fechaNueva = this.normalizarFechaDisfrute(raw);
    const periodoId =
      (await this.resolverPeriodoId(
        Number(raw.empleado_id ?? registro.empleado_id),
        raw.periodo_id ?? raw.periodoId ?? registro.periodo_id
      )) ?? Number(registro.periodo_id);

    const payloadActualizado: ActualizarRegistroVacacionesInput = {
      ...(input as any),
      ...(periodoId > 0 ? { periodo_id: periodoId } : {}),
      ...(fechaNueva ? { fecha_disfrute: fechaNueva } : {}),
      ...(diasNuevos > 0 ? { dias_tomados: diasNuevos } : {}),
    };

    await this.registroRepo.actualizar(id, payloadActualizado);
    await this.sincronizarEstadoTrasActualizacionSolicitud(id);
    return this.obtenerRegistro(id);
  }

  async eliminarRegistro(id: number) {
    const registro = await this.registroRepo.obtenerPorId(id);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const eliminado = await this.registroRepo.eliminar(id);
    await this.sincronizarEstadoTrasActualizacionSolicitud();
    return {
      eliminado,
      id,
    };
  }

  async aprobarPorJefe(id: number, payload: AprobarSolicitudPayload = {}) {
    const registro = await this.registroRepo.obtenerPorId(id);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const etapaActual = await this.determinarEtapaDesdeFirmas(id, registro);
    if (etapaActual === "RECHAZADA") {
      throw new Error("No se puede aprobar una solicitud rechazada");
    }
    if (etapaActual === "PENDIENTE_EVIDENCIA") {
      throw new Error(
        "La solicitud ya fue aprobada por el Jefe Inmediato y está en espera de la evidencia del colaborador"
      );
    }
    if (etapaActual === "PENDIENTE_GH") {
      throw new Error(
        "La solicitud ya fue aprobada por el Jefe Inmediato y está pendiente de Gestión Humana"
      );
    }
    if (etapaActual === "APROBADA") {
      throw new Error("La solicitud ya fue aprobada por Gestión Humana");
    }

    try {
      await this.notificacionRepo.marcarLeidasPorSolicitudYTipo(
        id,
        "JEFE_INMEDIATO"
      );
    } catch (notifErr) {
      console.error("[Servicio Notificacion marcarLeidas jefe]:", notifErr);
    }

    const firmanteRef = payload.aprobado_por?.trim() || "JEFE_INMEDIATO";

    const hashDocumento = generarHashFirma({
      solicitudId: id,
      tipoSolicitud: "VACACIONES",
      rolFirmante: "JEFE_INMEDIATO",
      firmanteReferencia: firmanteRef,
      fechaHoraIso: new Date().toISOString(),
      resumenDatos: `empleado=${registro.empleado_id};periodo=${registro.periodo_id};dias=${registro.dias_tomados};obs=${payload.observaciones ?? ""}`,
    });

    await this.firmaRepo.crear({
      solicitudId: id,
      tipoSolicitud: "VACACIONES",
      rolFirmante: "JEFE_INMEDIATO",
      firmanteReferencia: firmanteRef,
      firmaTexto: payload.firma_texto ?? null,
      firmaBase64: payload.firma_base64 ?? null,
      hashDocumento,
    });

    try {
      await this.notificacionRepo.crear({
        solicitudId: id,
        tipoSolicitud: "VACACIONES",
        destinatarioTipo: "EMPLEADO",
        destinatarioReferencia: String(registro.empleado_id),
        titulo: "Solicitud aprobada por jefe inmediato · Pendiente de evidencia",
        mensaje: `Tu solicitud #${id} fue aprobada por tu jefe inmediato. Envía tu evidencia (si aplica) para pasar a Gestión Humana.`,
      });
    } catch (notifErr) {
      console.error("[Servicio Notificacion aprobarPorJefe]:", notifErr);
    }

    try {
      const empleado = await this.empleadoRepo.obtenerPorId(
        Number(registro.empleado_id)
      );
      const nombreEmpleado = this.resolverNombreEmpleado(
        empleado,
        Number(registro.empleado_id),
        registro.nombre_completo
      );
      const regAny = registro as Record<string, any>;
      const tipoPermiso = this.resolverTipoPermiso(regAny);
      const motivoSolicitud =
        this.resolverMotivoSolicitud(regAny) ??
        (payload.observaciones ? String(payload.observaciones).trim() : null);

      const etapaAny = this.etapaService as any;
      await etapaAny.notificarResolucionJefe(
        {
          solicitudId: id,
          codigoSolicitante: String(
            empleado?.codigo_empleado ?? registro.empleado_id
          ),
          nombreSolicitante: nombreEmpleado,
          correoSolicitante: (empleado as any)?.correo ?? null,
          sucursal: (empleado as any)?.lugar ?? regAny.sucursal ?? null,
          cargo: (empleado as any)?.puesto ?? regAny.cargo ?? null,
          tipoAusencia: tipoPermiso,
          tipoPermiso,
          motivo: motivoSolicitud,
          fechaDisfrute: String(registro.fecha_disfrute ?? ""),
          diasTomados: registro.dias_tomados,
          jefeNombre:
            regAny.jefe_inmediato ??
            (empleado as any)?.jefe_inmediato ??
            firmanteRef,
          observaciones:
            payload.observaciones ?? registro.observaciones ?? null,
          requiereEvidencia: Boolean(
            regAny.requiere_constancia ?? !/vacacion/i.test(tipoPermiso)
          ),
          fechaLimiteEvidencia: regAny.fecha_limite_evidencia
            ? String(regAny.fecha_limite_evidencia)
            : null,
        },
        true,
        payload.observaciones
      );
    } catch (etapaErr) {
      console.error("[Servicio Etapa aprobarPorJefe]:", etapaErr);
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(id);

    return {
      aprobado_por: "JEFE_INMEDIATO",
      hash_documento: hashDocumento,
      registro: {
        ...registro,
        estado: "En revisión",
        estado_jefe: "Aprobado",
        estado_evidencia: "Pendiente",
        evidencia_enviada: false,
        estado_gh: "Pendiente",
        linea_proceso: this.construirLineaProceso("PENDIENTE_EVIDENCIA"),
      },
    };
  }

  async registrarEvidencia(id: number, payload: EvidenciaSolicitudPayload = {}) {
    const registro = await this.registroRepo.obtenerPorId(id);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const etapaActual = await this.determinarEtapaDesdeFirmas(id, registro);
    if (etapaActual === "RECHAZADA") {
      throw new Error("No se puede enviar evidencia en una solicitud rechazada");
    }
    if (etapaActual === "PENDIENTE_JEFE") {
      throw new Error(
        "Primero debe aprobar el Jefe Inmediato antes de enviar la evidencia"
      );
    }
    if (etapaActual === "APROBADA") {
      throw new Error("La solicitud ya fue aprobada por Gestión Humana");
    }

    const obsActuales = String(registro.observaciones ?? "").trim();
    const detalleEvidencia = [
      payload.evidencia_nombre
        ? `Evidencia: ${String(payload.evidencia_nombre).trim()}`
        : payload.sin_evidencia
          ? "Evidencia: Sin evidencia adjunta"
          : payload.evidencia_url
            ? `Evidencia: ${String(payload.evidencia_url).trim()}`
            : "Evidencia: Confirmada por colaborador",
      payload.observaciones ? String(payload.observaciones).trim() : "",
    ]
      .filter(Boolean)
      .join(" | ");

    const nuevasObservaciones = [obsActuales, detalleEvidencia]
      .filter(Boolean)
      .join(" — ");

    await this.registroRepo.actualizar(id, {
      estado_constancia: "Cargada",
      ...(nuevasObservaciones ? { observaciones: nuevasObservaciones } : {}),
    });

    const repoAny = this.registroRepo as any;
    if (typeof repoAny.guardarEvidenciaAdjunta === "function") {
      await repoAny.guardarEvidenciaAdjunta(id, {
        evidencia_nombre: payload.evidencia_nombre ?? null,
        evidencia_url: payload.evidencia_url ?? null,
        evidencia_base64: payload.evidencia_base64 ?? null,
      });
    }

    const remitenteRef = payload.enviado_por?.trim() || "COLABORADOR";
    const hashEvidencia = generarHashFirma({
      solicitudId: id,
      tipoSolicitud: "VACACIONES",
      rolFirmante: "EMPLEADO",
      firmanteReferencia: remitenteRef,
      fechaHoraIso: new Date().toISOString(),
      resumenDatos: `empleado=${registro.empleado_id};evidencia=${payload.evidencia_nombre ?? payload.evidencia_url ?? "confirmada"}`,
    });

    await this.firmaRepo.crear({
      solicitudId: id,
      tipoSolicitud: "VACACIONES",
      rolFirmante: "EMPLEADO",
      firmanteReferencia: remitenteRef,
      firmaTexto: detalleEvidencia || null,
      firmaBase64: payload.evidencia_base64 ?? null,
      hashDocumento: hashEvidencia,
    });

    const empleado = await this.empleadoRepo.obtenerPorId(
      Number(registro.empleado_id)
    );
    const nombreEmpleado = this.resolverNombreEmpleado(
      empleado,
      Number(registro.empleado_id),
      registro.nombre_completo
    );

    try {
      await this.notificacionRepo.crear({
        solicitudId: id,
        tipoSolicitud: "VACACIONES",
        destinatarioTipo: "GESTION_HUMANA",
        destinatarioReferencia: null,
        titulo: "Evidencia enviada · Lista para Gestión Humana",
        mensaje: `${nombreEmpleado} completó el paso de evidencia en la solicitud #${id}; pendiente de aprobación final de Gestión Humana.`,
      });
    } catch (notifErr) {
      console.error("[Servicio Notificacion registrarEvidencia]:", notifErr);
    }

    try {
      const regAny = registro as Record<string, any>;
      const tipoPermiso = this.resolverTipoPermiso(regAny);
      const motivoSolicitud = this.resolverMotivoSolicitud(regAny);
      const etapaAny = this.etapaService as any;

      await etapaAny.notificarResolucionJefe(
        {
          solicitudId: id,
          codigoSolicitante: String(
            empleado?.codigo_empleado ?? registro.empleado_id
          ),
          nombreSolicitante: nombreEmpleado,
          correoSolicitante: (empleado as any)?.correo ?? null,
          sucursal: (empleado as any)?.lugar ?? regAny.sucursal ?? null,
          cargo: (empleado as any)?.puesto ?? regAny.cargo ?? null,
          tipoAusencia: tipoPermiso,
          tipoPermiso,
          motivo: motivoSolicitud,
          fechaDisfrute: String(registro.fecha_disfrute ?? ""),
          diasTomados: registro.dias_tomados,
          jefeNombre:
            regAny.jefe_inmediato ?? (empleado as any)?.jefe_inmediato ?? null,
          observaciones: `Evidencia enviada. Lista para revisión de Gestión Humana.`,
          requiereEvidencia: false,
        },
        true,
        detalleEvidencia
      );
    } catch (etapaErr) {
      console.error("[Servicio Etapa registrarEvidencia]:", etapaErr);
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(id);
    const registroActualizado = await this.registroRepo.obtenerPorId(id);

    return {
      evidencia_enviada: true,
      estado_constancia: "Cargada",
      hash_documento: hashEvidencia,
      registro: {
        ...(registroActualizado ?? registro),
        observaciones: nuevasObservaciones || registro.observaciones,
        estado: "En revisión",
        estado_jefe: "Aprobado",
        estado_evidencia: "Enviada",
        evidencia_enviada: true,
        estado_gh: "Pendiente",
        linea_proceso: this.construirLineaProceso("PENDIENTE_GH"),
      },
    };
  }

  async subirEvidenciasAusencia(input: SubirEvidenciasMulterServiceInput) {
    const idNum = Number(input.registroVacacionId);
    const registro = await this.registroRepo.obtenerPorId(idNum);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const etapaActual = await this.determinarEtapaDesdeFirmas(idNum, registro);
    if (etapaActual === "RECHAZADA") {
      throw new Error("No se puede enviar evidencia en una solicitud rechazada");
    }
    if (etapaActual === "PENDIENTE_JEFE") {
      throw new Error(
        "Primero debe aprobar el Jefe Inmediato antes de enviar la evidencia"
      );
    }
    if (etapaActual === "APROBADA") {
      throw new Error("La solicitud ya fue aprobada por Gestión Humana");
    }

    const observacionLimpia = input.observacion?.trim()
      ? input.observacion.trim()
      : null;

    const evidencias = await this.registroRepo.guardarEvidenciasAusencia({
      registroVacacionId: idNum,
      empleadoId: Number(registro.empleado_id),
      subidoPorUsuarioId: input.subidoPorUsuarioId ?? null,
      observacion: observacionLimpia,
      archivos: input.archivos,
    });

    const nombresArchivos = input.archivos.map((f) => f.originalname).join(", ");
    const detalleEvidencia = [
      `Evidencia: ${nombresArchivos}`,
      observacionLimpia ?? "",
    ]
      .filter(Boolean)
      .join(" | ");

    const obsActuales = String(registro.observaciones ?? "").trim();
    const nuevasObservaciones = [obsActuales, detalleEvidencia]
      .filter(Boolean)
      .join(" — ");

    await this.registroRepo.actualizar(idNum, {
      estado_constancia: "Cargada",
      ...(nuevasObservaciones ? { observaciones: nuevasObservaciones } : {}),
    });

    const remitenteRef = input.enviadoPor?.trim() || "COLABORADOR";
    const hashEvidencia = generarHashFirma({
      solicitudId: idNum,
      tipoSolicitud: "VACACIONES",
      rolFirmante: "EMPLEADO",
      firmanteReferencia: remitenteRef,
      fechaHoraIso: new Date().toISOString(),
      resumenDatos: `empleado=${registro.empleado_id};evidencias=${nombresArchivos}`,
    });

    await this.firmaRepo.crear({
      solicitudId: idNum,
      tipoSolicitud: "VACACIONES",
      rolFirmante: "EMPLEADO",
      firmanteReferencia: remitenteRef,
      firmaTexto: detalleEvidencia || null,
      firmaBase64: null,
      hashDocumento: hashEvidencia,
    });

    const empleado = await this.empleadoRepo.obtenerPorId(
      Number(registro.empleado_id)
    );
    const nombreEmpleado = this.resolverNombreEmpleado(
      empleado,
      Number(registro.empleado_id),
      registro.nombre_completo
    );

    try {
      await this.notificacionRepo.crear({
        solicitudId: idNum,
        tipoSolicitud: "VACACIONES",
        destinatarioTipo: "GESTION_HUMANA",
        destinatarioReferencia: null,
        titulo: "Evidencia enviada · Lista para Gestión Humana",
        mensaje: `${nombreEmpleado} subió ${input.archivos.length} constancia(s) en la solicitud #${idNum}; pendiente de aprobación final de Gestión Humana.`,
      });
    } catch (notifErr) {
      console.error("[Servicio Notificacion subirEvidenciasAusencia]:", notifErr);
    }

    try {
      const regAny = registro as Record<string, any>;
      const tipoPermiso = this.resolverTipoPermiso(regAny);
      const motivoSolicitud = this.resolverMotivoSolicitud(regAny);
      const etapaAny = this.etapaService as any;

      await etapaAny.notificarResolucionJefe(
        {
          solicitudId: idNum,
          codigoSolicitante: String(
            empleado?.codigo_empleado ?? registro.empleado_id
          ),
          nombreSolicitante: nombreEmpleado,
          correoSolicitante: (empleado as any)?.correo ?? null,
          sucursal: (empleado as any)?.lugar ?? regAny.sucursal ?? null,
          cargo: (empleado as any)?.puesto ?? regAny.cargo ?? null,
          tipoAusencia: tipoPermiso,
          tipoPermiso,
          motivo: motivoSolicitud,
          fechaDisfrute: String(registro.fecha_disfrute ?? ""),
          diasTomados: registro.dias_tomados,
          jefeNombre:
            regAny.jefe_inmediato ?? (empleado as any)?.jefe_inmediato ?? null,
          observaciones: `Evidencia enviada (${nombresArchivos}). Lista para revisión de Gestión Humana.`,
          requiereEvidencia: false,
        },
        true,
        `Evidencia adjunta por colaborador: ${nombresArchivos}`
      );
    } catch (etapaErr) {
      console.error("[Servicio Etapa subirEvidenciasAusencia]:", etapaErr);
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(idNum);
    const registroActualizado = await this.registroRepo.obtenerPorId(idNum);

    return {
      evidencia_enviada: true,
      estado_constancia: "Cargada",
      hash_documento: hashEvidencia,
      evidencias,
      registro: {
        ...(registroActualizado ?? registro),
        observaciones: nuevasObservaciones || registro.observaciones,
        estado: "En revisión",
        estado_jefe: "Aprobado",
        estado_evidencia: "Enviada",
        evidencia_enviada: true,
        estado_gh: "Pendiente",
        linea_proceso: this.construirLineaProceso("PENDIENTE_GH"),
      },
    };
  }

  async obtenerEvidenciasPorRegistroId(
    registroVacacionId: number
  ): Promise<EvidenciaAusencia[]> {
    const numId = Number(registroVacacionId);
    if (!Number.isInteger(numId) || numId <= 0) {
      throw new Error("ID de registro inválido");
    }

    const registro = await this.registroRepo.obtenerPorId(numId);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    return this.registroRepo.obtenerEvidenciasPorRegistroId(numId);
  }

  async aprobarPorGestionHumana(
    id: number,
    payload: AprobarSolicitudPayload = {}
  ) {
    const registro = await this.registroRepo.obtenerPorId(id);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const etapaActual = await this.determinarEtapaDesdeFirmas(id, registro);
    if (etapaActual === "RECHAZADA") {
      throw new Error("No se puede aprobar una solicitud rechazada");
    }
    if (etapaActual === "PENDIENTE_JEFE") {
      throw new Error(
        "Primero debe aprobar el Jefe Inmediato antes de la aprobación de Gestión Humana"
      );
    }
    if (etapaActual === "PENDIENTE_EVIDENCIA") {
      throw new Error(
        "Primero debe completarse la evidencia del colaborador antes de la aprobación de Gestión Humana"
      );
    }
    if (etapaActual === "APROBADA") {
      throw new Error("La solicitud ya fue aprobada por Gestión Humana");
    }

    try {
      await this.notificacionRepo.marcarLeidasPorSolicitudYTipo(
        id,
        "GESTION_HUMANA"
      );
    } catch (notifErr) {
      console.error("[Servicio Notificacion marcarLeidas GH]:", notifErr);
    }

    const firmanteRef = payload.aprobado_por?.trim() || "GESTION_HUMANA";

    const hashDocumento = generarHashFirma({
      solicitudId: id,
      tipoSolicitud: "VACACIONES",
      rolFirmante: "GESTION_HUMANA",
      firmanteReferencia: firmanteRef,
      fechaHoraIso: new Date().toISOString(),
      resumenDatos: `empleado=${registro.empleado_id};periodo=${registro.periodo_id};dias=${registro.dias_tomados};obs=${payload.observaciones ?? ""}`,
    });

    await this.firmaRepo.crear({
      solicitudId: id,
      tipoSolicitud: "VACACIONES",
      rolFirmante: "GESTION_HUMANA",
      firmanteReferencia: firmanteRef,
      firmaTexto: payload.firma_texto ?? null,
      firmaBase64: payload.firma_base64 ?? null,
      hashDocumento,
    });

    const obsActuales = String(registro.observaciones ?? "").trim();
    const nuevaObs = payload.observaciones?.trim()
      ? [obsActuales, `GH: ${payload.observaciones.trim()}`]
          .filter(Boolean)
          .join(" — ")
      : obsActuales;

    await this.registroRepo.actualizar(id, {
      estado: "Aprobada",
      ...(nuevaObs && nuevaObs !== obsActuales ? { observaciones: nuevaObs } : {}),
    });

    const empleado = await this.empleadoRepo.obtenerPorId(
      Number(registro.empleado_id)
    );
    const nombreEmpleado = this.resolverNombreEmpleado(
      empleado,
      Number(registro.empleado_id),
      registro.nombre_completo
    );

    try {
      await this.notificacionRepo.crear({
        solicitudId: id,
        tipoSolicitud: "VACACIONES",
        destinatarioTipo: "EMPLEADO",
        destinatarioReferencia: String(registro.empleado_id),
        titulo: "Solicitud de vacaciones aprobada definitivamente",
        mensaje: `Tu solicitud #${id} fue aprobada por Gestión Humana y quedó registrada.`,
      });
    } catch (notifErr) {
      console.error("[Servicio Notificacion aprobarPorGestionHumana]:", notifErr);
    }

    try {
      const regAny = registro as Record<string, any>;
      const tipoPermiso = this.resolverTipoPermiso(regAny);
      const motivoSolicitud =
        this.resolverMotivoSolicitud(regAny) ?? (nuevaObs || null);

      const etapaAny = this.etapaService as any;
      await etapaAny.notificarResolucionGestionHumana(
        {
          solicitudId: id,
          codigoSolicitante: String(
            empleado?.codigo_empleado ?? registro.empleado_id
          ),
          nombreSolicitante: nombreEmpleado,
          correoSolicitante: (empleado as any)?.correo ?? null,
          sucursal: (empleado as any)?.lugar ?? regAny.sucursal ?? null,
          cargo: (empleado as any)?.puesto ?? regAny.cargo ?? null,
          tipoAusencia: tipoPermiso,
          tipoPermiso,
          motivo: motivoSolicitud,
          fechaDisfrute: String(registro.fecha_disfrute ?? ""),
          diasTomados: registro.dias_tomados,
          jefeNombre:
            regAny.jefe_inmediato ?? (empleado as any)?.jefe_inmediato ?? null,
          observaciones: nuevaObs || registro.observaciones || null,
        },
        true,
        payload.observaciones
      );
    } catch (etapaErr) {
      console.error("[Servicio Etapa aprobarPorGestionHumana]:", etapaErr);
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(id);
    const registroActualizado = await this.registroRepo.obtenerPorId(id);

    return {
      aprobado_por: "GESTION_HUMANA",
      hash_documento: hashDocumento,
      registro: {
        ...(registroActualizado ?? registro),
        observaciones: nuevaObs || registro.observaciones,
        estado: "Aprobada",
        estado_jefe: "Aprobado",
        estado_evidencia: "Enviada",
        evidencia_enviada: true,
        estado_gh: "Aprobado",
        linea_proceso: this.construirLineaProceso("APROBADA"),
      },
    };
  }

  async rechazarSolicitud(
    id: number,
    payload: AprobarSolicitudPayload = {}
  ) {
    const registro = await this.registroRepo.obtenerPorId(id);
    if (!registro) {
      throw new Error("Registro de vacaciones no encontrado");
    }

    const motivo = String(
      payload.motivo_rechazo ?? payload.observaciones ?? ""
    ).trim();
    if (!motivo) {
      throw new Error("Debes indicar un motivo para rechazar la solicitud");
    }

    const rechazadoPor =
      String(payload.rechazado_por ?? payload.aprobado_por ?? "").trim() ||
      "RECHAZADA";

    const obsActuales = String(registro.observaciones ?? "").trim();
    const nuevasObservaciones = [
      obsActuales,
      `Rechazo (${rechazadoPor}): ${motivo}`,
    ]
      .filter(Boolean)
      .join(" — ");

    await this.registroRepo.actualizar(id, {
      estado: "Rechazada",
      observaciones: nuevasObservaciones,
    });

    const empleado = await this.empleadoRepo.obtenerPorId(
      Number(registro.empleado_id)
    );
    const nombreEmpleado = this.resolverNombreEmpleado(
      empleado,
      Number(registro.empleado_id),
      registro.nombre_completo
    );

    try {
      await this.notificacionRepo.crear({
        solicitudId: id,
        tipoSolicitud: "VACACIONES",
        destinatarioTipo: "EMPLEADO",
        destinatarioReferencia: String(registro.empleado_id),
        titulo: "Solicitud de vacaciones rechazada",
        mensaje: `Tu solicitud #${id} fue rechazada. Motivo: ${motivo}`,
      });
    } catch (notifErr) {
      console.error("[Servicio Notificacion rechazarSolicitud]:", notifErr);
    }

    try {
      const regAny = registro as Record<string, any>;
      const tipoPermiso = this.resolverTipoPermiso(regAny);
      const esRechazoGH = /gh|gestion|humana|rrhh/i.test(rechazadoPor);
      const etapaAny = this.etapaService as any;
      const datosRechazo = {
        solicitudId: id,
        codigoSolicitante: String(
          empleado?.codigo_empleado ?? registro.empleado_id
        ),
        nombreSolicitante: nombreEmpleado,
        correoSolicitante: (empleado as any)?.correo ?? null,
        sucursal: (empleado as any)?.lugar ?? regAny.sucursal ?? null,
        cargo: (empleado as any)?.puesto ?? regAny.cargo ?? null,
        tipoAusencia: tipoPermiso,
        tipoPermiso,
        motivo,
        fechaDisfrute: String(registro.fecha_disfrute ?? ""),
        diasTomados: registro.dias_tomados,
        jefeNombre:
          regAny.jefe_inmediato ?? (empleado as any)?.jefe_inmediato ?? null,
        observaciones: nuevasObservaciones,
      };

      if (esRechazoGH) {
        await etapaAny.notificarResolucionGestionHumana(
          datosRechazo,
          false,
          motivo
        );
      } else {
        await etapaAny.notificarResolucionJefe(
          datosRechazo,
          false,
          motivo
        );
      }
    } catch (etapaErr) {
      console.error("[Servicio Etapa rechazarSolicitud]:", etapaErr);
    }

    await this.sincronizarEstadoTrasActualizacionSolicitud(id);

    return {
      rechazada: true,
      motivo_rechazo: motivo,
      registro: {
        ...registro,
        observaciones: nuevasObservaciones,
        estado: "Rechazada",
        estado_jefe: "Rechazado",
        estado_gh: "Rechazado",
        linea_proceso: this.construirLineaProceso("RECHAZADA"),
      },
    };
  }

  private calcularAlturaFilaTexto(
    textos: Array<unknown>,
    alturaMinima = 20,
    altoPorLinea = 14.5,
    caracteresPorLinea = 36
  ): number {
    let maxLineas = 1;
    for (const val of textos) {
      const str = String(val ?? "").trim();
      if (!str) continue;
      const segmentos = str.split(/\r?\n/);
      let lineasItem = 0;
      for (const seg of segmentos) {
        lineasItem += Math.max(
          1,
          Math.ceil(seg.length / Math.max(12, caracteresPorLinea))
        );
      }
      if (lineasItem > maxLineas) {
        maxLineas = lineasItem;
      }
    }
    return Math.max(alturaMinima, Math.round(maxLineas * altoPorLinea + 6));
  }

  private aplicarBordeFino(cell: any, argb = "FFD0D7DE"): void {
    cell.border = {
      top: { style: "thin", color: { argb } },
      left: { style: "thin", color: { argb } },
      bottom: { style: "thin", color: { argb } },
      right: { style: "thin", color: { argb } },
    };
  }

  private construirTextoObservacionSolicitud(item: Record<string, any>): string {
    const tipoPermiso = this.resolverTipoPermiso(item);
    const motivo = this.resolverMotivoSolicitud(item);
    const partes: string[] = [];

    if (tipoPermiso) {
      partes.push(`Tipo: ${tipoPermiso}`);
    }
    if (motivo) {
      partes.push(`Motivo: ${motivo}`);
    }
    return partes.join(" | ");
  }

  private sanitizarNombreHojaExcel(
    nombre: string,
    id: number,
    usados: Set<string>
  ): string {
    const limpio = String(nombre || `Colaborador ${id}`)
      .replace(/[\\/?*[\]:]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const sufijo = id > 0 ? ` (${id})` : "";
    const maxBase = Math.max(1, 31 - sufijo.length);
    let candidato = `${limpio.slice(0, maxBase).trim()}${sufijo}`;

    let contador = 2;
    while (usados.has(candidato.toLowerCase())) {
      const tag = `_${contador}`;
      const base = limpio.slice(0, Math.max(1, 31 - tag.length)).trim();
      candidato = `${base}${tag}`;
      contador += 1;
    }

    usados.add(candidato.toLowerCase());
    return candidato;
  }

  private async agregarHojasPorColaborador(
    workbook: any,
    empleados: any[],
    registros: any[],
    fechaCorte: Date,
    diasTomadosPorEmpleado?: Map<number, number>
  ): Promise<void> {
    const nombresHojasUsados = new Set<string>();
    for (const ws of workbook.worksheets ?? []) {
      if (ws?.name) nombresHojasUsados.add(String(ws.name).toLowerCase());
    }

    const fechaCorteInicio = this.parsearFechaUtc("2026-12-11");

    for (let i = 0; i < empleados.length; i++) {
      const emp = empleados[i];
      const empId = Number(emp?.id ?? 0);
      const nombre = String(
        emp?.nombre_completo ?? emp?.nombre ?? `Empleado #${empId}`
      ).trim();
      const nombreNorm = this.normalizarTextoComparacion(nombre);
      const codigoNorm = this.normalizarTextoComparacion(
        emp?.codigo_empleado ?? ""
      );
      const puesto = String(emp?.puesto ?? emp?.cargo ?? "").trim();

      const fechaIngreso =
        this.parsearFechaUtc(
          emp?.fecha_ingreso ?? emp?.fechaIngreso ?? emp?.fecha_alta
        ) ?? fechaCorte;

      const fechaEgresoRaw = emp?.fecha_egreso ?? emp?.fecha_baja ?? null;
      const fechaEgreso = fechaEgresoRaw
        ? this.parsearFechaUtc(fechaEgresoRaw)
        : null;

      const nombreHoja = this.sanitizarNombreHojaExcel(
        nombre,
        empId || i + 1,
        nombresHojasUsados
      );
      const ws = workbook.addWorksheet(nombreHoja);
      ws.views = [{ showGridLines: true }];

      ws.mergeCells("A1:G1");
      const cellTitulo = ws.getCell("A1");
      cellTitulo.value = "Registro de vacaciones";
      cellTitulo.font = {
        name: "Calibri",
        size: 14,
        bold: true,
        color: { argb: "FFFFFFFF" },
      };
      cellTitulo.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1F4E78" },
      };
      cellTitulo.alignment = { horizontal: "center", vertical: "middle" };
      for (let col = 1; col <= 7; col++) {
        this.aplicarBordeFino(ws.getRow(1).getCell(col), "FF1F4E78");
      }
      ws.getRow(1).height = 26;

      ws.mergeCells("A2:E2");
      const cellDatosGen = ws.getCell("A2");
      cellDatosGen.value = "Datos Generales";
      cellDatosGen.font = {
        name: "Calibri",
        size: 10,
        bold: true,
        color: { argb: "FF1F4E78" },
      };
      cellDatosGen.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFD9E1F2" },
      };
      cellDatosGen.alignment = { horizontal: "left", vertical: "middle" };

      const totalSolicitudesAprobadasEmp = this.redondear2(
        diasTomadosPorEmpleado?.get(empId) ?? 0
      );

      const cellVacHoyLabel = ws.getCell("F2");
      cellVacHoyLabel.value = "Vacaciones a Hoy";
      cellVacHoyLabel.font = { name: "Calibri", size: 10, bold: true };
      cellVacHoyLabel.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF2F4F8" },
      };
      cellVacHoyLabel.alignment = { horizontal: "center", vertical: "middle" };

      const cellVacHoyVal = ws.getCell("G2");
      cellVacHoyVal.value = totalSolicitudesAprobadasEmp;
      cellVacHoyVal.numFmt = "0.00";
      cellVacHoyVal.font = { name: "Calibri", size: 10, bold: true };
      cellVacHoyVal.alignment = { horizontal: "right", vertical: "middle" };

      for (let col = 1; col <= 7; col++) {
        this.aplicarBordeFino(ws.getRow(2).getCell(col));
      }
      ws.getRow(2).height = 21;

      ws.getCell("A3").value = "Nombre";
      ws.getCell("A3").font = { name: "Calibri", size: 10, bold: true };
      ws.mergeCells("B3:D3");
      ws.getCell("B3").value = nombre;
      ws.getCell("B3").font = { name: "Calibri", size: 10 };
      ws.getCell("E3").value = "Ingreso";
      ws.getCell("E3").font = { name: "Calibri", size: 10, bold: true };
      ws.getCell("F3").value = this.formatearFechaLatamUtc(fechaIngreso);
      ws.getCell("F3").alignment = { horizontal: "center", vertical: "middle" };
      ws.getCell("G3").value = "";

      for (let col = 1; col <= 7; col++) {
        this.aplicarBordeFino(ws.getRow(3).getCell(col));
      }
      ws.getRow(3).height = 20;

      ws.getCell("A4").value = "Puesto";
      ws.getCell("A4").font = { name: "Calibri", size: 10, bold: true };
      ws.mergeCells("B4:D4");
      ws.getCell("B4").value = puesto;
      ws.getCell("B4").font = { name: "Calibri", size: 10 };
      ws.getCell("E4").value = "Egreso";
      ws.getCell("E4").font = { name: "Calibri", size: 10, bold: true };
      ws.getCell("F4").value = fechaEgreso
        ? this.formatearFechaLatamUtc(fechaEgreso)
        : "";
      ws.getCell("F4").alignment = { horizontal: "center", vertical: "middle" };
      ws.getCell("G4").value = "";

      for (let col = 1; col <= 7; col++) {
        this.aplicarBordeFino(ws.getRow(4).getCell(col));
      }
      ws.getRow(4).height = 20;

      const registrosEmp = (Array.isArray(registros) ? registros : [])
        .filter((reg: any) => {
          if (!this.esSolicitudAprobada(reg)) return false;

          const fechaReg = this.parsearFechaUtc(
            reg?.fecha_disfrute ?? reg?.fecha_solicitud ?? reg?.creado_en
          );
          if (fechaCorteInicio && fechaReg && fechaReg < fechaCorteInicio) {
            return false;
          }

          return this.perteneceAEmpleado(reg, empId, nombreNorm, codigoNorm);
        })
        .sort((a: any, b: any) => {
          const fa =
            this.parsearFechaUtc(
              a?.fecha_disfrute ?? a?.fecha_solicitud ?? a?.creado_en
            )?.getTime() ?? 0;
          const fb =
            this.parsearFechaUtc(
              b?.fecha_disfrute ?? b?.fecha_solicitud ?? b?.creado_en
            )?.getTime() ?? 0;
          return fa - fb;
        });

      let periodosLista: Array<{
        inicio: Date;
        fin: Date;
        diasPeriodo: number;
        estadoFiniquito: string;
      }> = [];

      
      if (
        empId > 0 &&
        typeof this.periodoRepo?.obtenerPorEmpleadoId === "function"
      ) {
        try {
          const periodosDb = await this.periodoRepo.obtenerPorEmpleadoId(empId);
          if (Array.isArray(periodosDb) && periodosDb.length > 0) {
            periodosLista = periodosDb.map((p: any) => {
              const pInicio =
                this.parsearFechaUtc(p?.fecha_inicio_periodo) ?? fechaIngreso;
              const pFin =
                this.parsearFechaUtc(p?.fecha_fin_periodo) ?? fechaCorte;
              const msDia = 1000 * 60 * 60 * 24;
              const diasRango = Math.max(
                0,
                Math.floor((pFin.getTime() - pInicio.getTime()) / msDia)
              );
              const asignados = Number(
                p?.dias_asignados ??
                  p?.dias_totales ??
                  p?.dias_disponibles ??
                  this.redondear2((diasRango / 365) * 15)
              );
              return {
                inicio: pInicio,
                fin: pFin,
                diasPeriodo: this.redondear2(asignados),
                estadoFiniquito: String(p?.estado ?? "Activo"),
              };
            });
          }
        } catch {
          // Si falla la consulta de periodos, genera el rango por año
        }
      }

      if (periodosLista.length === 0) {
        const inicioAnio = fechaIngreso.getUTCFullYear();
        const finAnio = fechaCorte.getUTCFullYear();
        for (let y = inicioAnio; y <= finAnio; y++) {
          const pInicio = new Date(
            Date.UTC(y, fechaIngreso.getUTCMonth(), fechaIngreso.getUTCDate())
          );
          const pFin = new Date(
            Date.UTC(y + 1, fechaIngreso.getUTCMonth(), fechaIngreso.getUTCDate())
          );
          const msDia = 1000 * 60 * 60 * 24;
          const diasLabPeriodo = Math.max(
            0,
            Math.floor(
              (Math.min(pFin.getTime(), fechaCorte.getTime()) -
                pInicio.getTime()) /
                msDia
            )
          );
          periodosLista.push({
            inicio: pInicio,
            fin: pFin,
            diasPeriodo: this.redondear2((diasLabPeriodo / 365) * 15),
            estadoFiniquito: y < finAnio ? "Archivado" : "Activo",
          });
        }
      }

      const asignadosIds = new Set<number>();
      let filaActual = 6;

      for (let pIdx = 0; pIdx < periodosLista.length; pIdx++) {
        const periodo = periodosLista[pIdx];
        const esUltimoPeriodo = pIdx === periodosLista.length - 1;
        const inicioTexto = this.formatearFechaLatamUtc(periodo.inicio);
        const finTexto = this.formatearFechaLatamUtc(periodo.fin);

        const ausenciasPeriodo = registrosEmp.filter(
          (reg: any, idxReg: number) => {
            const idReg = Number(reg?.id ?? -(idxReg + 1));
            if (asignadosIds.has(idReg)) return false;

            const fReg = this.parsearFechaUtc(
              reg?.fecha_disfrute ?? reg?.fecha_solicitud ?? reg?.creado_en
            );
            if (!fReg) return esUltimoPeriodo;

            const dentroRango = fReg >= periodo.inicio && fReg <= periodo.fin;
            if (dentroRango || esUltimoPeriodo) {
              asignadosIds.add(idReg);
              return true;
            }
            return false;
          }
        );

        let totalGozados = 0;
        for (const item of ausenciasPeriodo) {
          totalGozados += this.normalizarDiasTomados(item);
        }
        totalGozados = this.redondear2(totalGozados);
        const diasDisponiblesPeriodo = this.redondear2(
          periodo.diasPeriodo - totalGozados
        );

        const filaPeriodo = filaActual;
        const rInicio = ws.getRow(filaPeriodo);
        rInicio.getCell(1).value = "Periodo";
        rInicio.getCell(2).value = inicioTexto;
        rInicio.getCell(2).alignment = { horizontal: "center", vertical: "middle" };
        rInicio.getCell(3).value = "al";
        rInicio.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
        rInicio.getCell(4).value = finTexto;
        rInicio.getCell(4).alignment = { horizontal: "center", vertical: "middle" };
        rInicio.getCell(5).value = "Días disponibles";
        rInicio.getCell(5).alignment = { horizontal: "right", vertical: "middle" };
        rInicio.font = { name: "Calibri", size: 10, bold: true };
        for (let col = 1; col <= 6; col++) {
          rInicio.getCell(col).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFE9EEF5" },
          };
          this.aplicarBordeFino(rInicio.getCell(col));
        }
        rInicio.height = 21;
        filaActual += 1;

        const headersDetalle = [
          "No.",
          "Fecha",
          "Horas Solicitadas",
          "Tiempo de vacaciones",
          "Estado de la constancia",
          "observaciones",
        ];
        const rHead = ws.getRow(filaActual);
        headersDetalle.forEach((h, idx) => {
          const c = rHead.getCell(idx + 1);
          c.value = h;
          c.font = { name: "Calibri", size: 10, bold: true };
          c.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF2F2F2" },
          };
          c.alignment = {
            horizontal: "center",
            vertical: "middle",
            wrapText: true,
          };
          this.aplicarBordeFino(c);
        });
        rHead.height = 22;
        filaActual += 1;

        const filaInicioDetalle = filaActual;
        const filasMinimas = Math.max(ausenciasPeriodo.length, 3);

        for (let k = 0; k < filasMinimas; k++) {
          const item = ausenciasPeriodo[k];
          const rItem = ws.getRow(filaActual);
          if (item) {
            const dias = this.redondear2(this.normalizarDiasTomados(item));
            const horas =
              Number(item?.horas_solicitadas ?? item?.horas ?? dias * 8) || 0;
            const estadoConstancia = String(
              item?.estado_constancia ?? "Pendiente"
            ).trim();
            const obsTexto = this.construirTextoObservacionSolicitud(item);
            const fechaItem =
              this.parsearFechaUtc(
                item?.fecha_disfrute ?? item?.fecha_solicitud ?? item?.creado_en
              ) ?? fechaCorte;

            rItem.getCell(1).value = k + 1;
            rItem.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
            rItem.getCell(2).value = this.formatearFechaLatamUtc(fechaItem);
            rItem.getCell(2).alignment = { horizontal: "center", vertical: "middle" };
            rItem.getCell(3).value = horas > 0 ? `${horas} Hrs` : "";
            rItem.getCell(3).alignment = { horizontal: "center", vertical: "middle" };
            rItem.getCell(4).value = dias;
            rItem.getCell(4).numFmt = "0.00";
            rItem.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
            rItem.getCell(5).value = estadoConstancia;
            rItem.getCell(5).alignment = { horizontal: "center", vertical: "middle" };
            rItem.getCell(6).value = obsTexto;
            rItem.getCell(6).alignment = {
              horizontal: "left",
              vertical: "middle",
              wrapText: true,
            };

            rItem.height = this.calcularAlturaFilaTexto(
              [estadoConstancia, obsTexto],
              20,
              14.5,
              38
            );
          } else {
            rItem.getCell(1).value = k + 1;
            rItem.getCell(1).alignment = { horizontal: "center", vertical: "middle" };
            rItem.getCell(4).value = 0;
            rItem.getCell(4).numFmt = "0.00";
            rItem.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
            rItem.height = 20;
          }

          for (let col = 1; col <= 6; col++) {
            rItem.getCell(col).font = { name: "Calibri", size: 10 };
            this.aplicarBordeFino(rItem.getCell(col));
          }
          filaActual += 1;
        }

        const filaFinDetalle = filaActual - 1;
        const filaTotal = filaActual;

        const rTotal = ws.getRow(filaTotal);
        rTotal.getCell(1).value = "Total de días gozados";
        rTotal.getCell(1).alignment = { horizontal: "left", vertical: "middle" };
        rTotal.getCell(4).value = {
          formula: `SUM(D${filaInicioDetalle}:D${filaFinDetalle})`,
          result: totalGozados,
        };
        rTotal.getCell(4).numFmt = "0.00";
        rTotal.getCell(4).alignment = { horizontal: "right", vertical: "middle" };
        rTotal.getCell(5).value = "Finiquito de vacaciones";
        rTotal.getCell(5).alignment = { horizontal: "center", vertical: "middle" };
        rTotal.getCell(6).value = periodo.estadoFiniquito;
        rTotal.getCell(6).alignment = { horizontal: "center", vertical: "middle" };
        rTotal.font = { name: "Calibri", size: 10, bold: true };

        for (let col = 1; col <= 6; col++) {
          rTotal.getCell(col).fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF7F9FC" },
          };
          this.aplicarBordeFino(rTotal.getCell(col), "FF9AA5B1");
        }
        rTotal.height = 21;

        const cellDisp = ws.getCell(`F${filaPeriodo}`);
        cellDisp.value = {
          formula: `${periodo.diasPeriodo}-D${filaTotal}`,
          result: diasDisponiblesPeriodo,
        };
        cellDisp.numFmt = "0.00";
        cellDisp.alignment = { horizontal: "right", vertical: "middle" };
        cellDisp.font = { name: "Calibri", size: 10, bold: true };
        this.aplicarBordeFino(cellDisp);

        filaActual += 2;
      }

      const anchosHoja = [24, 16, 16, 18, 24, 44, 16];
      anchosHoja.forEach((w, idx) => {
        ws.getColumn(idx + 1).width = w;
      });
    }
  }

  async generarControlMensualExcel(
    mes?: string
  ): Promise<{ buffer: Buffer; nombreArchivo: string }> {
    const ExcelJSModule = await import("exceljs");
    const ExcelJS = (ExcelJSModule as any).default ?? ExcelJSModule;

    const fechaCorte = this.calcularFechaCorteUtc(mes);
    const anioReporte = fechaCorte.getUTCFullYear();
    const fechaCorteTexto = this.formatearFechaLatamUtc(fechaCorte);

    const empleadosRaw =
      typeof (this.empleadoRepo as any).obtenerTodos === "function"
        ? await (this.empleadoRepo as any).obtenerTodos()
        : [];
    const registrosRaw = await this.registroRepo.obtenerTodos();

    const empleadosActivos = (
      Array.isArray(empleadosRaw) ? empleadosRaw : []
    ).filter((emp: any) => {
      const estado = this.normalizarTextoComparacion(emp?.estado ?? "activo");
      return estado !== "inactivo" && estado !== "baja" && estado !== "cesado";
    });

    const fechaCorteInicio = this.parsearFechaUtc("2026-12-11");
    const diasTomadosPorId = this.construirMapaDiasPorSolicitud(
      empleadosActivos,
      Array.isArray(registrosRaw) ? registrosRaw : [],
      fechaCorteInicio
    );

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(`Vacaciones ${anioReporte}`);
    sheet.views = [{ showGridLines: true }];

    sheet.mergeCells("A1:J1");
    const tituloCell = sheet.getCell("A1");
    tituloCell.value = `Vacaciones año ${anioReporte}`;
    tituloCell.font = {
      name: "Calibri",
      size: 16,
      bold: true,
      color: { argb: "FFFFC000" },
    };
    tituloCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1F4E78" },
    };
    tituloCell.alignment = { horizontal: "center", vertical: "middle" };
    sheet.getRow(1).height = 28;

    const encabezados = [
      "No",
      "Empleado",
      "Fecha de ingreso",
      "Hoy",
      "Días Laborados",
      "Días de vacaciones",
      "Días tomados",
      "Días disponibles",
      "Lugar",
      "Numero de periodos cumplidos",
    ];

    const headerRow = sheet.getRow(2);
    headerRow.height = 24;
    encabezados.forEach((texto, idx) => {
      const cell = headerRow.getCell(idx + 1);
      cell.value = texto;
      cell.font = {
        name: "Calibri",
        size: 11,
        bold: true,
        color: { argb: "FF000000" },
      };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFD99B00" },
      };
      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: true,
      };
      this.aplicarBordeFino(cell, "FF808080");
    });

    empleadosActivos.forEach((emp: any, index: number) => {
      const filaNum = index + 3;
      const empId = Number(emp?.id ?? 0);
      const nombre = String(
        emp?.nombre_completo ?? emp?.nombre ?? `Empleado #${empId}`
      ).trim();

      const fechaIngreso =
        this.parsearFechaUtc(
          emp?.fecha_ingreso ?? emp?.fechaIngreso ?? emp?.fecha_alta
        ) ?? fechaCorte;

      const msPorDia = 1000 * 60 * 60 * 24;
      const diasLaborados = Math.max(
        0,
        Math.floor((fechaCorte.getTime() - fechaIngreso.getTime()) / msPorDia)
      );

      const diasVacacionesObtenidos = this.redondear2(
        (diasLaborados / 365) * 15
      );

      const diasTomados = this.redondear2(diasTomadosPorId.get(empId) ?? 0);

      const diasDisponibles = this.redondear2(
        diasVacacionesObtenidos - diasTomados
      );

      const lugar = String(
        emp?.lugar ?? emp?.sucursal ?? emp?.sede ?? "Oficinas Centrales"
      ).trim();

      const periodosCumplidos = Math.floor(diasLaborados / 365);

      const row = sheet.getRow(filaNum);
      row.height = 20;
      row.values = [
        index + 1,
        nombre,
        this.formatearFechaLatamUtc(fechaIngreso),
        fechaCorteTexto,
        diasLaborados,
        diasVacacionesObtenidos,
        diasTomados,
        {
          formula: `F${filaNum}-G${filaNum}`,
          result: diasDisponibles,
        },
        lugar,
        periodosCumplidos,
      ];

      row.eachCell((rawCell: unknown, colNumber: number) => {
        const cell = rawCell as {
          font?: Record<string, unknown>;
          border?: Record<string, unknown>;
          alignment?: Record<string, unknown>;
          numFmt?: string;
          fill?: Record<string, unknown>;
        };

        cell.font = { name: "Calibri", size: 10 };
        this.aplicarBordeFino(cell, "FFD0D0D0");

        if (
          colNumber === 1 ||
          colNumber === 3 ||
          colNumber === 4 ||
          colNumber === 5 ||
          colNumber === 10
        ) {
          cell.alignment = { horizontal: "center", vertical: "middle" };
        } else if (colNumber === 6 || colNumber === 7 || colNumber === 8) {
          cell.alignment = { horizontal: "right", vertical: "middle" };
          cell.numFmt = "0.00";
        } else {
          cell.alignment = { horizontal: "left", vertical: "middle" };
        }

        if (colNumber === 8) {
          let bgArgb = "FF92D050";
          if (diasDisponibles < 0) bgArgb = "FFFF0000";
          else if (diasDisponibles < 15) bgArgb = "FFFFFF00";
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: bgArgb },
          };
          cell.font = { name: "Calibri", size: 10, bold: true };
        }
      });
    });

    const anchos = [6, 38, 16, 14, 15, 19, 14, 17, 22, 26];
    anchos.forEach((ancho, i) => {
      sheet.getColumn(i + 1).width = ancho;
    });

    await this.agregarHojasPorColaborador(
      workbook,
      empleadosActivos,
      Array.isArray(registrosRaw) ? registrosRaw : [],
      fechaCorte,
      diasTomadosPorId
    );

    const rawBuffer = await workbook.xlsx.writeBuffer();
    const buffer = Buffer.isBuffer(rawBuffer)
      ? rawBuffer
      : Buffer.from(rawBuffer as ArrayBuffer);

    const sufijoMes = mes && mes.trim() ? `_${mes.trim()}` : `_${anioReporte}`;
    const nombreArchivo = `Control_Vacaciones${sufijoMes}.xlsx`;

    return { buffer, nombreArchivo };
  }
}