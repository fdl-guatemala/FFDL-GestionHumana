import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import { AuthService } from '../../core/services/auth.services';

export interface SolicitudVacacionProceso {
  id: number | string;
  codigo_empleado?: string;
  empleado_id?: number | string;
  nombre_colaborador?: string;
  sucursal?: string;
  cargo?: string;
  fecha_solicitud: string;
  rango_o_fechas: string;
  dias_horas: string;
  motivo: string;
  jefe_inmediato?: string;
  etapa_actual?: 1 | 2 | 3 | 4;
  estado_jefe?: 'Pendiente' | 'Aprobado' | 'Rechazado';
  estado_evidencia?: 'Pendiente' | 'Enviada' | 'Aprobada';
  evidencia_aprobada?: boolean;
  estado_constancia?: string;
  estado_gh?: 'Pendiente' | 'Aprobado' | 'Rechazado';
  estado: 'Pendiente' | 'En revisión' | 'Aprobada' | 'Rechazada';
  observaciones?: string;
}

export interface PasoLineaTiempo {
  numero: number;
  titulo: string;
  subtitulo: string;
  mensaje: string;
  estadoPaso: 'completado' | 'actual' | 'pendiente' | 'rechazado';
}

@Component({
  selector: 'app-proceso-vacaciones',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './procesovacaciones.html',
  styleUrl: './procesovacaciones.css',
})
export class ProcesoVacacionesComponent implements OnInit {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly authService = inject(AuthService);

  private readonly apiUrl = 'http://localhost:3000/api';
  readonly usuario = this.authService.usuarioActual;

  readonly solicitudes = signal<SolicitudVacacionProceso[]>([]);
  readonly cargando = signal<boolean>(false);
  readonly procesandoAprobacion = signal<boolean>(false);
  readonly descargandoCarpeta = signal<boolean>(false);
  readonly generandoExcelMensual = signal<boolean>(false);
  readonly generandoReporteGeneral = signal<boolean>(false);
  readonly mostrarPanelEvidencia = signal<boolean>(false);
  readonly enviandoEvidencia = signal<boolean>(false);
  readonly errorMensaje = signal<string>('');
  readonly estadoFeedback = signal<string>('');
  readonly filtroEstado = signal<string>('TODAS');
  readonly busqueda = signal<string>('');
  readonly solicitudSeleccionada = signal<SolicitudVacacionProceso | null>(null);
  readonly mesControlMensual = signal<string>(this.obtenerMesActualStr());

  readonly esGestionHumana = computed(() => this.esUsuarioGestionHumana());

  observacionesAprobacion = '';
  firmaTextoAprobacion = '';

  evidenciaNombre = '';
  evidenciaUrl = '';
  evidenciaObservaciones = '';
  evidenciaArchivos: File[] = [];
  evidenciaArchivoNombre = '';
  evidenciaArchivoTipo = '';
  evidenciaBase64: string | null = null;
  sinEvidenciaAdjunta = false;

  private solicitudIdDesdeUrl: number | null = null;

  readonly solicitudesFiltradas = computed(() => {
    const estado = this.filtroEstado();
    const texto = this.busqueda().trim().toLowerCase();

    return this.solicitudes().filter((item) => {
      const coincideEstado = estado === 'TODAS' || item.estado === estado;
      const fechaSolFmt = this.formatearFechaDDMMAAAA(item.fecha_solicitud).toLowerCase();
      const rangoFmt = this.formatearRangoOFechasDDMMAAAA(item.rango_o_fechas).toLowerCase();

      const coincideTexto =
        !texto ||
        (item.motivo || '').toLowerCase().includes(texto) ||
        (item.rango_o_fechas || '').toLowerCase().includes(texto) ||
        rangoFmt.includes(texto) ||
        fechaSolFmt.includes(texto) ||
        (item.nombre_colaborador || '').toLowerCase().includes(texto) ||
        (item.estado || '').toLowerCase().includes(texto) ||
        String(item.id).toLowerCase().includes(texto);

      return coincideEstado && coincideTexto;
    });
  });

  readonly totalPendientes = computed(
    () =>
      this.solicitudes().filter(
        (s) => s.estado === 'Pendiente' || s.estado === 'En revisión'
      ).length
  );

  readonly totalAprobadas = computed(
    () => this.solicitudes().filter((s) => s.estado === 'Aprobada').length
  );

  readonly puedeEnviarEvidencia = computed(() => {
    const det = this.solicitudSeleccionada();
    if (!det) return false;
    if (det.estado === 'Aprobada' || det.estado === 'Rechazada') {
      return false;
    }
    return (
      det.estado_jefe === 'Aprobado' &&
      det.estado_evidencia !== 'Enviada' &&
      det.estado_evidencia !== 'Aprobada' &&
      !det.evidencia_aprobada
    );
  });

  readonly puedeAprobarJefe = computed(() => {
    const det = this.solicitudSeleccionada();
    if (!det) return false;
    if (
      det.estado === 'Aprobada' ||
      det.estado === 'Rechazada' ||
      det.estado_jefe === 'Aprobado'
    ) {
      return false;
    }
    return this.esJefeInmediatoDeSolicitud(det);
  });

