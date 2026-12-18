import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import * as XLSX from 'xlsx';
import { AuthService } from '../../core/services/auth.services';
import {
  ColaboradorVacacionesFila,
  mapearFilaVacacionesHoy,
} from '../Empleados/impoertar-vacaciones.mapper';

export interface MovimientoVacacion {
  no: number;
  fecha: string;
  horas_solicitadas?: string;
  tiempo_vacaciones: number;
  estado_constancia: string;
  observaciones?: string;
}

export interface PeriodoVacacionExpediente {
  id?: number | string;
  periodo_inicio: string;
  periodo_fin: string;
  dias_disponibles: number;
  total_dias_gozados: number;
  finiquito_vacaciones: string;
  movimientos?: MovimientoVacacion[];
  finiquito_documento?: FiniquitoGenerado | null;
}

export interface ExpedienteEmpleado {
  empleado_id?: number;
  codigo_empleado?: string;
  nombre: string;
  puesto: string;
  sucursal?: string;
  ingreso: string;
  egreso?: string | null;
  periodos: PeriodoVacacionExpediente[];
}

export interface FiniquitoGenerado {
  empleado_id: number;
  codigo_empleado: string;
  nombre_completo: string;
  puesto: string;
  jefe_inmediato: string;
  lugar: string;
  fecha_ingreso: string;
  fecha_egreso: string | null;
  fecha_fin_15_dias?: string;
  periodo_inicio?: string;
  periodo_fin?: string;
  fecha_inicio?: string;
  fecha_fin?: string;
  fecha_solicitud_inicio?: string;
  fecha_solicitud_fin?: string;
  estado: string;
  dias_vacaciones_disponibles: number;
  dias_vacaciones_requeridos: number;
  dias_descontados: number;
  fecha_generacion: string;
  concepto: string;
}

interface EmpleadoListadoItem {
  empleado_id?: number;
  id?: number;
  codigo_empleado?: string;
  nombre?: string;
  nombre_completo?: string;
  nombre_empleados?: string;
  puesto?: string;
  cargo?: string;
  sucursal?: string;
  lugar?: string;
  fecha_ingreso?: string;
  ingreso?: string;
  fecha_egreso?: string | null;
  egreso?: string | null;
  periodos?: PeriodoVacacionExpediente[];
}

