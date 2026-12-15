import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.services';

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
  styleUrl: './empleados.css'
})
export class EmpleadosComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly route = inject(ActivatedRoute);

  private readonly apiUrl = 'http://localhost:3000/api';
  private readonly diasVacacionesRequeridos = 15;
  readonly usuario = this.authService.usuarioActual;

  readonly expediente = signal<ExpedienteEmpleado | null>(null);
  readonly cargando = signal<boolean>(false);
  readonly errorMensaje = signal<string>('');
  readonly periodoActivoIndex = signal<number>(0);
  readonly generandoFiniquito = signal<boolean>(false);
  readonly finiquitoGenerado = signal<FiniquitoGenerado | null>(null);

  private codigoConsultadoActual = '';
  private contadorFiniquitosPorEmpleado = new Map<string, number>();

  readonly periodoSeleccionado = computed<PeriodoVacacionExpediente | null>(() => {
    const exp = this.expediente();
    if (!exp || !exp.periodos || exp.periodos.length === 0) return null;
    const idx = this.periodoActivoIndex();
    return exp.periodos[idx] ?? exp.periodos[0];
  });

  readonly totalDiasDisponiblesGeneral = computed<number>(() => {
    const exp = this.expediente();
    if (!exp?.periodos?.length) return 0;
    return exp.periodos.reduce((acc, p) => acc + (Number(p.dias_disponibles) || 0), 0);
  });

  readonly totalDiasGozadosGeneral = computed<number>(() => {
    const exp = this.expediente();
    if (!exp?.periodos?.length) return 0;
    return exp.periodos.reduce((acc, p) => acc + (Number(p.total_dias_gozados) || 0), 0);
  });

  readonly diasAcumuladosEfectivos = computed<number>(() => {
    const periodo = this.periodoSeleccionado();
    const gozadosPeriodo = Number(periodo?.total_dias_gozados ?? 0);
    const disponiblesPeriodo = Number(periodo?.dias_disponibles ?? 0);
    const gozadosGeneral = this.totalDiasGozadosGeneral();
    const disponiblesGeneral = this.totalDiasDisponiblesGeneral();

    return Math.max(
      gozadosPeriodo,
      disponiblesPeriodo,
      gozadosGeneral,
      disponiblesGeneral
    );
  });

  readonly puedeGenerarFiniquito = computed<boolean>(() => {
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

  /** Convierte fechas ISO ('2026-02-09T06:00:00.000Z', '2026-02-09') o Date a 'dd/mm/aaaa' en UTC */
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

  obtenerEtiquetaPeriodo(
    periodo?: PeriodoVacacionExpediente | null,
    index = 0
  ): { inicio: string; fin: string; texto: string } {
    const exp = this.expediente();
    const movs = Array.isArray(periodo?.movimientos) ? periodo!.movimientos! : [];
    const ultimoMov = movs.length > 0 ? movs[movs.length - 1] : null;

    const basePartes =
      this.extraerPartesFechaDDMMAAAA(periodo?.periodo_inicio) ??
      this.extraerPartesFechaDDMMAAAA(ultimoMov?.fecha) ??
      this.extraerPartesFechaDDMMAAAA(exp?.ingreso) ?? {
        dia: 14,
        mes: 12,
        anio: 2026,
        dateUtc: new Date(Date.UTC(2026, 11, 14)),
      };

    const inicioFmt = this.formatearFechaDDMMAAAA(periodo?.periodo_inicio);
    const finFmt = this.formatearFechaDDMMAAAA(periodo?.periodo_fin);

    const anioInicio =
      this.extraerPartesFechaDDMMAAAA(periodo?.periodo_inicio)?.anio ??
      basePartes.anio + Math.max(0, index);
    const anioFin =
      this.extraerPartesFechaDDMMAAAA(periodo?.periodo_fin)?.anio ??
      anioInicio + 1;

    const inicio =
      inicioFmt !== '—'
        ? inicioFmt
        : this.formatearConAnio(basePartes.dia, basePartes.mes, anioInicio);
    const fin =
      finFmt !== '—'
        ? finFmt
        : this.formatearConAnio(basePartes.dia, basePartes.mes, anioFin);

    return {
      inicio,
      fin,
      texto: `Periodo ${inicio} al ${fin}`,
    };
  }

  obtenerEstadoFiniquito(periodo?: PeriodoVacacionExpediente | null): string {
    const estadoRaw = String(periodo?.finiquito_vacaciones ?? '').trim();
    if (!estadoRaw) return 'Pendiente';
    return estadoRaw;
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
    const movs = Array.isArray(periodo?.movimientos) ? periodo!.movimientos! : [];
    const primerMov = movs.length > 0 ? movs[0] : null;
    const ultimoMov = movs.length > 0 ? movs[movs.length - 1] : null;

    const baseInicioVac =
      this.extraerPartesFechaDDMMAAAA(finiquitoActual?.fecha_solicitud_inicio) ??
      this.extraerPartesFechaDDMMAAAA(finiquitoActual?.fecha_inicio) ??
      this.extraerPartesFechaDDMMAAAA(primerMov?.fecha) ??
      this.extraerPartesFechaDDMMAAAA(ultimoMov?.fecha) ??
      this.extraerPartesFechaDDMMAAAA(periodo?.periodo_inicio) ??
      this.extraerPartesFechaDDMMAAAA(exp.ingreso) ?? {
        dia: 14,
        mes: 12,
        anio: 2026,
        dateUtc: new Date(Date.UTC(2026, 11, 14)),
      };

    const diasTomadosMov = movs.reduce((acc, m) => {
      const n = Number(m.tiempo_vacaciones ?? 0);
      return acc + (Number.isFinite(n) && n > 0 ? n : 0);
    }, 0);

    const diasPeriodo = Number(periodo?.total_dias_gozados ?? 0);
    const diasASumar = Math.max(
      this.diasVacacionesRequeridos,
      diasTomadosMov || diasPeriodo || this.diasVacacionesRequeridos
    );

    const fechaFin15Utc = new Date(
      baseInicioVac.dateUtc.getTime() + (diasASumar - 1) * 86400000
    );
    const partesTermino =
      this.extraerPartesFechaDDMMAAAA(finiquitoActual?.fecha_fin_15_dias) ?? {
        dia: fechaFin15Utc.getUTCDate(),
        mes: fechaFin15Utc.getUTCMonth() + 1,
        anio: fechaFin15Utc.getUTCFullYear(),
        dateUtc: fechaFin15Utc,
      };

    const paso = Math.max(0, numeroFiniquito - 1);
    const anioInicio = partesTermino.anio + paso;
    const anioFin = anioInicio + 1;

    return {
      fechaInicio: this.formatearConAnio(
        baseInicioVac.dia,
        baseInicioVac.mes,
        anioInicio
      ),
      fechaFin: this.formatearConAnio(
        partesTermino.dia,
        partesTermino.mes,
        anioFin
      ),
    };
  }

  private marcarPeriodoComoArchivado(
    fechaInicio: string,
    fechaFin: string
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
        finiquito_vacaciones: 'Archivado',
      };
    });

    if (periodosActualizados.length === 0) {
      periodosActualizados.push({
        periodo_inicio: fechaInicio,
        periodo_fin: fechaFin,
        dias_disponibles: this.totalDiasDisponiblesGeneral(),
        total_dias_gozados: this.totalDiasGozadosGeneral(),
        finiquito_vacaciones: 'Archivado',
        movimientos: [],
      });
    }

    this.expediente.set({
      ...expActual,
      periodos: periodosActualizados,
    });
  }

  private normalizarPeriodos(periodos?: PeriodoVacacionExpediente[]): PeriodoVacacionExpediente[] {
    if (!Array.isArray(periodos)) return [];
    return periodos.map((p) => ({
      ...p,
      periodo_inicio: this.formatearFechaDDMMAAAA(p.periodo_inicio),
      periodo_fin: this.formatearFechaDDMMAAAA(p.periodo_fin),
      finiquito_vacaciones: p.finiquito_vacaciones || 'Pendiente',
      movimientos: Array.isArray(p.movimientos)
        ? p.movimientos.map((m) => ({
            ...m,
            fecha: this.formatearFechaDDMMAAAA(m.fecha),
          }))
        : [],
    }));
  }

  private mapearEmpleadoAExpediente(
    emp: EmpleadoListadoItem,
    base?: Partial<ExpedienteEmpleado>
  ): ExpedienteEmpleado {
    const empleadoId = emp.empleado_id ?? emp.id ?? base?.empleado_id;
    const codigoEmp = String(emp.codigo_empleado ?? base?.codigo_empleado ?? '').trim();
    const nombre =
      emp.nombre_completo ||
      emp.nombre ||
      emp.nombre_empleados ||
      base?.nombre ||
      codigoEmp ||
      'Colaborador';

    const ingresoRaw = emp.fecha_ingreso || emp.ingreso || base?.ingreso || '—';
    const egresoRaw = emp.fecha_egreso ?? emp.egreso ?? base?.egreso ?? '—';

    return {
      empleado_id: empleadoId,
      codigo_empleado: codigoEmp,
      nombre,
      puesto: emp.puesto || emp.cargo || base?.puesto || 'Cargo no asignado',
      sucursal: emp.lugar || emp.sucursal || base?.sucursal || 'Sede no asignada',
      ingreso: this.formatearFechaDDMMAAAA(ingresoRaw),
      egreso: egresoRaw ? this.formatearFechaDDMMAAAA(egresoRaw) : '—',
      periodos: this.normalizarPeriodos(
        Array.isArray(emp.periodos) ? emp.periodos : (base?.periodos ?? [])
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
      .get<EmpleadoListadoItem[] | { data?: EmpleadoListadoItem[]; empleados?: EmpleadoListadoItem[] }>(
        `${this.apiUrl}/empleados`
      )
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
            (item) => String(item.codigo_empleado ?? '').trim().toLowerCase() === codigoNorm
          );

          if (!encontrado) {
            this.expediente.set(fallbackPorCodigo);
            this.periodoActivoIndex.set(0);
            this.cargando.set(false);
            this.errorMensaje.set(`No se encontró ningún empleado con el código "${codigoLimpio}".`);
            return;
          }

          const baseExp = this.mapearEmpleadoAExpediente(encontrado, fallbackPorCodigo);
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

                const ingresoFinal = detalle?.ingreso || baseExp.ingreso;
                const egresoFinal = detalle?.egreso ?? baseExp.egreso;

                this.expediente.set({
                  ...baseExp,
                  ...(detalle && typeof detalle === 'object' ? detalle : {}),
                  empleado_id: detalle?.empleado_id ?? baseExp.empleado_id,
                  codigo_empleado: detalle?.codigo_empleado ?? baseExp.codigo_empleado,
                  nombre: detalle?.nombre || baseExp.nombre,
                  puesto: detalle?.puesto || baseExp.puesto,
                  sucursal: detalle?.sucursal || baseExp.sucursal,
                  ingreso: this.formatearFechaDDMMAAAA(ingresoFinal),
                  egreso: egresoFinal ? this.formatearFechaDDMMAAAA(egresoFinal) : '—',
                  periodos: this.normalizarPeriodos(
                    Array.isArray(detalle?.periodos)
                      ? detalle.periodos
                      : baseExp.periodos
                  ),
                });
                this.periodoActivoIndex.set(0);
                this.cargando.set(false);
              },
              error: () => {
                this.expediente.set(baseExp);
                this.periodoActivoIndex.set(0);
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

    const u = this.usuario();

    const fallbackExpediente: ExpedienteEmpleado = {
      empleado_id: u?.empleado_id,
      codigo_empleado: u?.codigo_empleado,
      nombre: u?.nombre_completo || u?.codigo_empleado || 'Colaborador',
      puesto: u?.puesto || 'Cargo no asignado',
      sucursal: u?.lugar || 'Sede no asignada',
      ingreso: '—',
      egreso: '—',
      periodos: []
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
          const data = (res as { data?: ExpedienteEmpleado })?.data ?? (res as ExpedienteEmpleado);
          if (data && data.nombre) {
            const ingresoFinal = data.ingreso || fallbackExpediente.ingreso;
            const egresoFinal = data.egreso ?? fallbackExpediente.egreso;

            this.expediente.set({
              ...fallbackExpediente,
              ...data,
              ingreso: this.formatearFechaDDMMAAAA(ingresoFinal),
              egreso: egresoFinal ? this.formatearFechaDDMMAAAA(egresoFinal) : '—',
              periodos: this.normalizarPeriodos(
                Array.isArray(data.periodos) ? data.periodos : []
              )
            });
            this.periodoActivoIndex.set(0);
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
        }
      });
  }

  seleccionarPeriodo(index: number): void {
    this.periodoActivoIndex.set(index);
  }

  private formatearFechaLargaEspanol(fecha?: Date): string {
    const d = fecha ?? new Date();
    const meses = [
      'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
      'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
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

  private descargarDocumentoFiniquito(
    exp: ExpedienteEmpleado,
    diasOtorgados: number,
    finiquitoActual?: FiniquitoGenerado | null,
    numeroFiniquito = 1
  ): void {
    const periodo = this.periodoSeleccionado();
    const { fechaInicio, fechaFin } = this.resolverRangoPorTermino15Dias(
      exp,
      periodo,
      finiquitoActual,
      numeroFiniquito
    );

    const fechaIngresoRaw = this.formatearFechaDDMMAAAA(exp.ingreso);
    const fechaIngreso = fechaIngresoRaw !== '—' ? fechaIngresoRaw : fechaInicio;
    const fechaFirmaLarga = this.formatearFechaLargaEspanol(new Date());

    const nombreEsc = this.escaparHtml(exp.nombre);
    const puestoEsc = this.escaparHtml(exp.puesto || 'Colaborador');
    const ubicacionEsc = this.escaparHtml(exp.sucursal || 'Oficinas Centrales');
    const ingresoEsc = this.escaparHtml(fechaIngreso);
    const inicioEsc = this.escaparHtml(fechaInicio);
    const finEsc = this.escaparHtml(fechaFin);
    const fechaFirmaEsc = this.escaparHtml(fechaFirmaLarga);
    const diasCalculados =
      Number(diasOtorgados) > 0
        ? Number(diasOtorgados)
        : Number(periodo?.total_dias_gozados) > 0
          ? Number(periodo?.total_dias_gozados)
          : this.diasVacacionesRequeridos;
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
    Y para usos legales que convengan a Fundación Fondo de Desarrollo Local de Guatemala, extiendo mi más amplio y eficaz finiquito, haciendo constar que son los días de vacaciones a los que tengo derecho en el período indicado, y que las mismas las he disfrutado y me han sido pagadas de acuerdo con la ley, no teniendo ninguna reclamación pendiente que hacer al respecto.
  </p>

  <p class="legal">
    Firmo el presente finiquito de vacaciones a mi entera satisfacción el día <strong>${fechaFirmaEsc}</strong>.
  </p>

  <div class="firma">
    <div>Atentamente,</div>
    <div class="linea-firma">F. ${nombreEsc}<br/><span style="font-weight:400;">${puestoEsc}</span></div>
  </div>

  <div class="lema">En todo amar y servir</div>
</body>
</html>`;

    const blob = new Blob(['\uFEFF' + htmlDoc], {
      type: 'application/msword;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const hoy = new Date();
    const fechaNombre = `${String(hoy.getDate()).padStart(2, '0')}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${hoy.getFullYear()}`;
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = `Finiquito de Vacaciones - ${exp.nombre} - ${fechaNombre}.doc`;
    document.body.appendChild(enlace);
    enlace.click();
    document.body.removeChild(enlace);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  generarFiniquito(exp: ExpedienteEmpleado, descontarDias = false): void {
    const diasAcumulados = this.diasAcumuladosEfectivos();

    if (!this.puedeGenerarFiniquito()) {
      this.errorMensaje.set(
        `Aún no cumples los ${this.diasVacacionesRequeridos} días de vacaciones requeridos (llevas ${diasAcumulados}).`
      );
      return;
    }

    const empleadoId = Number(exp.empleado_id ?? this.usuario()?.empleado_id);
    const periodo = this.periodoSeleccionado();
    const numeroFiniquito = this.obtenerSiguienteNumeroFiniquito(exp);
    const { fechaInicio, fechaFin } = this.resolverRangoPorTermino15Dias(
      exp,
      periodo,
      null,
      numeroFiniquito
    );

    this.generandoFiniquito.set(true);
    this.errorMensaje.set('');

    const finiquitoLocal: FiniquitoGenerado = {
      empleado_id: Number.isInteger(empleadoId) && empleadoId > 0 ? empleadoId : 0,
      codigo_empleado: exp.codigo_empleado || '',
      nombre_completo: exp.nombre,
      puesto: exp.puesto || 'Cargo no asignado',
      jefe_inmediato: '',
      lugar: exp.sucursal || 'Oficinas Centrales',
      fecha_ingreso: this.formatearFechaDDMMAAAA(exp.ingreso),
      fecha_egreso: exp.egreso ? this.formatearFechaDDMMAAAA(exp.egreso) : null,
      periodo_inicio: fechaInicio,
      periodo_fin: fechaFin,
      fecha_inicio: fechaInicio,
      fecha_fin: fechaFin,
      fecha_solicitud_inicio: fechaInicio,
      fecha_solicitud_fin: fechaFin,
      estado: 'Archivado',
      dias_vacaciones_disponibles: diasAcumulados,
      dias_vacaciones_requeridos: this.diasVacacionesRequeridos,
      dias_descontados: descontarDias ? this.diasVacacionesRequeridos : 0,
      fecha_generacion: this.formatearFechaLargaEspanol(new Date()),
      concepto: 'Finiquito de vacaciones (15 días)',
    };

    const finalizarConArchivado = (datosFiniquito: FiniquitoGenerado) => {
      this.marcarPeriodoComoArchivado(fechaInicio, fechaFin);
      this.finiquitoGenerado.set({
        ...datosFiniquito,
        estado: 'Archivado',
      });
      this.descargarDocumentoFiniquito(exp, diasAcumulados, datosFiniquito, numeroFiniquito);
      this.generandoFiniquito.set(false);
    };

    if (!Number.isInteger(empleadoId) || empleadoId <= 0) {
      finalizarConArchivado(finiquitoLocal);
      return;
    }

    this.http
      .post<{ message: string; finiquito: FiniquitoGenerado }>(
        `${this.apiUrl}/empleados/${empleadoId}/finiquito`,
        { descontar_dias: descontarDias, numero_finiquito: numeroFiniquito }
      )
      .subscribe({
        next: (res) => {
          const combinado: FiniquitoGenerado = {
            ...finiquitoLocal,
            ...(res?.finiquito ?? {}),
            periodo_inicio: fechaInicio,
            periodo_fin: fechaFin,
            fecha_inicio: fechaInicio,
            fecha_fin: fechaFin,
            fecha_solicitud_inicio: fechaInicio,
            fecha_solicitud_fin: fechaFin,
            estado: 'Archivado',
          };
          finalizarConArchivado(combinado);
        },
        error: () => {
          finalizarConArchivado(finiquitoLocal);
        }
      });
  }

  cerrarFiniquito(): void {
    this.finiquitoGenerado.set(null);
  }
}