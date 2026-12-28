import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  OnInit,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { AuthService, type UsuarioSesion } from '../../core/services/auth.services';
import {
  obtenerCandidatosQr,
  resolverQrAbsoluto,
  resolverQrPrincipal,
} from '../../utils/qr-firmas.util';

interface DetalleAusenciaFila {
  fecha_ausencia: string;
  horario_ausencia: string;
  cantidad_solicitada: number;
  unidad_tiempo: 'días' | 'horas';
  dias_horas_solicitadas: string;
  tipo_permiso: string;
  motivo: string;
}

interface EvidenciaAdjunta {
  nombre: string;
  tipo: string;
  tamanoKb: number;
  dataUrl: string;
  esImagen: boolean;
}

interface PeriodoVacacionItem {
  id?: number | string;
  periodo_inicio?: string;
  periodo_fin?: string;
  fecha_inicio_periodo?: string;
  fecha_fin_periodo?: string;
  dias_disponibles?: number | string;
  total_dias_gozados?: number | string;
  finiquito_vacaciones?: string;
  estado_finiquito?: string;
}

interface EmpleadoApiItem {
  empleado_id?: number;
  id?: number;
  codigo_empleado?: string;
  nombre?: string;
  nombre_completo?: string;
  nombre_empleados?: string;
  nombre_empleado?: string;
  puesto?: string;
  cargo?: string;
  nombre_puesto?: string;
  puesto_trabajo?: string;
  sucursal?: string;
  lugar?: string;
  sede?: string;
  nombre_sucursal?: string;
  agencia?: string;
  jefe_inmediato?: string | null;
  nombre_jefe_inmediato?: string | null;
  jefe_nombre?: string | null;
  nombre_jefe?: string | null;
  jefeInmediato?: string | null;
  supervisor?: string | null;
  sucursal_jefe?: string | null;
  jefe?: EmpleadoApiItem | null;
  fecha_ingreso?: string | null;
  ingreso?: string | null;
  dias_disponibles_vacaciones?: number | string | null;
  vacaciones_disponibles?: number | string | null;
  dias_disponibles?: number | string | null;
  saldo_vacaciones?: number | string | null;
  periodos?: PeriodoVacacionItem[];
  historial_periodos?: PeriodoVacacionItem[];
  vacaciones?: PeriodoVacacionItem[] | Record<string, unknown>;
  registro_vacaciones?: PeriodoVacacionItem[];
  data?: EmpleadoApiItem;
  empleado?: EmpleadoApiItem;
  expediente?: EmpleadoApiItem;
  resumen?: EmpleadoApiItem;
}

const MOTIVOS_POR_TIPO_PERMISO: Record<string, string[]> = {
  Vacaciones: ['Asuntos personales', 'Enfermedad'],
  IGSS: [
    'Cita medica',
    'Farmacia',
    'Laboratorio',
    'Consulta por accidente',
    'Consulta por emergencia',
    'Suspensión por accidente',
    'Suspensión por maternidad',
    'Suspensión por enfermedad común',
  ],
  'Trabajo desde casa': [
    'Accidentes de transito',
    'Enfermedad',
    'Bloqueos',
    'Casos especiales (Detallar en observaciones)',
  ],
};

@Component({
  selector: 'app-solicitar-vacaciones',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './solicitarvacaciones.html',
  styleUrl: './solicitarvacaciones.css',
})
export class SolicitarVacacionesComponent implements OnInit, AfterViewInit {
  private readonly authService = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly cdr = inject(ChangeDetectorRef);

  @ViewChild('firmaCanvas') firmaCanvasRef?: ElementRef<HTMLCanvasElement>;
  @ViewChild('firmaJefeCanvas') firmaJefeCanvasRef?: ElementRef<HTMLCanvasElement>;

  private readonly apiUrl = 'http://localhost:3000/api';
  private readonly limiteDiasPeriodo = 15;
  readonly usuario = this.authService.usuarioActual;

  readonly opcionesHorarioLista: string[] = [
    'Jornada completa (07:00 - 16:00)',
    'Media jornada mañana (07:00 - 12:00)',
    'Media jornada tarde (12:00 - 16:00)',
    '07:00 - 09:00',
    '07:00 - 12:00',
    '08:00 - 12:00',
    '12:00 - 14:00',
    '14:00 - 16:00',
  ];

  readonly opcionesTipoPermisoLista: string[] = Object.keys(MOTIVOS_POR_TIPO_PERMISO);

  nombreColaborador = '';
  codigoEmpleadoActual = '';
  fechaActual = this.obtenerFechaHoyISO();
  fechaActualFormateada = this.formatearFechaDDMMAAAA(this.fechaActual);

  readonly sucursalSignal = signal<string>('');
  readonly cargoSignal = signal<string>('');
  readonly mensajeBloqueoPeriodo = signal<string>('');

  get sucursal(): string {
    return this.sucursalSignal();
  }
  set sucursal(valor: string) {
    this.sucursalSignal.set(valor);
    this.actualizarQrsSegunPersonas(this.codigoEmpleadoActual, this.sucursalJefeInmediato);
  }

  get cargo(): string {
    return this.cargoSignal();
  }
  set cargo(valor: string) {
    this.cargoSignal.set(valor);
  }