  readonly puedeAprobarGestionHumana = computed(() => {
    const det = this.solicitudSeleccionada();
    if (!det) return false;
    if (
      det.estado === 'Aprobada' ||
      det.estado === 'Rechazada' ||
      det.estado_gh === 'Aprobado'
    ) {
      return false;
    }
    const evidenciaLista =
      det.estado_evidencia === 'Enviada' ||
      det.estado_evidencia === 'Aprobada' ||
      Boolean(det.evidencia_aprobada);
    return (
      this.esUsuarioGestionHumana() &&
      det.estado_jefe === 'Aprobado' &&
      evidenciaLista
    );
  });

  readonly pasosLineaTiempo = computed<PasoLineaTiempo[]>(() => {
    const det = this.solicitudSeleccionada();
    const u: any = this.usuario();

    const nombreEmpleado =
      det?.nombre_colaborador ||
      u?.nombre_completo ||
      u?.nombre ||
      u?.nombre_empleados ||
      u?.codigo_empleado ||
      'Colaborador';

    const nombreJefe =
      this.limpiarNombreJefe(
        det?.jefe_inmediato || u?.nombre_jefe_inmediato || u?.jefe_inmediato
      ) || 'su jefe inmediato';

    if (!det) {
      return [
        {
          numero: 1,
          titulo: 'Llenado de formulario',
          subtitulo: 'Registro inicial',
          mensaje: `${nombreEmpleado}, aquí verás la confirmación cuando llenes y envíes tu formulario.`,
          estadoPaso: 'pendiente',
        },
        {
          numero: 2,
          titulo: 'Jefe inmediato',
          subtitulo: 'Vo. Bo. y autorización',
          mensaje: `Tu solicitud será revisada por ${nombreJefe}.`,
          estadoPaso: 'pendiente',
        },
        {
          numero: 3,
          titulo: 'Evidencia del colaborador',
          subtitulo: 'Carga de soporte',
          mensaje: `Tras aprobar ${nombreJefe}, ${nombreEmpleado} enviará su evidencia si aplica.`,
          estadoPaso: 'pendiente',
        },
        {
          numero: 4,
          titulo: 'Gestión Humana',
          subtitulo: 'Validación final y registro',
          mensaje:
            'Gestión Humana validará la evidencia y los días disponibles para la aprobación final.',
          estadoPaso: 'pendiente',
        },
      ];
    }

    const jefeRechazado =
      det.estado_jefe === 'Rechazado' ||
      (det.estado === 'Rechazada' && det.estado_gh !== 'Rechazado');

    const jefeAprobado =
      !jefeRechazado &&
      (det.estado_jefe === 'Aprobado' || det.estado === 'Aprobada');

    const evidenciaAprobada =
      jefeAprobado &&
      (det.estado_evidencia === 'Aprobada' ||
        Boolean(det.evidencia_aprobada) ||
        det.estado === 'Aprobada');

    const evidenciaEnviada =
      jefeAprobado &&
      (evidenciaAprobada ||
        det.estado_evidencia === 'Enviada' ||
        det.etapa_actual === 4);

    const ghRechazado =
      det.estado_gh === 'Rechazado' ||
      (det.estado === 'Rechazada' && evidenciaEnviada);

    const ghAprobado = !ghRechazado && det.estado === 'Aprobada';

    const fechaSolFormateada = det.fecha_solicitud
      ? this.formatearFechaDDMMAAAA(det.fecha_solicitud)
      : 'recientemente';

    const paso1: PasoLineaTiempo = {
      numero: 1,
      titulo: 'Llenado de formulario',
      subtitulo: `Enviado el ${fechaSolFormateada}`,
      mensaje: `${nombreEmpleado} ha llenado el formulario y fue enviado a ${nombreJefe}.`,
      estadoPaso: 'completado',
    };

    const paso2: PasoLineaTiempo = jefeRechazado
      ? {
          numero: 2,
          titulo: 'Jefe inmediato',
          subtitulo: 'Solicitud no autorizada',
          mensaje: `${nombreJefe} ha rechazado la solicitud. Revisa las observaciones para más detalle.`,
          estadoPaso: 'rechazado',
        }
      : jefeAprobado
        ? {
            numero: 2,
            titulo: 'Jefe inmediato',
            subtitulo: 'Vo. Bo. aprobado',
            mensaje: `${nombreJefe} aprobó la solicitud y pasó al turno de evidencia de ${nombreEmpleado}.`,
            estadoPaso: 'completado',
          }
        : {
            numero: 2,
            titulo: 'Jefe inmediato',
            subtitulo: 'En espera de Vo. Bo.',
            mensaje: `La solicitud está en manos de ${nombreJefe} pendiente de revisión y visto bueno.`,
            estadoPaso: 'actual',
          };

    const paso3: PasoLineaTiempo = jefeRechazado
      ? {
          numero: 3,
          titulo: 'Evidencia del colaborador',
          subtitulo: 'Proceso detenido',
          mensaje: 'No aplica porque la solicitud fue rechazada por el jefe inmediato.',
          estadoPaso: 'pendiente',
        }
      : !jefeAprobado
        ? {
            numero: 3,
            titulo: 'Evidencia del colaborador',
            subtitulo: 'Pendiente',
            mensaje: `Se habilita después de que ${nombreJefe} apruebe la solicitud.`,
            estadoPaso: 'pendiente',
          }
        : evidenciaAprobada
          ? {
              numero: 3,
              titulo: 'Evidencia del colaborador',
              subtitulo: 'Evidencia aprobada',
              mensaje: `La evidencia de ${nombreEmpleado} fue aprobada y pasó a Gestión Humana.`,
              estadoPaso: 'completado',
            }
          : evidenciaEnviada
            ? {
                numero: 3,
                titulo: 'Evidencia del colaborador',
                subtitulo: 'Evidencia enviada',
                mensaje: `${nombreEmpleado} completó/envió su evidencia y pasó a Gestión Humana.`,
                estadoPaso: 'completado',
              }
            : {
                numero: 3,
                titulo: 'Evidencia del colaborador',
                subtitulo: 'Pendiente de evidencia',
                mensaje: `Turno de ${nombreEmpleado} para subir su evidencia (si aplica) antes de Gestión Humana.`,
                estadoPaso: 'actual',
              };

    const paso4: PasoLineaTiempo = jefeRechazado
      ? {
          numero: 4,
          titulo: 'Gestión Humana',
          subtitulo: 'Proceso detenido',
          mensaje: 'La solicitud no llegó a Gestión Humana debido a que fue rechazada antes.',
          estadoPaso: 'pendiente',
        }
      : ghRechazado
        ? {
            numero: 4,
            titulo: 'Gestión Humana',
            subtitulo: 'Observada / Rechazada',
            mensaje: `Gestión Humana ha rechazado la solicitud de ${nombreEmpleado}.`,
            estadoPaso: 'rechazado',
          }
        : ghAprobado
          ? {
              numero: 4,
              titulo: 'Gestión Humana',
              subtitulo: 'Aprobación final',
              mensaje: `¡Listo, ${nombreEmpleado}! Gestión Humana aprobó definitivamente y registró las vacaciones.`,
              estadoPaso: 'completado',
            }
          : evidenciaEnviada
            ? {
                numero: 4,
                titulo: 'Gestión Humana',
                subtitulo: 'En validación final',
                mensaje:
                  'Gestión Humana está revisando la evidencia y los días para dar la aprobación final.',
                estadoPaso: 'actual',
              }
            : {
                numero: 4,
                titulo: 'Gestión Humana',
                subtitulo: 'En espera de evidencia',
                mensaje: `En espera de que ${nombreEmpleado} envíe su evidencia para pasar a Gestión Humana.`,
                estadoPaso: 'pendiente',
              };

    return [paso1, paso2, paso3, paso4];
  });

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((params) => {
      const rawId = params.get('solicitudId') ?? params.get('id');
      const parsedId = Number(rawId);
      this.solicitudIdDesdeUrl =
        Number.isInteger(parsedId) && parsedId > 0 ? parsedId : null;

      if (this.solicitudIdDesdeUrl) {
        this.seleccionarPorIdSiExiste(this.solicitudIdDesdeUrl);
      }
    });