@Component({
  selector: 'app-empleados',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './empleados.html',
  styleUrl: './empleados.css',
})
export class EmpleadosComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly apiUrl = 'http://localhost:3000/api';
  private readonly diasPorPeriodo = 15;
  private readonly diasVacacionesRequeridos = 15;
  readonly usuario = this.authService.usuarioActual;

  readonly expediente = signal<ExpedienteEmpleado | null>(null);
  readonly cargando = signal<boolean>(false);
  readonly errorMensaje = signal<string>('');
  readonly advertenciaLimitePeriodo = signal<string>('');
  readonly periodoActivoIndex = signal<number>(0);
  readonly generandoFiniquito = signal<boolean>(false);
  readonly finiquitoGenerado = signal<FiniquitoGenerado | null>(null);

  readonly vistaPreviaExcel = signal<ColaboradorVacacionesFila[]>([]);
  readonly importandoExcel = signal<boolean>(false);
  readonly mensajeImportacion = signal<string>('');

  private codigoConsultadoActual = '';
  private contadorFiniquitosPorEmpleado = new Map<string, number>();

  readonly periodoSeleccionado = computed<PeriodoVacacionExpediente | null>(() => {
    const exp = this.expediente();
    if (!exp || !exp.periodos || exp.periodos.length === 0) return null;
    const idx = this.periodoActivoIndex();
    return exp.periodos[idx] ?? exp.periodos[exp.periodos.length - 1];
  });

  readonly periodoVigente = computed<PeriodoVacacionExpediente | null>(() => {
    const exp = this.expediente();
    if (!exp?.periodos?.length) return null;
    const vigente = exp.periodos.find((p) => this.esPeriodoVigente(p));
    return vigente ?? exp.periodos[exp.periodos.length - 1];
  });

  readonly diasDisponiblesPeriodoActual = computed<number>(() => {
    const periodo = this.periodoSeleccionado() ?? this.periodoVigente();
    if (!periodo) return 0;
    const disp = Number(periodo.dias_disponibles);
    return Number.isFinite(disp) ? disp : this.diasPorPeriodo;
  });

  readonly totalDiasDisponiblesGeneral = computed<number>(() => {
    return this.diasDisponiblesPeriodoActual();
  });

  readonly totalDiasGozadosGeneral = computed<number>(() => {
    const periodo = this.periodoSeleccionado();
    return Number(periodo?.total_dias_gozados) || 0;
  });

  readonly diasAcumuladosEfectivos = computed<number>(() => {
    const periodo = this.periodoSeleccionado();
    const gozadosPeriodo = Number(periodo?.total_dias_gozados ?? 0);
    const disponiblesPeriodo = Number(periodo?.dias_disponibles ?? 0);
    return Math.max(gozadosPeriodo, disponiblesPeriodo);
  });

  readonly puedeGenerarFiniquito = computed<boolean>(() => {
    const periodo = this.periodoSeleccionado();
    if (!periodo) return false;
    return this.diasAcumuladosEfectivos() >= this.diasVacacionesRequeridos;
  });

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((params) => {
      const codigoParam = (params.get('codigo') ?? '').trim();
      this.codigoConsultadoActual = codigoParam;
      if (codigoParam) {
        this.cargarExpedientePorCodigo(codigoParam);
      } else {
        this.cargarMiExpediente();
      }
    });
  }

  formatearFechaDDMMAAAA(fecha?: string | Date | null): string {
    if (!fecha || fecha === '—') return '—';

    if (fecha instanceof Date) {
      if (Number.isNaN(fecha.getTime())) return '—';
      const dia = String(fecha.getUTCDate()).padStart(2, '0');
      const mes = String(fecha.getUTCMonth() + 1).padStart(2, '0');
      const anio = fecha.getUTCFullYear();
      return `${dia}/${mes}/${anio}`;
    }

    const texto = String(fecha).trim();
    if (!texto || texto === '—' || texto === '-') return '—';

    const matchDDMMAAAA = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (matchDDMMAAAA) {
      const [, dia, mes, anio] = matchDDMMAAAA;
      return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`;
    }

    const matchISO = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (matchISO) {
      const [, anio, mes, dia] = matchISO;
      return `${dia}/${mes}/${anio}`;
    }

    const partesBarra = texto.split('/');
    if (partesBarra.length === 3 && partesBarra[0].length === 4) {
      const [anio, mes, dia] = partesBarra;
      return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`;
    }

    return texto;
  }

  formatearFechaCorta(fecha?: string | Date | null): string {
    return this.formatearFechaDDMMAAAA(fecha);
  }

  esPeriodoVigente(periodo?: PeriodoVacacionExpediente | null): boolean {
    if (!periodo) return false;
    const inicio = this.extraerPartesFechaDDMMAAAA(periodo.periodo_inicio)?.dateUtc;
    const fin = this.extraerPartesFechaDDMMAAAA(periodo.periodo_fin)?.dateUtc;
    if (!inicio || !fin) return false;

    const ahora = new Date();
    const hoyUtc = new Date(
      Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate())
    );
    return hoyUtc >= inicio && hoyUtc < fin;
  }

  esPeriodoFuturo(periodo?: PeriodoVacacionExpediente | null): boolean {
    if (!periodo) return false;
    const inicio = this.extraerPartesFechaDDMMAAAA(periodo.periodo_inicio)?.dateUtc;
    if (!inicio) return false;

    const ahora = new Date();
    const hoyUtc = new Date(
      Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate())
    );
    return hoyUtc < inicio;
  }

  diasGozadosEnPeriodo(periodo?: PeriodoVacacionExpediente | null): number {
    if (!periodo) return 0;
    const gozados = Number(periodo.total_dias_gozados ?? 0);
    if (gozados > 0) return gozados;

    const disponibles = Number(periodo.dias_disponibles ?? this.diasPorPeriodo);
    const consumidos = this.diasPorPeriodo - disponibles;
    return consumidos > 0 ? consumidos : 0;
  }

  periodoYaCumplio15Dias(periodo?: PeriodoVacacionExpediente | null): boolean {
    if (!periodo) return false;
    const gozados = Number(periodo.total_dias_gozados ?? 0);
    const disponibles = Number(periodo.dias_disponibles ?? this.diasPorPeriodo);
    return gozados >= this.diasVacacionesRequeridos || disponibles <= 0;
  }

  obtenerMensajeLimitePeriodo(
    periodo?: PeriodoVacacionExpediente | null,
    index = 0
  ): string {
    const etiqueta = this.obtenerEtiquetaPeriodo(periodo, index);
    return `Ya completaste tus ${this.diasPorPeriodo} días de vacaciones del período ${etiqueta.inicio} al ${etiqueta.fin}. Debes esperar a que se genere el siguiente período para solicitar más vacaciones.`;
  }

  solicitarVacacionesConControl(): void {
    const idx = this.periodoActivoIndex();
    const periodo = this.periodoSeleccionado() ?? this.periodoVigente();

    if (this.periodoYaCumplio15Dias(periodo)) {
      this.advertenciaLimitePeriodo.set(
        this.obtenerMensajeLimitePeriodo(periodo, idx)
      );
      return;
    }

    this.advertenciaLimitePeriodo.set('');
    this.router.navigate(['/solicitarvacaciones']);
  }

  tieneFiniquitoGenerado(periodo?: PeriodoVacacionExpediente | null): boolean {
    if (!periodo) return false;
    if (periodo.finiquito_documento) return true;
    const estado = String(periodo.finiquito_vacaciones ?? '').trim().toLowerCase();
    return estado !== '' && estado !== 'pendiente';
  }

  obtenerEstadoFiniquito(periodo?: PeriodoVacacionExpediente | null): string {
    if (!periodo) return 'Pendiente';
    if (this.tieneFiniquitoGenerado(periodo)) {
      const estadoRaw = String(periodo.finiquito_vacaciones ?? '').trim();
      return !estadoRaw || estadoRaw.toLowerCase() === 'pendiente'
        ? 'Generado'
        : estadoRaw;
    }
    return 'Pendiente';
  }

  private indicePeriodoInicial(periodos: PeriodoVacacionExpediente[]): number {
    if (!periodos.length) return 0;
    const idxVigente = periodos.findIndex((p) => this.esPeriodoVigente(p));
    return idxVigente >= 0 ? idxVigente : periodos.length - 1;
  }

  private construirRangoAnualPorIngreso(
    fechaIngresoStr: string | undefined | null,
    anioInicio: number
  ): { inicio: string; fin: string } {
    const partesIngreso = this.extraerPartesFechaDDMMAAAA(fechaIngresoStr) ?? {
      dia: 9,
      mes: 2,
      anio: 2026,
      dateUtc: new Date(Date.UTC(2026, 1, 9)),
    };

    const inicio = this.formatearConAnio(
      partesIngreso.dia,
      partesIngreso.mes,
      anioInicio
    );
    const fin = this.formatearConAnio(
      partesIngreso.dia,
      partesIngreso.mes,
      anioInicio + 1
    );

    return { inicio, fin };
  }

  iniciarSiguientePeriodo(): void {
    const expActual = this.expediente();
    if (!expActual) return;

    this.advertenciaLimitePeriodo.set('');
    this.finiquitoGenerado.set(null);

    const periodosActuales = [...(expActual.periodos ?? [])];
    const ultimo = periodosActuales[periodosActuales.length - 1];

    const partesFinUltimo =
      this.extraerPartesFechaDDMMAAAA(ultimo?.periodo_fin) ??
      this.extraerPartesFechaDDMMAAAA(expActual.ingreso);

    if (!partesFinUltimo) return;

    const { inicio, fin } = this.construirRangoAnualPorIngreso(
      expActual.ingreso,
      partesFinUltimo.anio
    );

    const idxExistente = periodosActuales.findIndex(
      (p) => p.periodo_inicio === inicio && p.periodo_fin === fin
    );

    if (idxExistente >= 0) {
      this.periodoActivoIndex.set(idxExistente);
      return;
    }

    const nuevoPeriodo: PeriodoVacacionExpediente = {
      id: `periodo-${Date.now()}`,
      periodo_inicio: inicio,
      periodo_fin: fin,
      dias_disponibles: this.diasPorPeriodo,
      total_dias_gozados: 0,
      finiquito_vacaciones: 'Pendiente',
      movimientos: [],
      finiquito_documento: null,
    };

    const nuevosPeriodos = [...periodosActuales, nuevoPeriodo];
    this.expediente.set({
      ...expActual,
      periodos: nuevosPeriodos,
    });
    this.periodoActivoIndex.set(nuevosPeriodos.length - 1);
  }

  obtenerEtiquetaPeriodo(
    periodo?: PeriodoVacacionExpediente | null,
    index = 0
  ): { inicio: string; fin: string; texto: string } {
    const exp = this.expediente();
    const inicioFmt = this.formatearFechaDDMMAAAA(periodo?.periodo_inicio);
    const finFmt = this.formatearFechaDDMMAAAA(periodo?.periodo_fin);

    if (inicioFmt !== '—' && finFmt !== '—') {
      return {
        inicio: inicioFmt,
        fin: finFmt,
        texto: `Periodo ${inicioFmt} al ${finFmt}`,
      };
    }

    const partesIngreso = this.extraerPartesFechaDDMMAAAA(exp?.ingreso) ?? {
      dia: 9,
      mes: 2,
      anio: 2026,
      dateUtc: new Date(Date.UTC(2026, 1, 9)),
    };

    const anioInicio = partesIngreso.anio + Math.max(0, index);
    const { inicio, fin } = this.construirRangoAnualPorIngreso(
      exp?.ingreso,
      anioInicio
    );

    return {
      inicio,
      fin,
      texto: `Periodo ${inicio} al ${fin}`,
    };
  }

  private extraerPartesFechaDDMMAAAA(fecha?: string | Date | null): {
    dia: number;
    mes: number;
    anio: number;
    dateUtc: Date;
  } | null {
    const fmt = this.formatearFechaDDMMAAAA(fecha);
    const m = fmt.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return null;
    const dia = Number(m[1]);
    const mes = Number(m[2]);
    const anio = Number(m[3]);
    return {
      dia,
      mes,
      anio,
      dateUtc: new Date(Date.UTC(anio, mes - 1, dia)),
    };
  }

  private formatearConAnio(dia: number, mes: number, anio: number): string {
    const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    const d = Math.min(Math.max(1, dia), ultimoDia);
    return `${String(d).padStart(2, '0')}/${String(mes).padStart(2, '0')}/${anio}`;
  }

  private obtenerSiguienteNumeroFiniquito(exp: ExpedienteEmpleado): number {
    const clave = String(exp.empleado_id ?? exp.codigo_empleado ?? exp.nombre);
    const actual = this.contadorFiniquitosPorEmpleado.get(clave) ?? 0;
    const siguiente = actual + 1;
    this.contadorFiniquitosPorEmpleado.set(clave, siguiente);
    return siguiente;
  }

  private resolverRangoPorTermino15Dias(
    exp: ExpedienteEmpleado,
    periodo: PeriodoVacacionExpediente | null,
    finiquitoActual?: FiniquitoGenerado | null,
    numeroFiniquito = 1
  ): { fechaInicio: string; fechaFin: string } {
    const inicioPeriodoFmt = this.formatearFechaDDMMAAAA(periodo?.periodo_inicio);
    const finPeriodoFmt = this.formatearFechaDDMMAAAA(periodo?.periodo_fin);

    if (inicioPeriodoFmt !== '—' && finPeriodoFmt !== '—') {
      return {
        fechaInicio: inicioPeriodoFmt,
        fechaFin: finPeriodoFmt,
      };
    }

    const baseInicioVac =
      this.extraerPartesFechaDDMMAAAA(finiquitoActual?.fecha_solicitud_inicio) ??
      this.extraerPartesFechaDDMMAAAA(finiquitoActual?.fecha_inicio) ??
      this.extraerPartesFechaDDMMAAAA(exp.ingreso) ?? {
        dia: 9,
        mes: 2,
        anio: 2026,
        dateUtc: new Date(Date.UTC(2026, 1, 9)),
      };

    const paso = Math.max(0, numeroFiniquito - 1);
    const anioInicio = baseInicioVac.anio + paso;
    const anioFin = anioInicio + 1;

    return {
      fechaInicio: this.formatearConAnio(
        baseInicioVac.dia,
        baseInicioVac.mes,
        anioInicio
      ),
      fechaFin: this.formatearConAnio(
        baseInicioVac.dia,
        baseInicioVac.mes,
        anioFin
      ),
    };
  }

  private marcarPeriodoComoGenerado(
    fechaInicio: string,
    fechaFin: string,
    documentoFiniquito: FiniquitoGenerado
  ): void {
    const expActual = this.expediente();
    if (!expActual) return;

    const idxActivo = this.periodoActivoIndex();
    const periodosActualizados = (expActual.periodos ?? []).map((p, idx) => {
      if (idx !== idxActivo) return p;
      const inicioActual =
        p.periodo_inicio && p.periodo_inicio !== '—' ? p.periodo_inicio : fechaInicio;
      const finActual =
        p.periodo_fin && p.periodo_fin !== '—' ? p.periodo_fin : fechaFin;
      return {
        ...p,
        periodo_inicio: inicioActual,
        periodo_fin: finActual,
        finiquito_vacaciones: 'Generado',
        finiquito_documento: documentoFiniquito,
      };
    });

    if (periodosActualizados.length === 0) {
      periodosActualizados.push({
        periodo_inicio: fechaInicio,
        periodo_fin: fechaFin,
        dias_disponibles: this.diasPorPeriodo,
        total_dias_gozados: this.totalDiasGozadosGeneral(),
        finiquito_vacaciones: 'Generado',
        movimientos: [],
        finiquito_documento: documentoFiniquito,
      });
    }

    this.expediente.set({
      ...expActual,
      periodos: periodosActualizados,
    });
  }

  generarFiniquito(exp: ExpedienteEmpleado): void {
    if (!this.puedeGenerarFiniquito() || this.generandoFiniquito()) return;

    this.generandoFiniquito.set(true);
    const periodo = this.periodoSeleccionado();
    const numeroFiniquito = this.obtenerSiguienteNumeroFiniquito(exp);
    const { fechaInicio, fechaFin } = this.resolverRangoPorTermino15Dias(
      exp,
      periodo,
      this.finiquitoGenerado(),
      numeroFiniquito
    );

    const diasCumplidos = Math.max(
      this.diasVacacionesRequeridos,
      this.diasAcumuladosEfectivos()
    );

    const documento: FiniquitoGenerado = {
      empleado_id: Number(exp.empleado_id ?? 0),
      codigo_empleado: String(exp.codigo_empleado ?? ''),
      nombre_completo: exp.nombre,
      puesto: exp.puesto,
      jefe_inmediato: 'Gestión Humana',
      lugar: exp.sucursal || 'Oficinas Centrales',
      fecha_ingreso: exp.ingreso || fechaInicio,
      fecha_egreso: exp.egreso && exp.egreso !== '—' ? exp.egreso : null,
      periodo_inicio: fechaInicio,
      periodo_fin: fechaFin,
      estado: 'Generado',
      dias_vacaciones_disponibles: diasCumplidos,
      dias_vacaciones_requeridos: this.diasVacacionesRequeridos,
      dias_descontados: diasCumplidos,
      fecha_generacion: this.formatearFechaLargaEspanol(new Date()),
      concepto: `Finiquito de vacaciones período ${fechaInicio} al ${fechaFin}`,
    };

    this.finiquitoGenerado.set(documento);
    this.marcarPeriodoComoGenerado(fechaInicio, fechaFin, documento);
    this.generandoFiniquito.set(false);
  }

  cerrarFiniquito(): void {
    this.finiquitoGenerado.set(null);
  }

  private normalizarPeriodos(
    periodos?: PeriodoVacacionExpediente[],
    fechaIngreso?: string
  ): PeriodoVacacionExpediente[] {
    if (!Array.isArray(periodos)) return [];
    const partesIngreso = this.extraerPartesFechaDDMMAAAA(fechaIngreso);

    return periodos.map((p: any, idx: number) => {
      const inicioRaw = this.formatearFechaDDMMAAAA(
        p.periodo_inicio ?? p.fecha_inicio_periodo
      );
      const finRaw = this.formatearFechaDDMMAAAA(
        p.periodo_fin ?? p.fecha_fin_periodo
      );

      let inicioFinal = inicioRaw;
      let finFinal = finRaw;

      if (partesIngreso) {
        const partesInicio = this.extraerPartesFechaDDMMAAAA(inicioRaw);
        const anioBase = partesInicio?.anio ?? partesIngreso.anio + idx;
        const rangoCorrecto = this.construirRangoAnualPorIngreso(
          fechaIngreso,
          anioBase
        );
        inicioFinal = rangoCorrecto.inicio;
        finFinal = rangoCorrecto.fin;
      }

      const dispNum = Number(p.dias_disponibles);
      const diasDisponiblesPeriodo = Number.isFinite(dispNum)
        ? dispNum
        : this.diasPorPeriodo;

      const estadoRaw = String(
        p.finiquito_vacaciones || p.estado_finiquito || 'Pendiente'
      ).trim();

      const docPeriodo = p.finiquito_documento ?? null;
      const estadoFinal =
        docPeriodo && estadoRaw.toLowerCase() === 'pendiente'
          ? 'Generado'
          : estadoRaw || 'Pendiente';

      return {
        ...p,
        periodo_inicio: inicioFinal,
        periodo_fin: finFinal,
        dias_disponibles: diasDisponiblesPeriodo,
        finiquito_vacaciones: estadoFinal,
        finiquito_documento: docPeriodo,
        movimientos: Array.isArray(p.movimientos)
          ? p.movimientos.map((m: any) => ({
              ...m,
              fecha: this.formatearFechaDDMMAAAA(m.fecha),
            }))
          : [],
      };
    });
  }

  private mapearEmpleadoAExpediente(
    emp: EmpleadoListadoItem,
    base?: Partial<ExpedienteEmpleado>
  ): ExpedienteEmpleado {
    const empleadoId = emp.empleado_id ?? emp.id ?? base?.empleado_id;
    const codigoEmp = String(
      emp.codigo_empleado ?? base?.codigo_empleado ?? ''
    ).trim();
    const nombre =
      emp.nombre_completo ||
      emp.nombre ||
      emp.nombre_empleados ||
      base?.nombre ||
      codigoEmp ||
      'Colaborador';

    const ingresoRaw = emp.fecha_ingreso || emp.ingreso || base?.ingreso || '—';
    const egresoRaw = emp.fecha_egreso ?? emp.egreso ?? base?.egreso ?? '—';
    const ingresoFormateado = this.formatearFechaDDMMAAAA(ingresoRaw);

    return {
      empleado_id: empleadoId,
      codigo_empleado: codigoEmp,
      nombre,
      puesto: emp.puesto || emp.cargo || base?.puesto || 'Cargo no asignado',
      sucursal: emp.lugar || emp.sucursal || base?.sucursal || 'Sede no asignada',
      ingreso: ingresoFormateado,
      egreso: egresoRaw ? this.formatearFechaDDMMAAAA(egresoRaw) : '—',
      periodos: this.normalizarPeriodos(
        Array.isArray(emp.periodos) ? emp.periodos : (base?.periodos ?? []),
        ingresoFormateado
      ),
    };
  }

  cargarExpedientePorCodigo(codigo: string): void {
    const codigoLimpio = codigo.trim();
    if (!codigoLimpio) {
      this.cargarMiExpediente();
      return;
    }

    this.cargando.set(true);
    this.errorMensaje.set('');
    this.advertenciaLimitePeriodo.set('');

    const fallbackPorCodigo: ExpedienteEmpleado = {
      codigo_empleado: codigoLimpio,
      nombre: `Empleado Código ${codigoLimpio}`,
      puesto: 'Cargo no asignado',
      sucursal: 'Sede no asignada',
      ingreso: '—',
      egreso: '—',
      periodos: [],
    };

    this.http
      .get<
        | EmpleadoListadoItem[]
        | { data?: EmpleadoListadoItem[]; empleados?: EmpleadoListadoItem[] }
      >(`${this.apiUrl}/empleados`)
      .subscribe({
        next: (res) => {
          const lista = Array.isArray(res)
            ? res
            : Array.isArray(res?.data)
              ? res.data
              : Array.isArray(res?.empleados)
                ? res.empleados
                : [];

          const codigoNorm = codigoLimpio.toLowerCase();
          const encontrado = lista.find(
            (item) =>
              String(item.codigo_empleado ?? '')
                .trim()
                .toLowerCase() === codigoNorm
          );

          if (!encontrado) {
            this.expediente.set(fallbackPorCodigo);
            this.periodoActivoIndex.set(0);
            this.cargando.set(false);
            this.errorMensaje.set(
              `No se encontró ningún empleado con el código "${codigoLimpio}".`
            );
            return;
          }

          const baseExp = this.mapearEmpleadoAExpediente(
            encontrado,
            fallbackPorCodigo
          );
          const empId = encontrado.empleado_id ?? encontrado.id ?? '';
          const codEmp = encontrado.codigo_empleado ?? codigoLimpio;
          const query = `?empleado_id=${encodeURIComponent(String(empId))}&codigo_empleado=${encodeURIComponent(String(codEmp))}`;

          this.http
            .get<ExpedienteEmpleado | { data?: ExpedienteEmpleado }>(
              `${this.apiUrl}/empleados/mi-expediente${query}`
            )
            .subscribe({
              next: (expRes) => {
                const detalle =
                  (expRes as { data?: ExpedienteEmpleado })?.data ??
                  (expRes as ExpedienteEmpleado);

                const ingresoFinal = this.formatearFechaDDMMAAAA(
                  detalle?.ingreso || baseExp.ingreso
                );
                const egresoFinal = detalle?.egreso ?? baseExp.egreso;
                const periodosNormalizados = this.normalizarPeriodos(
                  Array.isArray(detalle?.periodos)
                    ? detalle.periodos
                    : baseExp.periodos,
                  ingresoFinal
                );

                this.expediente.set({
                  ...baseExp,
                  ...(detalle && typeof detalle === 'object' ? detalle : {}),
                  empleado_id: detalle?.empleado_id ?? baseExp.empleado_id,
                  codigo_empleado:
                    detalle?.codigo_empleado ?? baseExp.codigo_empleado,
                  nombre: detalle?.nombre || baseExp.nombre,
                  puesto: detalle?.puesto || baseExp.puesto,
                  sucursal: detalle?.sucursal || baseExp.sucursal,
                  ingreso: ingresoFinal,
                  egreso: egresoFinal ? this.formatearFechaDDMMAAAA(egresoFinal) : '—',
                  periodos: periodosNormalizados,
                });
                const idxInicial = this.indicePeriodoInicial(periodosNormalizados);
                this.periodoActivoIndex.set(idxInicial);
                const perInicial = periodosNormalizados[idxInicial] ?? null;
                this.finiquitoGenerado.set(
                  this.tieneFiniquitoGenerado(perInicial)
                    ? (perInicial?.finiquito_documento ?? null)
                    : null
                );
                this.cargando.set(false);
              },
              error: () => {
                this.expediente.set(baseExp);
                const idxInicial = this.indicePeriodoInicial(baseExp.periodos);
                this.periodoActivoIndex.set(idxInicial);
                this.cargando.set(false);
              },
            });
        },
        error: () => {
          this.expediente.set(fallbackPorCodigo);
          this.periodoActivoIndex.set(0);
          this.cargando.set(false);
          this.errorMensaje.set(
            `No se pudo consultar el empleado con código "${codigoLimpio}" desde el servidor.`
          );
        },
      });
  }

  cargarMiExpediente(): void {
    this.cargando.set(true);
    this.errorMensaje.set('');
    this.advertenciaLimitePeriodo.set('');

    const u = this.usuario();

    const fallbackExpediente: ExpedienteEmpleado = {
      empleado_id: u?.empleado_id,
      codigo_empleado: u?.codigo_empleado,
      nombre: u?.nombre_completo || u?.codigo_empleado || 'Colaborador',
      puesto: u?.puesto || 'Cargo no asignado',
      sucursal: u?.lugar || 'Sede no asignada',
      ingreso: '—',
      egreso: '—',
      periodos: [],
    };

    const identificador = u?.empleado_id ?? u?.codigo_empleado ?? '';
    const query = identificador
      ? `?empleado_id=${encodeURIComponent(String(u?.empleado_id ?? ''))}&codigo_empleado=${encodeURIComponent(u?.codigo_empleado ?? '')}`
      : '';

    this.http
      .get<ExpedienteEmpleado | { data?: ExpedienteEmpleado }>(
        `${this.apiUrl}/empleados/mi-expediente${query}`
      )
      .subscribe({
        next: (res) => {
          const data =
            (res as { data?: ExpedienteEmpleado })?.data ??
            (res as ExpedienteEmpleado);
          if (data && data.nombre) {
            const ingresoFinal = this.formatearFechaDDMMAAAA(
              data.ingreso || fallbackExpediente.ingreso
            );
            const egresoFinal = data.egreso ?? fallbackExpediente.egreso;
            const periodosNormalizados = this.normalizarPeriodos(
              Array.isArray(data.periodos) ? data.periodos : [],
              ingresoFinal
            );

            this.expediente.set({
              ...fallbackExpediente,
              ...data,
              ingreso: ingresoFinal,
              egreso: egresoFinal ? this.formatearFechaDDMMAAAA(egresoFinal) : '—',
              periodos: periodosNormalizados,
            });
            const idxInicial = this.indicePeriodoInicial(periodosNormalizados);
            this.periodoActivoIndex.set(idxInicial);
            const perInicial = periodosNormalizados[idxInicial] ?? null;
            this.finiquitoGenerado.set(
              this.tieneFiniquitoGenerado(perInicial)
                ? (perInicial?.finiquito_documento ?? null)
                : null
            );
          } else {
            this.expediente.set(fallbackExpediente);
          }
          this.cargando.set(false);
        },
        error: () => {
          this.expediente.set(fallbackExpediente);
          this.cargando.set(false);
          this.errorMensaje.set(
            'Se muestran tus datos de sesión; no se pudo obtener el historial completo desde el servidor.'
          );
        },
      });
  }

  seleccionarPeriodo(index: number): void {
    this.periodoActivoIndex.set(index);
    this.advertenciaLimitePeriodo.set('');
    const exp = this.expediente();
    const per = exp?.periodos?.[index] ?? null;
    this.finiquitoGenerado.set(
      this.tieneFiniquitoGenerado(per) ? (per?.finiquito_documento ?? null) : null
    );
  }

  onArchivoExcelSeleccionado(event: Event): void {
    const input = event.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo) return;

    this.errorMensaje.set('');
    this.mensajeImportacion.set('');

    const reader = new FileReader();
    reader.onload = (e: ProgressEvent<FileReader>) => {
      const resultado = e.target?.result;
      if (!(resultado instanceof ArrayBuffer)) return;

      const workbook = XLSX.read(new Uint8Array(resultado), {
        type: 'array',
        cellDates: true,
      });

      const hoja =
        workbook.Sheets['Vacaciones a HOY'] ??
        workbook.Sheets[workbook.SheetNames[0]];

      if (!hoja) {
        this.errorMensaje.set(
          'No se encontró la hoja "Vacaciones a HOY" en el archivo.'
        );
        return;
      }

      const filasRaw = XLSX.utils.sheet_to_json<Record<string, unknown>>(hoja, {
        range: 1,
        defval: '',
      });

      const filasMapeadas: ColaboradorVacacionesFila[] = filasRaw
        .map((raw): ColaboradorVacacionesFila => mapearFilaVacacionesHoy(raw))
        .filter(
          (fila: ColaboradorVacacionesFila) => fila.nombre_completo.length > 0
        );

      this.vistaPreviaExcel.set(filasMapeadas);
      input.value = '';
    };

    reader.readAsArrayBuffer(archivo);
  }

  limpiarVistaPreviaExcel(): void {
    this.vistaPreviaExcel.set([]);
    this.mensajeImportacion.set('');
  }

  confirmarImportacionExcel(): void {
    const filas = this.vistaPreviaExcel();
    if (!filas.length || this.importandoExcel()) return;

    this.importandoExcel.set(true);
    this.errorMensaje.set('');
    this.mensajeImportacion.set('');

    this.http
      .post<{ insertados?: number; actualizados?: number; mensaje?: string }>(
        `${this.apiUrl}/empleados/importar`,
        { empleados: filas }
      )
      .subscribe({
        next: (res) => {
          this.importandoExcel.set(false);
          this.vistaPreviaExcel.set([]);
          this.mensajeImportacion.set(
            res?.mensaje ?? `Se procesaron ${filas.length} registros correctamente.`
          );

          if (this.codigoConsultadoActual) {
            this.cargarExpedientePorCodigo(this.codigoConsultadoActual);
          } else {
            this.cargarMiExpediente();
          }
        },
        error: () => {
          this.importandoExcel.set(false);
          this.errorMensaje.set(
            'No se pudo enviar la información del Excel al servidor.'
          );
        },
      });
  }

  private formatearFechaLargaEspanol(fecha?: Date): string {
    const d = fecha ?? new Date();
    const meses = [
      'enero',
      'febrero',
      'marzo',
      'abril',
      'mayo',
      'junio',
      'julio',
      'agosto',
      'septiembre',
      'octubre',
      'noviembre',
      'diciembre',
    ];
    const dia = String(d.getDate()).padStart(2, '0');
    const mes = meses[d.getMonth()];
    const anio = d.getFullYear();
    return `${dia} de ${mes} del ${anio}`;
  }

  private escaparHtml(valor: unknown): string {
    return String(valor ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  descargarDocumentoFiniquito(
    exp: ExpedienteEmpleado,
    diasOtorgados?: number,
    finiquitoActual?: FiniquitoGenerado | null,
    numeroFiniquito = 1
  ): void {
    const periodo = this.periodoSeleccionado();
    const docGuardado = finiquitoActual ?? periodo?.finiquito_documento ?? null;
    const { fechaInicio, fechaFin } = this.resolverRangoPorTermino15Dias(
      exp,
      periodo,
      docGuardado,
      numeroFiniquito
    );

    const fechaIngresoRaw = this.formatearFechaDDMMAAAA(exp.ingreso);
    const fechaIngreso = fechaIngresoRaw !== '—' ? fechaIngresoRaw : fechaInicio;
    const fechaFirmaLarga =
      docGuardado?.fecha_generacion ||
      this.formatearFechaLargaEspanol(new Date());

    const nombreEsc = this.escaparHtml(docGuardado?.nombre_completo || exp.nombre);
    const puestoEsc = this.escaparHtml(
      docGuardado?.puesto || exp.puesto || 'Colaborador'
    );
    const ubicacionEsc = this.escaparHtml(
      docGuardado?.lugar || exp.sucursal || 'Oficinas Centrales'
    );
    const ingresoEsc = this.escaparHtml(
      docGuardado?.fecha_ingreso || fechaIngreso
    );
    const inicioEsc = this.escaparHtml(docGuardado?.periodo_inicio || fechaInicio);
    const finEsc = this.escaparHtml(docGuardado?.periodo_fin || fechaFin);
    const fechaFirmaEsc = this.escaparHtml(fechaFirmaLarga);

    const diasCalculados =
      Number(diasOtorgados) > 0
        ? Number(diasOtorgados)
        : Number(docGuardado?.dias_vacaciones_disponibles) > 0
          ? Number(docGuardado?.dias_vacaciones_disponibles)
          : this.diasPorPeriodo;
    const diasRedondeados = Number.isInteger(diasCalculados)
      ? String(diasCalculados)
      : diasCalculados.toFixed(2);

    const htmlDoc = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>Finiquito de Vacaciones - ${nombreEsc}</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; color: #111827; margin: 36px 48px; line-height: 1.45; }
  .header { border-bottom: 2px solid #0f294a; padding-bottom: 12px; margin-bottom: 20px; }
  .org-title { font-size: 16px; font-weight: 700; color: #0f294a; margin: 0; }
  .org-sub { font-size: 12px; color: #4b5563; margin: 2px 0 0; }
  .doc-title { text-align: center; font-size: 18px; font-weight: 700; text-transform: uppercase; margin: 18px 0; color: #0f294a; }
  table.meta { width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 13px; }
  table.meta td { border: 1px solid #cbd5e1; padding: 8px 10px; }
  table.meta td.lbl { background: #f1f5f9; font-weight: 700; width: 34%; color: #0f294a; }
  p.legal { font-size: 13.5px; text-align: justify; margin: 12px 0; }
  .firma { margin-top: 48px; font-size: 13px; }
  .linea-firma { width: 280px; border-top: 1px solid #111827; margin-top: 42px; padding-top: 6px; font-weight: 700; }
  .lema { margin-top: 28px; font-style: italic; font-size: 12px; color: #374151; }
</style>
</head>
<body>
  <div class="header">
    <p class="org-title">FFDL DE GUATEMALA</p>
    <p class="org-sub">Fundación Fondo de Desarrollo Local de Guatemala · Microcrédito para el desarrollo</p>
  </div>

  <div class="doc-title">Finiquito de vacaciones</div>

  <table class="meta">
    <tr><td class="lbl">Nombre del empleado:</td><td>${nombreEsc}</td></tr>
    <tr><td class="lbl">Cargo:</td><td>${puestoEsc}</td></tr>
    <tr><td class="lbl">Ubicación:</td><td>${ubicacionEsc}</td></tr>
    <tr><td class="lbl">Fecha de ingreso:</td><td>${ingresoEsc}</td></tr>
    <tr><td class="lbl">Período de vacaciones del:</td><td>${inicioEsc} &nbsp;&nbsp;<strong>Al:</strong>&nbsp;&nbsp;${finEsc}</td></tr>
    <tr><td class="lbl">Días de vacaciones otorgados:</td><td><strong>${diasRedondeados}</strong></td></tr>
  </table>

  <p class="legal">
    Yo, <strong>${nombreEsc}</strong>, hago constar que he disfrutado de un total de <strong>${diasRedondeados}</strong> días de vacaciones correspondientes al período de trabajo comprendido del <strong>${inicioEsc}</strong>, al <strong>${finEsc}</strong>.
  </p>

  <p class="legal">
    Y para usos legales que convengan a Fundación Fondo de Desarrollo Local de Guatemala (FFDL), firmo la presente constancia el día <strong>${fechaFirmaEsc}</strong>.
  </p>

  <div class="firma">
    <div class="linea-firma">${nombreEsc}</div>
    <div>Firma del colaborador</div>
  </div>

  <div class="lema">Microcrédito para el desarrollo — FFDL de Guatemala</div>
</body>
</html>`;

    const blob = new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `Finiquito_Vacaciones_${nombreEsc.replace(/\s+/g, '_')}.html`;
    enlace.click();
    URL.revokeObjectURL(url);
  }
}