  filas: DetalleAusenciaFila[] = [
    this.crearFilaVacia('Vacaciones', 'Asuntos personales'),
  ];

  modalidadHorario: 'trabajo_casa' | 'reposicion_tiempo' | '' = '';
  condicionSalario: 'con_goce' | 'sin_goce' | '' = '';
  tipoAviso: 'coordinacion_anticipada' | 'aviso_posterior' | '' = '';
  tipoMotivoEspecial: 'igss' | 'vacaciones' | '' = 'vacaciones';

  diasDisponiblesVacaciones: number | null = null;
  totalDiasGozadosPeriodoActual = 0;
  periodoActualEtiqueta = '';
  observaciones = '';

  evidenciaDescripcion = '';
  evidencias: EvidenciaAdjunta[] = [];

  firmaColaborador = '';
  tieneFirmaDigital = false;
  nombreJefeInmediato = '';
  sucursalJefeInmediato = '';
  firmaJefeInmediato = '';

  // 3.er QR (Vo. Bo. Lcda. Eva) exclusivo para Samy Josue Ruiz Monzón
  esColaboradorConTripleQr = false;
  nombreVoBoExtra = 'Eva Maritza Gómez Osorio de Aroche';
  qrVoBoExtraSrc = '';
  private candidatosQrVoBoExtra: string[] = [];
  private indiceQrVoBoExtra = 0;

  qrColaboradorSrc = '';
  qrJefeSrc = '';

  private candidatosQrColaborador: string[] = [];
  private indiceQrColaborador = 0;
  private candidatosQrJefe: string[] = [];
  private indiceQrJefe = 0;

  cargando = false;
  mensajeError = '';
  mensajeExito = '';

  private dibujando = false;
  private ctx: CanvasRenderingContext2D | null = null;
  private dibujandoJefe = false;
  private ctxJefe: CanvasRenderingContext2D | null = null;

  ngOnInit(): void {
    this.fechaActualFormateada = this.formatearFechaDDMMAAAA(this.fechaActual);
    this.cargarDatosColaborador();
    this.filas.forEach((fila, idx) => {
      this.alCambiarHorarioFila(idx, fila.horario_ausencia);
      this.sincronizarEstadoPorTipoPermiso(fila.tipo_permiso, fila.motivo);
    });
  }

  ngAfterViewInit(): void {
    setTimeout(() => {
      this.inicializarCanvasFirma();
      this.inicializarCanvasFirmaJefe();
    }, 0);
  }

  obtenerMotivosPorTipoPermiso(tipoPermiso?: string): string[] {
    const clave = (tipoPermiso ?? '').trim();
    return MOTIVOS_POR_TIPO_PERMISO[clave] ?? MOTIVOS_POR_TIPO_PERMISO['Vacaciones'];
  }