    this.cargarSolicitudes();
  }

  private obtenerMesActualStr(): string {
    const hoy = new Date();
    return `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
  }

  formatearFechaDDMMAAAA(fecha?: string | Date | null): string {
    if (!fecha) return '';

    if (fecha instanceof Date && !Number.isNaN(fecha.getTime())) {
      const dia = String(fecha.getUTCDate()).padStart(2, '0');
      const mes = String(fecha.getUTCMonth() + 1).padStart(2, '0');
      const anio = fecha.getUTCFullYear();
      return `${dia}/${mes}/${anio}`;
    }

    const texto = String(fecha).trim();
    if (!texto) return '';
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(texto)) return texto;

    const matchISO = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (matchISO) {
      const [, anio, mes, dia] = matchISO;
      return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`;
    }

    const partesBarra = texto.split('/');
    if (partesBarra.length === 3 && partesBarra[0].length === 4) {
      const [anio, mes, dia] = partesBarra;
      return `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`;
    }

    return texto;
  }

  formatearRangoOFechasDDMMAAAA(rango?: string | null): string {
    if (!rango) return '';
    const texto = String(rango).trim();
    if (!texto) return '';

    return texto
      .replace(
        /(\d{4})-(\d{2})-(\d{2})/g,
        (_match, anio: string, mes: string, dia: string) =>
          `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`
      )
      .replace(
        /(\d{4})\/(\d{2})\/(\d{2})/g,
        (_match, anio: string, mes: string, dia: string) =>
          `${dia.padStart(2, '0')}/${mes.padStart(2, '0')}/${anio}`
      );
  }

  private limpiarNombreJefe(nombre?: string | null): string {
    if (!nombre) return '';
    return String(nombre)
      .replace(/\s+de\s+alb[ií]zures\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  descargarExcelMensual(): void {
    if (!this.esUsuarioGestionHumana() || this.generandoExcelMensual()) {
      return;
    }

    const mes = (this.mesControlMensual() || this.obtenerMesActualStr()).trim();
    const u: any = this.usuario();
    const nombreUsuario = String(
      u?.nombre_completo ??
        u?.nombre ??
        u?.nombre_empleados ??
        u?.nombre_empleado ??
        u?.usuario ??
        ''
    );

    this.generandoExcelMensual.set(true);
    this.errorMensaje.set('');
    this.estadoFeedback.set('');

    const headers = new HttpHeaders({
      'x-user-nombre': nombreUsuario,
    });

    this.http
      .get(`${this.apiUrl}/vacaciones/reporte-mensual`, {
        params: { mes },
        headers,
        responseType: 'blob',
      })
      .subscribe({
        next: (blob: Blob) => {
          const url = window.URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          const partesMes = mes.split('-');
          const mesEtiqueta =
            partesMes.length === 2 ? `${partesMes[1]}-${partesMes[0]}` : mes;
          link.download = `Control_Vacaciones_${mesEtiqueta}.xlsx`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          window.URL.revokeObjectURL(url);

          this.generandoExcelMensual.set(false);
          this.estadoFeedback.set(
            `Excel mensual de control (${mesEtiqueta}) generado y descargado.`
          );
        },
        error: () => {
          this.generandoExcelMensual.set(false);
          this.errorMensaje.set(
            'No se pudo generar el Excel mensual de control de vacaciones.'
          );
        },
      });
  }

  descargarReporteGeneral(): void {
    if (!this.esUsuarioGestionHumana() || this.generandoReporteGeneral()) {
      return;
    }

    const u: any = this.usuario();
    const nombreUsuario = String(
      u?.nombre_completo ??
        u?.nombre ??
        u?.nombre_empleados ??
        u?.nombre_empleado ??
        u?.usuario ??
        ''
    );

    this.generandoReporteGeneral.set(true);
    this.errorMensaje.set('');
    this.estadoFeedback.set('');

    const headers = new HttpHeaders({
      'x-user-nombre': nombreUsuario,
    });

    const url = `${this.apiUrl}/solicitudes/reporte-general/zip`;

    this.http.get(url, { headers, responseType: 'blob' }).subscribe({
      next: (blob: Blob) => {
        const enlace = document.createElement('a');
        const objectUrl = URL.createObjectURL(blob);
        enlace.href = objectUrl;
        enlace.download = 'Reporte_General_Gestion_Humana.zip';
        document.body.appendChild(enlace);
        enlace.click();
        document.body.removeChild(enlace);
        URL.revokeObjectURL(objectUrl);

        this.generandoReporteGeneral.set(false);
        this.estadoFeedback.set(
          'Reporte general (.zip) descargado correctamente.'
        );
      },
      error: (err) => {
        console.error('Error al descargar reporte ZIP:', err);
        this.generandoReporteGeneral.set(false);
        this.errorMensaje.set(
          'No se pudo descargar el reporte general (.zip).'
        );
      },
    });
  }

  private normalizarTexto(valor: unknown): string {
    return String(valor ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  private resolverJefePorJerarquia(raw: any, nombreColab: string): string {
    const jefeBackend = this.limpiarNombreJefe(
      String(raw?.jefe_inmediato ?? raw?.nombre_jefe_inmediato ?? '').trim()
    );
    if (jefeBackend) return jefeBackend;

    const colabNorm = this.normalizarTexto(nombreColab);
    const codEmp = String(raw?.codigo_empleado ?? raw?.empleado_id ?? '').trim();

    if (colabNorm.includes('mildred')) {
      return 'Eva Maritza Gómez Osorio de Aroche';
    }
    if (
      codEmp === '410' ||
      (colabNorm.includes('eva') && colabNorm.includes('maritza'))
    ) {
      return 'Gloria Esperanza del Carmen Zarazúa Sesam';
    }
    return '';
  }

  private resolverMotivoAusencia(raw: any): string {
    const directos = [
      raw?.motivo,
      raw?.motivo_ausencia,
      raw?.motivoAusencia,
      raw?.razon,
      raw?.razon_ausencia,
      raw?.tipo_ausencia,
    ];

    for (const val of directos) {
      const limpio = String(val ?? '').trim();
      if (limpio) return limpio;
    }

    const listas = [raw?.detalle_ausencias, raw?.detalleAusencias, raw?.ausencias];
    for (const lista of listas) {
      if (Array.isArray(lista) && lista.length > 0) {
        const motivosFila = lista
          .map((item: any) =>
            typeof item === 'string'
              ? item.trim()
              : String(
                  item?.motivo ??
                    item?.motivo_ausencia ??
                    item?.motivoAusencia ??
                    item?.razon ??
                    ''
                ).trim()
          )
          .filter(Boolean);
        if (motivosFila.length > 0) {
          return Array.from(new Set(motivosFila)).join(' · ');
        }
      }
    }

    const obs = String(raw?.observaciones ?? '').trim();
    if (obs) return obs;

    return 'Vacaciones';
  }

  private esUsuarioGestionHumana(): boolean {
    const u: any = this.usuario();
    if (!u) return false;

    const candidatos = [
      u?.nombre_completo,
      u?.nombre,
      u?.nombre_empleados,
      u?.nombre_empleado,
      u?.usuario,
      u?.correo,
      u?.email,
    ]
      .map((v) => this.normalizarTexto(v))
      .filter((v) => v.length > 0);

    return candidatos.some((cand) => {
      const esIliana =
        cand.includes('iliana') &&
        (cand.includes('salazar') || cand.includes('albizures'));
      const esClaudia =
        cand.includes('claudia') &&
        (cand.includes('boror') || cand.includes('ticun'));
      return esIliana || esClaudia;
    });
  }

  private esJefeInmediatoDeSolicitud(
    det: SolicitudVacacionProceso | null
  ): boolean {
    if (!det) return false;
    const u: any = this.usuario();
    if (!u) return false;

    const jefeSolicitudNorm = this.normalizarTexto(det.jefe_inmediato ?? '');
    if (!jefeSolicitudNorm) return false;

    const candidatosUsuario = [
      u?.nombre_completo,
      u?.nombre,
      u?.nombre_empleados,
      u?.usuario,
      u?.codigo_empleado,
      u?.codigo,
    ]
      .map((v) => this.normalizarTexto(v))
      .filter((v) => v.length > 0);

    return candidatosUsuario.some(
      (cand) =>
        jefeSolicitudNorm === cand ||
        (cand.length >= 5 && jefeSolicitudNorm.includes(cand)) ||
        (jefeSolicitudNorm.length >= 5 && cand.includes(jefeSolicitudNorm))
    );
  }

  private perteneceAlUsuarioActual(item: SolicitudVacacionProceso): boolean {
    const u: any = this.usuario();
    if (!u) return true;

    const idsUsuario = new Set(
      [u?.empleado_id, u?.id]
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0)
    );

    const codigosUsuario = new Set(
      [u?.codigo_empleado, u?.codigo]
        .map((v) => this.normalizarTexto(v))
        .filter(Boolean)
    );

    const nombresUsuario = [
      u?.nombre_completo,
      u?.nombre,
      u?.nombre_empleados,
      u?.nombre_empleado,
    ]
      .map((v) => this.normalizarTexto(v))
      .filter(Boolean);

    if (
      idsUsuario.size === 0 &&
      codigosUsuario.size === 0 &&
      nombresUsuario.length === 0
    ) {
      return true;
    }

    const idItem = Number(item.empleado_id ?? 0);
    if (idItem > 0 && idsUsuario.has(idItem)) {
      return true;
    }

    const codigosItem = [item.codigo_empleado, item.empleado_id]
      .map((v) => this.normalizarTexto(v))
      .filter(Boolean);

    if (codigosItem.some((c) => codigosUsuario.has(c))) {
      return true;
    }

    const nombreItem = this.normalizarTexto(item.nombre_colaborador ?? '');
    if (nombreItem && nombresUsuario.length > 0) {
      const coincideNombre = nombresUsuario.some((nomU) => {
        if (
          nombreItem === nomU ||
          (nomU.length >= 4 && nombreItem.includes(nomU)) ||
          (nombreItem.length >= 4 && nomU.includes(nombreItem))
        ) {
          return true;
        }
        const partesU = nomU.split(' ').filter((p) => p.length >= 3);
        const partesI = new Set(
          nombreItem.split(' ').filter((p) => p.length >= 3)
        );
        if (partesU.length >= 2 && partesI.size >= 2) {
          const coincidencias = partesU.filter((p) => partesI.has(p)).length;
          return coincidencias >= 2;
        }
        return false;
      });
      if (coincideNombre) {
        return true;
      }
    }

    return false;
  }

  puedeAbrirCarpeta(item: SolicitudVacacionProceso): boolean {
    if (!item) return false;
    return this.esUsuarioGestionHumana() || this.perteneceAlUsuarioActual(item);
  }

  abrirCarpetaSolicitud(item: SolicitudVacacionProceso): void {
    const id = Number(item?.id ?? 0);
    if (!item || !id || this.descargandoCarpeta()) return;

    this.descargandoCarpeta.set(true);
    this.errorMensaje.set('');
    this.estadoFeedback.set('');

    this.http
      .get(`${this.apiUrl}/vacaciones/${id}/carpeta`, {
        responseType: 'blob',
      })
      .subscribe({
        next: (blob: Blob) => {
          const url = window.URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `Carpeta_Solicitud_${id}.zip`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          window.URL.revokeObjectURL(url);

          this.descargandoCarpeta.set(false);
          this.estadoFeedback.set(
            `Carpeta de la solicitud #${id} generada con la ficha llenada y la evidencia.`
          );
        },
        error: () => {
          this.descargandoCarpeta.set(false);
          this.errorMensaje.set(
            'No se pudo generar la carpeta con la ficha y la evidencia.'
          );
        },
      });
  }

  private normalizarItem(raw: any): SolicitudVacacionProceso {
    const lineaEtapa = String(
      raw?.linea_proceso?.etapa_actual ?? raw?.etapa_flujo ?? ''
    ).toUpperCase();

    const fechaSolicitudRaw = String(
      raw?.fecha_solicitud_dd_mm_aaaa ??
        raw?.fecha_solicitud ??
        raw?.fecha_disfrute ??
        ''
    ).trim();
    const fechaBase = this.formatearFechaDDMMAAAA(fechaSolicitudRaw);

    const rangoRaw = String(
      raw?.rango_o_fechas ??
        raw?.fecha_disfrute_dd_mm_aaaa ??
        raw?.fecha_disfrute ??
        ''
    ).trim();

    const rangoCalculado =
      rangoRaw ||
      (raw?.fecha_inicio && raw?.fecha_fin
        ? `${this.formatearFechaDDMMAAAA(raw.fecha_inicio)} - ${this.formatearFechaDDMMAAAA(raw.fecha_fin)}`
        : '');

    const idResuelto = raw?.id ?? raw?.solicitud_id;

    const estadoRaw = String(raw?.estado ?? '')
      .trim()
      .toLowerCase();
    const estadoJefeRaw = String(raw?.estado_jefe ?? '')
      .trim()
      .toLowerCase();
    const estadoGhRaw = String(raw?.estado_gh ?? '')
      .trim()
      .toLowerCase();
    const estadoEvidenciaRaw = String(raw?.estado_evidencia ?? '')
      .trim()
      .toLowerCase();

    const ghAprobadoReal =
      estadoGhRaw === 'aprobado' ||
      lineaEtapa === 'APROBADA' ||
      estadoRaw === 'aprobada';

    const jefeAprobadoReal =
      ghAprobadoReal ||
      estadoJefeRaw === 'aprobado' ||
      lineaEtapa === 'PENDIENTE_EVIDENCIA' ||
      lineaEtapa === 'PENDIENTE_GH' ||
      lineaEtapa === 'GESTION_HUMANA';

    const evidenciaAprobadaReal =
      jefeAprobadoReal &&
      (ghAprobadoReal ||
        estadoEvidenciaRaw === 'aprobada' ||
        Boolean(raw?.evidencia_aprobada));

    const evidenciaEnviadaReal =
      jefeAprobadoReal &&
      (evidenciaAprobadaReal ||
        estadoEvidenciaRaw === 'enviada' ||
        lineaEtapa === 'PENDIENTE_GH' ||
        lineaEtapa === 'GESTION_HUMANA');

    const estadoJefe: SolicitudVacacionProceso['estado_jefe'] =
      estadoJefeRaw === 'rechazado'
        ? 'Rechazado'
        : jefeAprobadoReal
          ? 'Aprobado'
          : 'Pendiente';

    const estadoEvidencia: SolicitudVacacionProceso['estado_evidencia'] =
      evidenciaAprobadaReal
        ? 'Aprobada'
        : evidenciaEnviadaReal
          ? 'Enviada'
          : 'Pendiente';

    const estadoGh: SolicitudVacacionProceso['estado_gh'] =
      estadoGhRaw === 'rechazado'
        ? 'Rechazado'
        : ghAprobadoReal
          ? 'Aprobado'
          : 'Pendiente';

    let estado: SolicitudVacacionProceso['estado'] = 'Pendiente';
    if (
      lineaEtapa === 'RECHAZADA' ||
      estadoRaw === 'rechazada' ||
      estadoRaw === 'rechazado' ||
      estadoJefe === 'Rechazado' ||
      estadoGh === 'Rechazado'
    ) {
      estado = 'Rechazada';
    } else if (ghAprobadoReal) {
      estado = 'Aprobada';
    } else if (jefeAprobadoReal) {
      estado = 'En revisión';
    }

    const nombreColaborador =
      raw?.nombre_colaborador ??
      raw?.nombre_completo ??
      raw?.nombre_solicitante ??
      raw?.nombre_empleados ??
      '';

    const motivoLimpio = this.resolverMotivoAusencia(raw);

    return {
      id: idResuelto,
      codigo_empleado:
        raw?.codigo_empleado ?? (raw?.empleado_id ? String(raw.empleado_id) : ''),
      empleado_id: raw?.empleado_id,
      nombre_colaborador: nombreColaborador,
      sucursal: raw?.sucursal ?? raw?.lugar ?? '',
      cargo: raw?.cargo ?? raw?.puesto ?? '',
      fecha_solicitud: fechaBase,
      rango_o_fechas: this.formatearRangoOFechasDDMMAAAA(rangoCalculado),
      dias_horas:
        raw?.dias_horas ??
        (raw?.dias_tomados !== undefined ? `${raw.dias_tomados} día(s)` : ''),
      motivo: motivoLimpio,
      jefe_inmediato: this.resolverJefePorJerarquia(raw, nombreColaborador),
      etapa_actual: ghAprobadoReal
        ? 4
        : evidenciaEnviadaReal
          ? 4
          : jefeAprobadoReal
            ? 3
            : 1,
      estado_jefe: estadoJefe,
      estado_evidencia: estadoEvidencia,
      evidencia_aprobada: evidenciaAprobadaReal,
      estado_constancia: raw?.estado_constancia ?? 'Pendiente',
      estado_gh: estadoGh,
      estado,
      observaciones: raw?.observaciones ?? '',
    };
  }

  private seleccionarPorIdSiExiste(id: number): void {
    const encontrada = this.solicitudes().find((s) => Number(s.id) === id);
    if (encontrada) {
      this.solicitudSeleccionada.set(encontrada);
    }

    this.http
      .get<any>(`${this.apiUrl}/vacaciones/${id}`)
      .pipe(catchError(() => of(null)))
      .subscribe((detalle) => {
        const raw = detalle?.data ?? detalle?.registro ?? detalle;
        if (raw && (raw.id !== undefined || raw.solicitud_id !== undefined)) {
          const item = this.normalizarItem({
            ...raw,
            id: raw.id ?? raw.solicitud_id ?? id,
          });
          if (
            !this.perteneceAlUsuarioActual(item) &&
            !this.esUsuarioGestionHumana()
          ) {
            return;
          }
          this.solicitudSeleccionada.set(item);
          this.solicitudes.update((prev) => {
            const existe = prev.some((s) => Number(s.id) === Number(item.id));
            return existe ? prev : [item, ...prev];
          });
        }
      });
  }

  cargarSolicitudes(): void {
    this.cargando.set(true);
    this.errorMensaje.set('');

    this.http
      .get<any>(`${this.apiUrl}/vacaciones`)
      .pipe(catchError(() => of([])))
      .subscribe({
        next: (res) => {
          const rawLista = Array.isArray(res)
            ? res
            : Array.isArray(res?.data)
              ? res.data
              : Array.isArray(res?.registros)
                ? res.registros
                : Array.isArray(res?.solicitudes)
                  ? res.solicitudes
                  : [];

          const esGh = this.esUsuarioGestionHumana();
          const lista: SolicitudVacacionProceso[] = rawLista
            .map((item: any) => this.normalizarItem(item))
            .filter((item: SolicitudVacacionProceso) =>
              esGh || this.perteneceAlUsuarioActual(item)
            );
          this.solicitudes.set(lista);

          if (this.solicitudIdDesdeUrl) {
            const match = lista.find(
              (s: SolicitudVacacionProceso) =>
                Number(s.id) === this.solicitudIdDesdeUrl
            );
            if (match) {
              this.solicitudSeleccionada.set(match);
            } else {
              this.seleccionarPorIdSiExiste(this.solicitudIdDesdeUrl);
            }
          } else if (lista.length > 0) {
            const actualSel = this.solicitudSeleccionada();
            const actualizadaSel = actualSel
              ? lista.find(
                  (item: SolicitudVacacionProceso) =>
                    Number(item.id) === Number(actualSel.id)
                )
              : undefined;
            this.solicitudSeleccionada.set(actualizadaSel ?? lista[0]);
          } else {
            this.solicitudSeleccionada.set(null);
          }

          this.cargando.set(false);
        },
        error: () => {
          this.cargando.set(false);
          this.errorMensaje.set(
            'No se pudieron cargar las solicitudes desde el servidor.'
          );
        },
      });
  }

  seleccionarSolicitud(item: SolicitudVacacionProceso): void {
    this.solicitudSeleccionada.set(item);
    this.mostrarPanelEvidencia.set(false);
    this.estadoFeedback.set('');
    this.errorMensaje.set('');

    const idNum = Number(item.id);
    if (Number.isInteger(idNum) && idNum > 0) {
      this.seleccionarPorIdSiExiste(idNum);
    }
  }

  alternarPanelEvidencia(): void {
    this.errorMensaje.set('');
    this.estadoFeedback.set('');
    this.mostrarPanelEvidencia.update((v) => !v);
  }

  aprobarEvidencia(): void {
    const actual = this.solicitudSeleccionada();
    const id = Number(actual?.id ?? 0);
    if (!actual || !id) return;

    this.errorMensaje.set('');
    this.estadoFeedback.set('');

    const actualizada: SolicitudVacacionProceso = {
      ...actual,
      estado_jefe: 'Aprobado',
      estado_evidencia: 'Aprobada',
      evidencia_aprobada: true,
      estado: actual.estado === 'Aprobada' ? 'Aprobada' : 'En revisión',
      etapa_actual: 4,
    };

    this.solicitudSeleccionada.set(actualizada);
    this.solicitudes.update((prev) =>
      prev.map((s) => (Number(s.id) === id ? actualizada : s))
    );
    this.estadoFeedback.set(
      'Evidencia marcada como aprobada para continuar con la validación.'
    );
  }

  onArchivoEvidenciaSeleccionado(event: Event): void {
    this.errorMensaje.set('');
    const input = event.target as HTMLInputElement;
    const files = input?.files ? Array.from(input.files).slice(0, 6) : [];
    if (files.length === 0) {
      this.evidenciaArchivos = [];
      this.evidenciaArchivoNombre = '';
      this.evidenciaArchivoTipo = '';
      this.evidenciaBase64 = null;
      return;
    }

    const maxBytes = 5 * 1024 * 1024;
    const archivoPesado = files.find((f) => f.size > maxBytes);
    if (archivoPesado) {
      input.value = '';
      this.evidenciaArchivos = [];
      this.evidenciaArchivoNombre = '';
      this.evidenciaArchivoTipo = '';
      this.evidenciaBase64 = null;
      this.errorMensaje.set(
        `El archivo "${archivoPesado.name}" supera el límite de 5 MB.`
      );
      return;
    }

    this.evidenciaArchivos = files;
    this.evidenciaArchivoNombre = files.map((f) => f.name).join(', ');
    this.evidenciaArchivoTipo = files[0].type || 'application/octet-stream';
    if (!this.evidenciaNombre.trim()) {
      this.evidenciaNombre = files[0].name;
    }

    const reader = new FileReader();
    reader.onload = () => {
      this.evidenciaBase64 =
        typeof reader.result === 'string' ? reader.result : null;
    };
    reader.onerror = () => {
      this.errorMensaje.set('No se pudo leer el documento seleccionado.');
    };
    reader.readAsDataURL(files[0]);
  }

  private limpiarFormularioEvidencia(): void {
    this.evidenciaNombre = '';
    this.evidenciaUrl = '';
    this.evidenciaObservaciones = '';
    this.evidenciaArchivos = [];
    this.evidenciaArchivoNombre = '';
    this.evidenciaArchivoTipo = '';
    this.evidenciaBase64 = null;
    this.sinEvidenciaAdjunta = false;
    this.mostrarPanelEvidencia.set(false);
  }

  enviarEvidenciaAGestionHumana(): void {
    const actual = this.solicitudSeleccionada();
    const id = Number(actual?.id ?? 0);
    if (!actual || !id || this.enviandoEvidencia()) return;

    const u: any = this.usuario();
    const remitente =
      u?.nombre_completo ||
      u?.nombre ||
      actual.nombre_colaborador ||
      'Colaborador';

    const usuarioId = Number(u?.id ?? u?.usuario_id ?? 0) || null;
    const obsTexto =
      this.evidenciaObservaciones.trim() ||
      this.evidenciaNombre.trim() ||
      this.evidenciaUrl.trim() ||
      '';

    this.enviandoEvidencia.set(true);
    this.errorMensaje.set('');
    this.estadoFeedback.set('');

    const peticion$ =
      this.evidenciaArchivos.length > 0
        ? (() => {
            const formData = new FormData();
            for (const archivo of this.evidenciaArchivos) {
              formData.append('evidencias', archivo, archivo.name);
            }
            if (obsTexto) {
              formData.append('observacion', obsTexto);
            }
            if (usuarioId) {
              formData.append('subido_por_usuario_id', String(usuarioId));
            }
            formData.append('enviado_por', remitente);
            return this.http.post<any>(
              `${this.apiUrl}/vacaciones/${id}/evidencias`,
              formData
            );
          })()
        : this.http.post<any>(`${this.apiUrl}/vacaciones/${id}/evidencias`, {
            evidencia_nombre: this.evidenciaNombre.trim() || null,
            evidencia_url: this.evidenciaUrl.trim() || null,
            evidencia_base64: this.evidenciaBase64 || null,
            sin_evidencia_adjunta: this.sinEvidenciaAdjunta,
            observacion: obsTexto || null,
            subido_por_usuario_id: usuarioId,
            enviado_por: remitente,
          });

    peticion$.subscribe({
      next: () => {
        this.enviandoEvidencia.set(false);
        this.limpiarFormularioEvidencia();

        const actualizada: SolicitudVacacionProceso = {
          ...actual,
          estado_evidencia: 'Enviada',
          etapa_actual: 4,
          estado: actual.estado === 'Aprobada' ? 'Aprobada' : 'En revisión',
        };

        this.solicitudSeleccionada.set(actualizada);
        this.solicitudes.update((prev) =>
          prev.map((s) => (Number(s.id) === id ? actualizada : s))
        );
        this.estadoFeedback.set(
          'Evidencia enviada a Gestión Humana correctamente.'
        );
        this.cargarSolicitudes();
      },
      error: (err) => {
        this.enviandoEvidencia.set(false);
        this.errorMensaje.set(
          err?.error?.message ||
            err?.error?.error ||
            'No se pudo enviar la evidencia a Gestión Humana.'
        );
      },
    });
  }

  aprobarComoJefeInmediato(): void {
    const actual = this.solicitudSeleccionada();
    const id = Number(actual?.id ?? 0);
    if (!actual || !id || this.procesandoAprobacion()) return;

    const u: any = this.usuario();
    const aprobador =
      this.firmaTextoAprobacion.trim() ||
      u?.nombre_completo ||
      u?.nombre ||
      'Jefe Inmediato';

    const obs = this.observacionesAprobacion.trim();

    this.procesandoAprobacion.set(true);
    this.errorMensaje.set('');
    this.estadoFeedback.set('');

    const payload = {
      accion: 'aprobar_jefe',
      estado: 'En revisión',
      estado_jefe: 'Aprobado',
      firma_jefe: aprobador,
      aprobado_por_jefe: aprobador,
      observaciones: obs || actual.observaciones || '',
    };

    this.http
      .put<any>(`${this.apiUrl}/vacaciones/${id}/aprobar`, payload)
      .pipe(
        catchError(() =>
          this.http.patch<any>(`${this.apiUrl}/vacaciones/${id}`, payload)
        )
      )
      .subscribe({
        next: () => {
          this.procesandoAprobacion.set(false);
          this.firmaTextoAprobacion = '';
          this.observacionesAprobacion = '';
          this.estadoFeedback.set(
            `Solicitud #${id} aprobada como Jefe Inmediato.`
          );
          this.cargarSolicitudes();
        },
        error: (err) => {
          this.procesandoAprobacion.set(false);
          this.errorMensaje.set(
            err?.error?.message ||
              err?.error?.error ||
              'No se pudo registrar la aprobación del Jefe Inmediato.'
          );
        },
      });
  }

  aprobarComoGestionHumana(): void {
    const actual = this.solicitudSeleccionada();
    const id = Number(actual?.id ?? 0);
    if (!actual || !id || this.procesandoAprobacion()) return;

    const u: any = this.usuario();
    const aprobador =
      this.firmaTextoAprobacion.trim() ||
      u?.nombre_completo ||
      u?.nombre ||
      'Gestión Humana';

    const obs = this.observacionesAprobacion.trim();

    this.procesandoAprobacion.set(true);
    this.errorMensaje.set('');
    this.estadoFeedback.set('');

    const payload = {
      accion: 'aprobar_gh',
      estado: 'Aprobada',
      estado_jefe: 'Aprobado',
      estado_evidencia:
        actual.estado_evidencia === 'Pendiente'
          ? 'Enviada'
          : actual.estado_evidencia,
      estado_gh: 'Aprobado',
      firma_gh: aprobador,
      aprobado_por_gh: aprobador,
      observaciones: obs || actual.observaciones || '',
    };

    this.http
      .put<any>(`${this.apiUrl}/vacaciones/${id}/aprobar`, payload)
      .pipe(
        catchError(() =>
          this.http.patch<any>(`${this.apiUrl}/vacaciones/${id}`, payload)
        )
      )
      .subscribe({
        next: () => {
          this.procesandoAprobacion.set(false);
          this.firmaTextoAprobacion = '';
          this.observacionesAprobacion = '';
          this.estadoFeedback.set(
            `Solicitud #${id} aprobada definitivamente por Gestión Humana.`
          );
          this.cargarSolicitudes();
        },
        error: (err) => {
          this.procesandoAprobacion.set(false);
          this.errorMensaje.set(
            err?.error?.message ||
              err?.error?.error ||
              'No se pudo registrar la aprobación de Gestión Humana.'
          );
        },
      });
  }
}