  formatearFechaDDMMAAAA(fecha?: string | Date | null): string {
    if (!fecha) return '';

    if (fecha instanceof Date) {
      if (Number.isNaN(fecha.getTime())) return '';
      const dia = String(fecha.getUTCDate()).padStart(2, '0');
      const mes = String(fecha.getUTCMonth() + 1).padStart(2, '0');
      const anio = fecha.getUTCFullYear();
      return `${dia}/${mes}/${anio}`;
    }

    const limpio = String(fecha).trim();
    const matchDDMMAAAA = limpio.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (matchDDMMAAAA) {
      const [, dia, mes, anio] = matchDDMMAAAA;
      return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`;
    }

    const matchISO = limpio.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (matchISO) {
      const [, anio, mes, dia] = matchISO;
      return `${dia}/${mes}/${anio}`;
    }

    return limpio;
  }

  parsearFechaDDMMAAAAaISO(fechaDDMMAAAA?: string | null): string {
    if (!fechaDDMMAAAA) return '';
    const limpio = String(fechaDDMMAAAA).trim();
    const partes = limpio.split('/');
    if (partes.length !== 3) return limpio;
    const [dia, mes, anio] = partes;
    if (!dia || !mes || !anio || anio.length !== 4) return limpio;
    return `${anio}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
  }

  obtenerFechaHoyDDMMAAAA(): string {
    return this.formatearFechaDDMMAAAA(this.obtenerFechaHoyISO());
  }

  establecerQrs(colaboradorSrc?: string | null, jefeSrc?: string | null): void {
    if (typeof colaboradorSrc === 'string') {
      this.qrColaboradorSrc = colaboradorSrc.trim();
    }
    if (typeof jefeSrc === 'string') {
      this.qrJefeSrc = jefeSrc.trim();
    }
    this.cdr.detectChanges();
  }

  private actualizarQrsSegunPersonas(
    codigoEmpleado?: string | number | null,
    sucursalJefe?: string | null
  ): void {
    const sucursalColab = this.sucursalSignal();
    const sucursalJefeFinal = sucursalJefe || this.sucursalJefeInmediato || sucursalColab;
    const codigoFinal = codigoEmpleado ?? this.codigoEmpleadoActual;

    this.candidatosQrColaborador = obtenerCandidatosQr({
      nombre: this.nombreColaborador,
      codigoEmpleado: codigoFinal,
      sucursal: sucursalColab,
    });
    this.indiceQrColaborador = 0;
    this.qrColaboradorSrc =
      this.candidatosQrColaborador[0] ??
      resolverQrPrincipal({
        nombre: this.nombreColaborador,
        codigoEmpleado: codigoFinal,
        sucursal: sucursalColab,
      });

    if (!this.nombreJefeInmediato.trim()) {
      this.candidatosQrJefe = [];
      this.indiceQrJefe = 0;
      this.qrJefeSrc = '';
    } else {
      const candidatosJefeSucursal = obtenerCandidatosQr({
        nombre: this.nombreJefeInmediato,
        sucursal: sucursalJefeFinal,
      });
      const candidatosJefeCentral = obtenerCandidatosQr({
        nombre: this.nombreJefeInmediato,
        sucursal: 'QR Oficina Central',
      });
      const candidatosJefeGlobal = obtenerCandidatosQr({
        nombre: this.nombreJefeInmediato,
      });

      this.candidatosQrJefe = Array.from(
        new Set([
          ...candidatosJefeSucursal,
          ...candidatosJefeCentral,
          ...candidatosJefeGlobal,
        ])
      );
      this.indiceQrJefe = 0;
      this.qrJefeSrc = this.candidatosQrJefe[0] ?? '';
    }

    const codigoLimpio = String(codigoFinal ?? '').trim();
    const nombreLimpio = this.nombreColaborador.toLowerCase();
    this.esColaboradorConTripleQr =
      codigoLimpio === '413' ||
      (nombreLimpio.includes('samy') && nombreLimpio.includes('ruiz'));

    if (this.esColaboradorConTripleQr) {
      this.candidatosQrVoBoExtra = Array.from(
        new Set([
          ...obtenerCandidatosQr({
            nombre: this.nombreVoBoExtra,
            sucursal: 'QR Oficina Central',
          }),
          ...obtenerCandidatosQr({
            nombre: 'Eva',
            sucursal: sucursalColab,
          }),
        ])
      );
      this.indiceQrVoBoExtra = 0;
      this.qrVoBoExtraSrc = this.candidatosQrVoBoExtra[0] ?? '';
    } else {
      this.candidatosQrVoBoExtra = [];
      this.indiceQrVoBoExtra = 0;
      this.qrVoBoExtraSrc = '';
    }

    this.cdr.detectChanges();
  }

  onErrorQrColaborador(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    this.indiceQrColaborador += 1;
    if (this.indiceQrColaborador < this.candidatosQrColaborador.length) {
      if (img) img.style.display = '';
      this.qrColaboradorSrc = this.candidatosQrColaborador[this.indiceQrColaborador];
      this.cdr.detectChanges();
      return;
    }
    this.qrColaboradorSrc = '';
    if (img) img.style.display = 'none';
    this.cdr.detectChanges();
  }

  onErrorQrJefe(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    this.indiceQrJefe += 1;
    if (this.indiceQrJefe < this.candidatosQrJefe.length) {
      if (img) img.style.display = '';
      this.qrJefeSrc = this.candidatosQrJefe[this.indiceQrJefe];
      this.cdr.detectChanges();
      return;
    }
    this.qrJefeSrc = '';
    if (img) img.style.display = 'none';
    this.cdr.detectChanges();
  }

  onErrorQrVoBoExtra(event: Event): void {
    const img = event.target as HTMLImageElement | null;
    this.indiceQrVoBoExtra += 1;
    if (this.indiceQrVoBoExtra < this.candidatosQrVoBoExtra.length) {
      if (img) img.style.display = '';
      this.qrVoBoExtraSrc = this.candidatosQrVoBoExtra[this.indiceQrVoBoExtra];
      this.cdr.detectChanges();
      return;
    }
    this.qrVoBoExtraSrc = '';
    if (img) img.style.display = 'none';
    this.cdr.detectChanges();
  }

  construirPayloadFirmas() {
    return {
      colaborador: {
        nombre: this.nombreColaborador,
        sucursal: this.sucursalSignal(),
        firma_imagen: this.firmaColaborador || null,
        qr_ruta: this.qrColaboradorSrc || null,
        qr_url: resolverQrAbsoluto(this.qrColaboradorSrc) || null,
      },
      vo_bo_extra: this.esColaboradorConTripleQr
        ? {
            nombre: this.nombreVoBoExtra,
            qr_ruta: this.qrVoBoExtraSrc || null,
            qr_url: resolverQrAbsoluto(this.qrVoBoExtraSrc) || null,
          }
        : null,
      jefe_inmediato: {
        nombre: this.nombreJefeInmediato,
        sucursal: this.sucursalJefeInmediato || this.sucursalSignal(),
        firma_imagen: this.firmaJefeInmediato || null,
        qr_ruta: this.qrJefeSrc || null,
        qr_url: resolverQrAbsoluto(this.qrJefeSrc) || null,
      },
    };
  }

  private formatearTextoCantidad(cantidad: number, unidad: 'días' | 'horas'): string {
    const valorSeguro = Math.max(0.5, Number(cantidad) || 1);
    const numTexto = String(valorSeguro);
    if (unidad === 'horas') {
      return `${numTexto} ${valorSeguro === 1 ? 'hora' : 'horas'}`;
    }
    return `${numTexto} ${valorSeguro === 1 ? 'día' : 'días'}`;
  }

  private obtenerCantidadYUnidadPorHorario(horario: string): {
    cantidad: number;
    unidad: 'días' | 'horas';
  } {
    switch (horario.trim()) {
      case 'Jornada completa (07:00 - 16:00)':
        return { cantidad: 1, unidad: 'días' };
      case 'Media jornada mañana (07:00 - 12:00)':
      case 'Media jornada tarde (12:00 - 16:00)':
        return { cantidad: 0.5, unidad: 'días' };
      case '07:00 - 09:00':
      case '12:00 - 14:00':
      case '14:00 - 16:00':
        return { cantidad: 2, unidad: 'horas' };
      case '07:00 - 12:00':
      case '08:00 - 12:00':
        return { cantidad: 4, unidad: 'horas' };
      default:
        return { cantidad: 1, unidad: 'días' };
    }
  }

  private crearFilaVacia(tipoPermiso = 'Vacaciones', motivo?: string): DetalleAusenciaFila {
    const horarioInicial = this.opcionesHorarioLista[0];
    const { cantidad, unidad } = this.obtenerCantidadYUnidadPorHorario(horarioInicial);
    const motivosDisponibles = this.obtenerMotivosPorTipoPermiso(tipoPermiso);
    const motivoInicial =
      motivo && motivosDisponibles.includes(motivo) ? motivo : motivosDisponibles[0];

    return {
      fecha_ausencia: '',
      horario_ausencia: horarioInicial,
      cantidad_solicitada: cantidad,
      unidad_tiempo: unidad,
      dias_horas_solicitadas: this.formatearTextoCantidad(cantidad, unidad),
      tipo_permiso: tipoPermiso,
      motivo: motivoInicial,
    };
  }

  agregarFila(): void {
    const tipoBase = this.filas[this.filas.length - 1]?.tipo_permiso || 'Vacaciones';
    this.filas.push(this.crearFilaVacia(tipoBase));
    this.evaluarLimitePeriodoActual();
    this.cdr.detectChanges();
  }

  eliminarFila(index: number): void {
    if (this.filas.length <= 1) return;
    this.filas.splice(index, 1);
    this.evaluarLimitePeriodoActual();
    this.cdr.detectChanges();
  }

  alCambiarHorarioFila(index: number, horarioSeleccionado?: string): void {
    const fila = this.filas[index];
    if (!fila) return;
    const horario = (horarioSeleccionado ?? fila.horario_ausencia ?? '').trim();
    const { cantidad, unidad } = this.obtenerCantidadYUnidadPorHorario(horario);
    fila.horario_ausencia = horario;
    fila.cantidad_solicitada = cantidad;
    fila.unidad_tiempo = unidad;
    fila.dias_horas_solicitadas = this.formatearTextoCantidad(cantidad, unidad);
    this.cdr.detectChanges();
  }

  ajustarCantidadFila(index: number, delta: number): void {
    const fila = this.filas[index];
    if (!fila) return;
    const paso = fila.unidad_tiempo === 'horas' ? 1 : 0.5;
    const cambio = delta > 0 ? paso : -paso;
    const nuevaCantidad = Math.max(
      0.5,
      Number(((Number(fila.cantidad_solicitada) || 0) + cambio).toFixed(2))
    );
    fila.cantidad_solicitada = nuevaCantidad;
    fila.dias_horas_solicitadas = this.formatearTextoCantidad(nuevaCantidad, fila.unidad_tiempo);
  }

  alCambiarCantidadDirecta(index: number, valor: unknown): void {
    const fila = this.filas[index];
    if (!fila) return;
    const num = Number(valor);
    const cantidadSegura = Number.isFinite(num) && num >= 0.5 ? num : 0.5;
    fila.cantidad_solicitada = cantidadSegura;
    fila.dias_horas_solicitadas = this.formatearTextoCantidad(cantidadSegura, fila.unidad_tiempo);
  }

  alCambiarUnidadFila(index: number, unidad: 'días' | 'horas'): void {
    const fila = this.filas[index];
    if (!fila) return;
    fila.unidad_tiempo = unidad;
    const cantidadSegura = Math.max(0.5, Number(fila.cantidad_solicitada) || 1);
    fila.cantidad_solicitada = cantidadSegura;
    fila.dias_horas_solicitadas = this.formatearTextoCantidad(cantidadSegura, unidad);
  }

  alCambiarTipoPermisoFila(index: number, tipoSeleccionado: string): void {
    const fila = this.filas[index];
    if (!fila) return;
    fila.tipo_permiso = tipoSeleccionado;
    const motivosDisponibles = this.obtenerMotivosPorTipoPermiso(tipoSeleccionado);
    if (!motivosDisponibles.includes(fila.motivo)) {
      fila.motivo = motivosDisponibles[0] ?? '';
    }
    this.sincronizarEstadoPorTipoPermiso(tipoSeleccionado, fila.motivo);
    this.evaluarLimitePeriodoActual();
    this.cdr.detectChanges();
  }

  alCambiarMotivoFila(index: number, valorSeleccionado: string): void {
    const fila = this.filas[index];
    if (!fila) return;
    fila.motivo = valorSeleccionado;
    this.sincronizarEstadoPorTipoPermiso(fila.tipo_permiso, valorSeleccionado);
  }

  private sincronizarEstadoPorTipoPermiso(tipoPermiso: string, motivo: string): void {
    if (tipoPermiso === 'Vacaciones') {
      this.tipoMotivoEspecial = 'vacaciones';
    } else if (tipoPermiso === 'IGSS') {
      this.tipoMotivoEspecial = 'igss';
    } else if (tipoPermiso === 'Trabajo desde casa') {
      this.modalidadHorario = 'trabajo_casa';
    }

    if (motivo === 'Con goce de salario') {
      this.condicionSalario = 'con_goce';
    } else if (motivo === 'Sin goce de salario') {
      this.condicionSalario = 'sin_goce';
    }
  }

  private periodoCumplio15Dias(): boolean {
    const gozados = Number(this.totalDiasGozadosPeriodoActual || 0);
    const disponibles =
      this.diasDisponiblesVacaciones !== null && this.diasDisponiblesVacaciones !== undefined
        ? Number(this.diasDisponiblesVacaciones)
        : this.limiteDiasPeriodo;
    return gozados >= this.limiteDiasPeriodo || disponibles <= 0;
  }

  private construirMensajeLimitePeriodo(): string {
    const rango = this.periodoActualEtiqueta || 'actual';
    return `Ya tienes tus ${this.limiteDiasPeriodo} días de vacaciones del período ${rango}. Tienes que esperar a que se genere el siguiente período para solicitar más vacaciones.`;
  }

  private evaluarLimitePeriodoActual(): void {
    const solicitaVacaciones = this.filas.some((f) => f.tipo_permiso === 'Vacaciones');
    if (solicitaVacaciones && this.periodoCumplio15Dias()) {
      const msg = this.construirMensajeLimitePeriodo();
      this.mensajeBloqueoPeriodo.set(msg);
      this.mensajeError = msg;
    } else {
      this.mensajeBloqueoPeriodo.set('');
      if (this.mensajeError === this.construirMensajeLimitePeriodo()) {
        this.mensajeError = '';
      }
    }
  }

  onSeleccionarEvidencias(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const archivos = input?.files;
    if (!archivos || archivos.length === 0) return;

    this.mensajeError = '';
    const maxBytes = 5 * 1024 * 1024;

    Array.from(archivos).forEach((archivo) => {
      if (archivo.size > maxBytes) {
        this.mensajeError = `El archivo "${archivo.name}" supera el límite de 5 MB.`;
        return;
      }

      const lector = new FileReader();
      lector.onload = () => {
        const resultado = typeof lector.result === 'string' ? lector.result : '';
        if (!resultado) return;

        const esImagen =
          archivo.type.startsWith('image/') ||
          /\.(png|jpe?g|gif|webp)$/i.test(archivo.name);

        const existe = this.evidencias.some(
          (item) =>
            item.nombre === archivo.name && item.tamanoKb === Math.round(archivo.size / 1024)
        );
        if (existe) return;

        this.evidencias.push({
          nombre: archivo.name,
          tipo: archivo.type || 'archivo',
          tamanoKb: Math.max(1, Math.round(archivo.size / 1024)),
          dataUrl: resultado,
          esImagen,
        });
        this.cdr.detectChanges();
      };
      lector.readAsDataURL(archivo);
    });

    if (input) input.value = '';
  }

  eliminarEvidencia(index: number): void {
    this.evidencias.splice(index, 1);
  }

  private prepararCanvas(
    canvas: HTMLCanvasElement,
    fallbackHeight: number
  ): CanvasRenderingContext2D | null {
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(rect.width || canvas.clientWidth || 320, 100);
    const height = Math.max(rect.height || canvas.clientHeight || fallbackHeight, 60);

    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);

    const context = canvas.getContext('2d');
    if (!context) return null;

    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.lineWidth = 2.2;
    context.strokeStyle = '#0f294a';
    return context;
  }

  private inicializarCanvasFirma(): void {
    const canvas = this.firmaCanvasRef?.nativeElement;
    if (!canvas) return;
    this.ctx = this.prepararCanvas(canvas, 95);
  }

  private obtenerCoordenadas(event: MouseEvent | TouchEvent): { x: number; y: number } {
    const canvas = this.firmaCanvasRef?.nativeElement;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if (event instanceof TouchEvent) {
      const touch = event.touches[0] ?? event.changedTouches[0];
      return {
        x: (touch?.clientX ?? rect.left) - rect.left,
        y: (touch?.clientY ?? rect.top) - rect.top,
      };
    }
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  iniciarTrazo(event: MouseEvent | TouchEvent): void {
    if (event instanceof TouchEvent) event.preventDefault();
    const canvas = this.firmaCanvasRef?.nativeElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    if (
      !this.ctx ||
      canvas.width === 0 ||
      canvas.height === 0 ||
      (rect.width > 0 && Math.abs(canvas.width - Math.round(rect.width * ratio)) > 2)
    ) {
      this.inicializarCanvasFirma();
    }
    if (!this.ctx) return;
    const { x, y } = this.obtenerCoordenadas(event);
    this.dibujando = true;
    this.ctx.beginPath();
    this.ctx.moveTo(x, y);
  }

  dibujarTrazo(event: MouseEvent | TouchEvent): void {
    if (!this.dibujando || !this.ctx) return;
    if (event instanceof TouchEvent) event.preventDefault();
    const { x, y } = this.obtenerCoordenadas(event);
    this.ctx.lineTo(x, y);
    this.ctx.stroke();
    this.ctx.beginPath();
    this.ctx.moveTo(x, y);
    this.tieneFirmaDigital = true;
  }

  finalizarTrazo(): void {
    if (!this.dibujando) return;
    this.dibujando = false;
    if (this.ctx) this.ctx.beginPath();
    const canvas = this.firmaCanvasRef?.nativeElement;
    if (canvas && this.tieneFirmaDigital) {
      this.firmaColaborador = canvas.toDataURL('image/png');
    }
  }

  limpiarFirma(): void {
    const canvas = this.firmaCanvasRef?.nativeElement;
    if (!canvas) return;
    this.ctx = this.prepararCanvas(canvas, 95);
    this.firmaColaborador = '';
    this.tieneFirmaDigital = false;
  }

  private inicializarCanvasFirmaJefe(): void {
    const canvas = this.firmaJefeCanvasRef?.nativeElement;
    if (!canvas) return;
    this.ctxJefe = this.prepararCanvas(canvas, 95);
  }

  private obtenerCoordenadasJefe(event: MouseEvent | TouchEvent): { x: number; y: number } {
    const canvas = this.firmaJefeCanvasRef?.nativeElement;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    if (event instanceof TouchEvent) {
      const touch = event.touches[0] ?? event.changedTouches[0];
      return {
        x: (touch?.clientX ?? rect.left) - rect.left,
        y: (touch?.clientY ?? rect.top) - rect.top,
      };
    }
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  iniciarTrazoJefe(event: MouseEvent | TouchEvent): void {
    if (event instanceof TouchEvent) event.preventDefault();
    const canvas = this.firmaJefeCanvasRef?.nativeElement;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    if (
      !this.ctxJefe ||
      canvas.width === 0 ||
      canvas.height === 0 ||
      (rect.width > 0 && Math.abs(canvas.width - Math.round(rect.width * ratio)) > 2)
    ) {
      this.inicializarCanvasFirmaJefe();
    }
    if (!this.ctxJefe) return;
    const { x, y } = this.obtenerCoordenadasJefe(event);
    this.dibujandoJefe = true;
    this.ctxJefe.beginPath();
    this.ctxJefe.moveTo(x, y);
  }

  dibujarTrazoJefe(event: MouseEvent | TouchEvent): void {
    if (!this.dibujandoJefe || !this.ctxJefe) return;
    if (event instanceof TouchEvent) event.preventDefault();
    const { x, y } = this.obtenerCoordenadasJefe(event);
    this.ctxJefe.lineTo(x, y);
    this.ctxJefe.stroke();
    this.ctxJefe.beginPath();
    this.ctxJefe.moveTo(x, y);
  }

  finalizarTrazoJefe(): void {
    if (!this.dibujandoJefe) return;
    this.dibujandoJefe = false;
    if (this.ctxJefe) this.ctxJefe.beginPath();
    const canvas = this.firmaJefeCanvasRef?.nativeElement;
    if (canvas) {
      this.firmaJefeInmediato = canvas.toDataURL('image/png');
    }
  }

  limpiarFirmaJefe(): void {
    const canvas = this.firmaJefeCanvasRef?.nativeElement;
    if (!canvas) return;
    this.ctxJefe = this.prepararCanvas(canvas, 95);
    this.firmaJefeInmediato = '';
  }

  private limpiarNombreJefe(nombre?: string | null): string {
    if (!nombre) return '';
    return String(nombre)
      .replace(/\s+de\s+alb[ií]zures\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private primerTexto(...valores: unknown[]): string | undefined {
    for (const val of valores) {
      if (typeof val === 'string' && val.trim().length > 0) return val.trim();
      if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    }
    return undefined;
  }

  private extraerSucursal(obj?: EmpleadoApiItem | null): string | undefined {
    if (!obj) return undefined;
    return this.primerTexto(
      obj.lugar,
      obj.sucursal,
      obj.sede,
      obj.nombre_sucursal,
      obj.agencia
    );
  }

  private extraerCargo(obj?: EmpleadoApiItem | null): string | undefined {
    if (!obj) return undefined;
    return this.primerTexto(obj.puesto, obj.cargo, obj.nombre_puesto, obj.puesto_trabajo);
  }

  private extraerNombre(obj?: EmpleadoApiItem | null): string | undefined {
    if (!obj) return undefined;
    return this.primerTexto(
      obj.nombre_completo,
      obj.nombre,
      obj.nombre_empleados,
      obj.nombre_empleado
    );
  }

  private parsearNumeroSeguro(valor: unknown): number | null {
    if (valor === undefined || valor === null || String(valor).trim() === '') return null;
    const num = Number(String(valor).replace(',', '.').trim());
    return Number.isFinite(num) ? num : null;
  }

  private seleccionarPeriodoRelevante(lista: unknown): PeriodoVacacionItem | null {
    if (!Array.isArray(lista) || lista.length === 0) return null;
    const periodos = lista.filter(
      (item): item is PeriodoVacacionItem => Boolean(item && typeof item === 'object')
    );
    if (periodos.length === 0) return null;
    const hoyIso = this.fechaActual;
    const vigente = periodos.find((p) => {
      const ini = String(p.periodo_inicio ?? p.fecha_inicio_periodo ?? '').slice(0, 10);
      const fin = String(p.periodo_fin ?? p.fecha_fin_periodo ?? '').slice(0, 10);
      return ini && fin && hoyIso >= ini && hoyIso < fin;
    });
    return vigente ?? periodos[periodos.length - 1];
  }

  private sincronizarDatosPeriodo(obj?: Record<string, unknown> | null): void {
    if (!obj || typeof obj !== 'object') return;
    const listasPosibles = [
      obj['periodos'],
      obj['historial_periodos'],
      obj['registro_vacaciones'],
      Array.isArray(obj['vacaciones']) ? obj['vacaciones'] : null,
    ];
    for (const lista of listasPosibles) {
      const periodo = this.seleccionarPeriodoRelevante(lista);
      if (periodo) {
        const iniFmt = this.formatearFechaDDMMAAAA(
          periodo.periodo_inicio ?? periodo.fecha_inicio_periodo
        );
        const finFmt = this.formatearFechaDDMMAAAA(
          periodo.periodo_fin ?? periodo.fecha_fin_periodo
        );
        if (iniFmt && finFmt) this.periodoActualEtiqueta = `${iniFmt} al ${finFmt}`;
        const gozados = this.parsearNumeroSeguro(periodo.total_dias_gozados) ?? 0;
        this.totalDiasGozadosPeriodoActual = gozados;
        const disp =
          this.parsearNumeroSeguro(periodo.dias_disponibles) ??
          Math.max(0, Number((this.limiteDiasPeriodo - gozados).toFixed(2)));
        this.diasDisponiblesVacaciones = Number(disp.toFixed(2));
        return;
      }
    }
    const candidatos: unknown[] = [
      obj['vacaciones_disponibles'],
      obj['dias_disponibles_vacaciones'],
      obj['dias_disponibles'],
      obj['saldo_vacaciones'],
    ];
    for (const cand of candidatos) {
      const num = this.parsearNumeroSeguro(cand);
      if (num !== null) {
        this.diasDisponiblesVacaciones = Number(num.toFixed(2));
        this.totalDiasGozadosPeriodoActual = Math.max(
          0,
          Number((this.limiteDiasPeriodo - this.diasDisponiblesVacaciones).toFixed(2))
        );
        return;
      }
    }
  }

  private aplicarDatosEmpleado(data?: EmpleadoApiItem | null): void {
    if (!data || typeof data !== 'object') return;
    const origen =
      (data.data && typeof data.data === 'object' ? data.data : null) ??
      (data.empleado && typeof data.empleado === 'object' ? data.empleado : null) ??
      (data.expediente && typeof data.expediente === 'object' ? data.expediente : null) ??
      data;

    const origenAny = origen as Record<string, unknown>;

    const codigoReal = this.primerTexto(origen.codigo_empleado, data.codigo_empleado);
    if (codigoReal) this.codigoEmpleadoActual = codigoReal;

    const nombreReal = this.extraerNombre(origen);
    if (nombreReal) this.nombreColaborador = nombreReal;

    const sucursalReal = this.extraerSucursal(origen);
    if (sucursalReal) this.sucursalSignal.set(sucursalReal);

    const cargoReal = this.extraerCargo(origen);
    if (cargoReal) this.cargoSignal.set(cargoReal);

    const jefeReal = this.primerTexto(
      origen.nombre_jefe_inmediato,
      origen.jefe_inmediato,
      origen.jefe_nombre,
      origen.nombre_jefe,
      origen.jefeInmediato,
      origen.supervisor,
      origenAny['jefe_directo'],
      this.extraerNombre(origen.jefe)
    );
    if (jefeReal) {
      this.nombreJefeInmediato = this.limpiarNombreJefe(jefeReal);
    }

    const jefeSucursal = this.primerTexto(
      origen.sucursal_jefe,
      this.extraerSucursal(origen.jefe)
    );
    if (jefeSucursal) this.sucursalJefeInmediato = jefeSucursal;

    this.sincronizarDatosPeriodo(origenAny);
    if (this.diasDisponiblesVacaciones === null) {
      this.sincronizarDatosPeriodo(data as Record<string, unknown>);
    }

    this.actualizarQrsSegunPersonas(this.codigoEmpleadoActual, jefeSucursal);
    this.evaluarLimitePeriodoActual();
    this.cdr.detectChanges();
  }

  private cargarDatosColaborador(): void {
    const u = this.usuario() as (UsuarioSesion & EmpleadoApiItem) | null;
    this.aplicarDatosEmpleado(u);
    if (!this.nombreColaborador) {
      this.nombreColaborador = this.primerTexto(u?.codigo_empleado) ?? '';
    }
    const empleadoId = u?.empleado_id ?? u?.id ?? '';
    const codigoEmpleado = u?.codigo_empleado ?? '';
    if (empleadoId || codigoEmpleado) {
      const query = `?empleado_id=${encodeURIComponent(String(empleadoId))}&codigo_empleado=${encodeURIComponent(String(codigoEmpleado))}`;
      this.http.get<EmpleadoApiItem>(`${this.apiUrl}/empleados/mi-expediente${query}`).subscribe({
        next: (res) => {
          this.aplicarDatosEmpleado(res);
          this.buscarEnListaEmpleados(codigoEmpleado, this.nombreColaborador);
        },
        error: () => this.buscarEnListaEmpleados(codigoEmpleado, this.nombreColaborador),
      });
    } else {
      this.buscarEnListaEmpleados('', this.nombreColaborador);
    }
  }

  private buscarEnListaEmpleados(codigo: string, nombre: string): void {
    this.http.get<any>(`${this.apiUrl}/empleados`).subscribe({
      next: (res) => {
        const lista: EmpleadoApiItem[] = Array.isArray(res)
          ? res
          : Array.isArray(res?.data)
            ? res.data
            : Array.isArray(res?.empleados)
              ? res.empleados
              : [];
        const codigoNorm = codigo.trim().toLowerCase();
        const nombreNorm = nombre.trim().toLowerCase();
        const encontrado = lista.find((emp) => {
          const codEmp = String(emp.codigo_empleado ?? '').trim().toLowerCase();
          const nomEmp = (this.extraerNombre(emp) ?? '').toLowerCase();
          return (
            (codigoNorm.length > 0 && codEmp === codigoNorm) ||
            (nombreNorm.length > 0 && nomEmp === nombreNorm)
          );
        });
        if (encontrado) this.aplicarDatosEmpleado(encontrado);
      },
      error: () => {},
    });
  }

  private obtenerFechaHoyISO(): string {
    const hoy = new Date();
    const anio = hoy.getFullYear();
    const mes = String(hoy.getMonth() + 1).padStart(2, '0');
    const dia = String(hoy.getDate()).padStart(2, '0');
    return `${anio}-${mes}-${dia}`;
  }

  private diasDeAnticipacion(fechaAusenciaISO: string): number {
    const hoy = new Date(`${this.fechaActual}T00:00:00`);
    const fecha = new Date(`${fechaAusenciaISO}T00:00:00`);
    return Math.ceil((fecha.getTime() - hoy.getTime()) / (1000 * 60 * 60 * 24));
  }

  enviarSolicitud(): void {
    this.mensajeError = '';
    this.mensajeExito = '';

    const filasValidas = this.filas.filter((f) => f.fecha_ausencia.trim().length > 0);
    if (filasValidas.length === 0) {
      this.mensajeError = 'Debes indicar al menos una fecha de ausencia.';
      return;
    }

    const solicitaVacaciones = filasValidas.some((f) => f.tipo_permiso === 'Vacaciones');
    if (solicitaVacaciones && this.periodoCumplio15Dias()) {
      this.mensajeError = this.construirMensajeLimitePeriodo();
      this.mensajeBloqueoPeriodo.set(this.mensajeError);
      return;
    }

    const tieneAnticipacion = filasValidas.some(
      (f) => this.diasDeAnticipacion(f.fecha_ausencia) >= 1
    );
    const avisoFinal =
      this.tipoAviso || (tieneAnticipacion ? 'coordinacion_anticipada' : 'aviso_posterior');

    const u = this.usuario();
    const payload = {
      usuario_id: u?.id ?? null,
      empleado_id: u?.empleado_id ?? null,
      codigo_empleado: this.codigoEmpleadoActual || u?.codigo_empleado || null,
      nombre_colaborador: this.nombreColaborador,
      sucursal: this.sucursalSignal(),
      cargo: this.cargoSignal(),
      fecha_solicitud: this.fechaActual,
      modalidad_horario: this.modalidadHorario || null,
      condicion_salario: this.condicionSalario || null,
      tipo_aviso: avisoFinal,
      tipo_motivo_especial: this.tipoMotivoEspecial || null,
      observaciones: this.observaciones.trim() || null,
      evidencia_descripcion: this.evidenciaDescripcion.trim() || null,
      evidencias: this.evidencias,
      firma_colaborador: this.firmaColaborador || null,
      nombre_jefe_inmediato: this.nombreJefeInmediato || null,
      firma_jefe_inmediato: this.firmaJefeInmediato || null,
      firmas: this.construirPayloadFirmas(),
      detalles: filasValidas.map((f) => ({
        fecha_ausencia: f.fecha_ausencia,
        horario_ausencia: f.horario_ausencia,
        cantidad_solicitada: Number(f.cantidad_solicitada) || 1,
        unidad_tiempo: f.unidad_tiempo,
        dias_horas_solicitadas: f.dias_horas_solicitadas,
        tipo_permiso: f.tipo_permiso,
        motivo: f.motivo,
      })),
    };

    this.cargando = true;
    this.http.post<any>(`${this.apiUrl}/solicitudes`, payload).subscribe({
      next: (res) => {
        this.cargando = false;
        this.mensajeExito = res?.message || 'Solicitud de ausencia enviada correctamente.';
        this.cdr.detectChanges();
      },
      error: (err) => {
        this.cargando = false;
        this.mensajeError =
          err?.error?.message || 'No se pudo enviar la solicitud de ausencia.';
        this.cdr.detectChanges();
      },
    });
  }
}