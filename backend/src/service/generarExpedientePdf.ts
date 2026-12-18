import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';

export interface DetalleAusenciaItem {
  fecha_ausencia?: string | Date | null;
  horario_ausencia?: string | null;
  cantidad_solicitada?: number | string | null;
  unidad_tiempo?: string | null;
  dias_horas_solicitadas?: string | null;
  motivo?: string | null;
  tipo_permiso?: string | null;
}

export interface ResumenAusencia {
  fechasConJornada: string;
  fechasSinJornada: string;
  fechasLista: string[];
  totalDias: number;
  totalDiasTexto: string;
}

export interface ExpedienteSolicitudInput {
  id: number | string;
  nombre_colaborador?: string;
  codigo_empleado?: string | number | null;
  codigo?: string | number | null;
  fecha_solicitud?: string;
  sucursal?: string;
  ubicacion?: string;
  cargo?: string;
  nombre_jefe_inmediato?: string;
  jefe_inmediato?: string;
  detalle_ausencias?: DetalleAusenciaItem[];
  dias_tomados?: number | string | null;
  diasTomados?: number | string | null;
  estado?: string | null;
  estado_constancia?: string | null;
  estadoConstancia?: string | null;
  constancia?: string | null;
  seleccion_x?: {
    modalidad_horario?: string;
    condicion_salario?: string;
    tipo_aviso?: string;
    motivo_especial?: string;
  };
  evidencia_descripcion?: string;
  evidencias?: Array<{
    nombre?: string;
    tipo?: string;
    dataUrl?: string;
  }>;
  dias_disponibles_vacaciones?: number | string | null;
  dias_disponibles?: number | string | null;
  diasDisponiblesVacaciones?: number | string | null;
  diasDisponibles?: number | string | null;
  saldo_vacaciones?: number | string | null;
  observaciones?: string;
  firma_colaborador?: string | null;
  firma_jefe_inmediato?: string | null;
  qr_colaborador?: string | null;
  qr_jefe_inmediato?: string | null;
}

export interface FiniquitoVacacionesInput {
  id?: number | string;
  nombre_colaborador: string;
  codigo_empleado?: string | number | null;
  puesto?: string;
  cargo?: string;
  lugar?: string;
  sucursal?: string;
  fecha_ingreso?: string | Date | null;
  fecha_egreso?: string | Date | null;
  periodo_inicio?: string | Date | null;
  periodo_fin?: string | Date | null;
  dias_obtenidos?: number | string | null;
  dias_gozados?: number | string | null;
  dias_disponibles?: number | string | null;
  monto_liquidacion?: number | string | null;
  jefe_inmediato?: string | null;
  responsable_rrhh?: string | null;
  observaciones?: string | null;
  qr_colaborador?: string | null;
  qr_responsable?: string | null;
}

function normalizarClave(texto?: string | number | null): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(lcda?\.?|licda?\.?|lic\.?|ing\.?|mgtr\.?|qr[-_\s]*)\b/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .trim();
}

function obtenerCarpetasQr(baseUploadsDir?: string): string[] {
  return [
    path.resolve(process.cwd(), 'src', 'assets', 'firmas-qr'),
    path.resolve(process.cwd(), 'assets', 'firmas-qr'),
    path.resolve(process.cwd(), 'public', 'firmas-qr'),
    path.resolve(process.cwd(), 'public'),
    path.resolve(process.cwd(), '..', 'frontend', 'public'),
    path.resolve(process.cwd(), 'uploads', 'firmas-qr'),
    baseUploadsDir ? path.resolve(baseUploadsDir, 'firmas-qr') : '',
    baseUploadsDir ? path.resolve(baseUploadsDir, '..', 'firmas-qr') : '',
  ].filter(Boolean);
}

/**
 * Busca el QR propio de una persona específica (por clave exacta o nombre de pila/completo)
 * evitando que se cruce con el QR de otra persona.
 */
function resolverQrFirmaBuffer(
  baseUploadsDir: string | undefined,
  candidatosTexto: Array<string | number | null | undefined>,
  dataUrlDirecto?: string | null
): Buffer | null {
  if (typeof dataUrlDirecto === 'string' && dataUrlDirecto.trim().length > 0) {
    const limpio = dataUrlDirecto.trim();
    if (limpio.includes(',')) {
      return Buffer.from(limpio.split(',')[1], 'base64');
    }
    const rutaRelativaPublic = path.resolve(
      process.cwd(),
      'public',
      limpio.replace(/^\/+/, '')
    );
    const rutaFrontendPublic = path.resolve(
      process.cwd(),
      '..',
      'frontend',
      'public',
      limpio.replace(/^\/+/, '')
    );
    if (fs.existsSync(limpio)) {
      return fs.readFileSync(limpio);
    }
    if (fs.existsSync(rutaRelativaPublic)) {
      return fs.readFileSync(rutaRelativaPublic);
    }
    if (fs.existsSync(rutaFrontendPublic)) {
      return fs.readFileSync(rutaFrontendPublic);
    }
  }

  const claves = candidatosTexto
    .map((c) => normalizarClave(c))
    .filter((k) => k.length > 0);

  if (claves.length === 0) return null;

  const extensiones = ['.png', '.jpg', '.jpeg', '.webp'];
  const carpetas = obtenerCarpetasQr(baseUploadsDir);

  for (const carpeta of carpetas) {
    if (!fs.existsSync(carpeta)) continue;

    for (const clave of claves) {
      const primerNombre = clave.split('-')[0];
      const variantes = Array.from(
        new Set([clave, primerNombre].filter((v) => v && v.length >= 2))
      );

      for (const variante of variantes) {
        for (const ext of extensiones) {
          const rutaExacta = path.join(carpeta, `qr-${variante}${ext}`);
          if (fs.existsSync(rutaExacta)) {
            return fs.readFileSync(rutaExacta);
          }
          const rutaSinPrefijo = path.join(carpeta, `${variante}${ext}`);
          if (fs.existsSync(rutaSinPrefijo)) {
            return fs.readFileSync(rutaSinPrefijo);
          }
        }
      }
    }

    try {
      const archivos = fs.readdirSync(carpeta);
      for (const archivo of archivos) {
        const parsed = path.parse(archivo);
        if (!extensiones.includes(parsed.ext.toLowerCase())) continue;

        const archivoNorm = normalizarClave(parsed.name);
        if (!archivoNorm) continue;

        const coincideEstricto = claves.some((clave) => {
          const primerNombre = clave.split('-')[0];
          return (
            archivoNorm === clave ||
            archivoNorm === `qr-${clave}` ||
            (primerNombre.length >= 3 &&
              (archivoNorm === primerNombre || archivoNorm === `qr-${primerNombre}`))
          );
        });

        if (coincideEstricto) {
          return fs.readFileSync(path.join(carpeta, archivo));
        }
      }
    } catch {
      // Ignora errores de lectura de carpeta
    }
  }

  return null;
}

function resolverRutaLogo(baseUploadsDir?: string): string | null {
  const candidatos = [
    path.resolve(process.cwd(), 'src', 'assets', 'ffdl.png'),
    path.resolve(process.cwd(), 'assets', 'ffdl.png'),
    path.resolve(process.cwd(), 'public', 'ffdl.png'),
    path.resolve(process.cwd(), '..', 'frontend', 'public', 'logoblanco.png'),
    path.resolve(process.cwd(), 'uploads', 'ffdl.png'),
    baseUploadsDir ? path.resolve(baseUploadsDir, 'ffdl.png') : '',
    baseUploadsDir ? path.resolve(baseUploadsDir, '..', 'ffdl.png') : '',
  ].filter(Boolean);

  for (const ruta of candidatos) {
    if (fs.existsSync(ruta)) {
      return ruta;
    }
  }
  return null;
}

function formatearFecha(valor?: string | Date | null): string {
  if (!valor) return '';

  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    const dia = String(valor.getDate()).padStart(2, '0');
    const mes = String(valor.getMonth() + 1).padStart(2, '0');
    const anio = valor.getFullYear();
    return `${dia}/${mes}/${anio}`;
  }

  const limpio = String(valor).trim();
  if (!limpio) return '';

  const ddMmYyyy = limpio.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddMmYyyy) {
    return `${ddMmYyyy[1].padStart(2, '0')}/${ddMmYyyy[2].padStart(2, '0')}/${ddMmYyyy[3]}`;
  }

  const iso = limpio.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return `${iso[3]}/${iso[2]}/${iso[1]}`;
  }

  return limpio;
}

function obtenerFechaHoy(): string {
  const ahora = new Date();
  const dia = String(ahora.getDate()).padStart(2, '0');
  const mes = String(ahora.getMonth() + 1).padStart(2, '0');
  const anio = ahora.getFullYear();
  return `${dia}/${mes}/${anio}`;
}

function obtenerDiasFila(fila: DetalleAusenciaItem): number {
  const cant = Number(fila.cantidad_solicitada);
  const horario = String(fila.horario_ausencia || '').toLowerCase();
  const diasHoras = String(fila.dias_horas_solicitadas || '').toLowerCase();
  const unidad = String(fila.unidad_tiempo || '').toLowerCase();

  const esMediaJornada =
    cant === 0.5 ||
    (unidad.includes('hora') && cant === 4) ||
    /media\s*jornada|medio\s*d[ií]a|0\.5|0,5|08:00\s*[-–a]\s*12:00|13:00\s*[-–a]\s*17:00/.test(
      horario
    ) ||
    /media\s*jornada|medio\s*d[ií]a|0\.5|0,5|4\s*horas/.test(diasHoras);

  if (esMediaJornada) {
    return 0.5;
  }

  if (!Number.isNaN(cant) && cant > 0) {
    return unidad.includes('hora') ? Number((cant / 8).toFixed(2)) : cant;
  }

  const matchNum = diasHoras.match(/(\d+(?:\.\d+)?)/);
  if (matchNum) {
    const val = Number(matchNum[1]);
    if (!Number.isNaN(val) && val > 0) {
      return diasHoras.includes('hora') ? Number((val / 8).toFixed(2)) : val;
    }
  }

  return 1;
}

function resolverDiasDisponibles(datos: ExpedienteSolicitudInput): {
  valorFormateado: string;
  etiquetaDias: string;
} {
  const raw = datos as Record<string, any>;
  const candidatos = [
    datos.dias_disponibles_vacaciones,
    datos.dias_disponibles,
    datos.diasDisponiblesVacaciones,
    datos.diasDisponibles,
    datos.saldo_vacaciones,
    raw.saldoVacaciones,
    raw.periodo?.dias_disponibles,
    raw.empleado?.dias_disponibles,
  ];

  for (const c of candidatos) {
    if (c === null || c === undefined || String(c).trim() === '') continue;
    const limpio = String(c).trim().replace(',', '.');
    const num = Number(limpio);
    if (!Number.isNaN(num) && Number.isFinite(num)) {
      const textoNum = Number.isInteger(num) ? num.toFixed(2) : String(num);
      return {
        valorFormateado: textoNum,
        etiquetaDias: `(${textoNum} días)`,
      };
    }
    return {
      valorFormateado: String(c).trim(),
      etiquetaDias: `(${String(c).trim()} días)`,
    };
  }

  return {
    valorFormateado: '—',
    etiquetaDias: '(— días)',
  };
}

function resolverDiasTomadosTexto(
  datos: ExpedienteSolicitudInput,
  resumen: ResumenAusencia
): string {
  const raw = datos as Record<string, any>;
  const candidatos = [
    datos.dias_tomados,
    datos.diasTomados,
    raw.total_dias,
    raw.totalDias,
  ];

  for (const c of candidatos) {
    if (c === null || c === undefined || String(c).trim() === '') continue;
    const limpio = String(c).trim().replace(',', '.');
    const num = Number(limpio);
    if (!Number.isNaN(num) && num > 0) {
      return Number.isInteger(num) ? String(num) : String(num);
    }
  }

  if (resumen.totalDias > 0) {
    return Number.isInteger(resumen.totalDias)
      ? String(resumen.totalDias)
      : resumen.totalDiasTexto;
  }

  return '0';
}

function limpiarObservaciones(obs?: string): string {
  if (!obs) return '';
  return String(obs)
    .replace(/\[FECHAS_DETALLE:[\s\S]*?\]/g, '')
    .replace(/^\]+|\]+$/g, '')
    .trim();
}

export function resolverFechasAusencia(
  detalles?: DetalleAusenciaItem[] | null,
  fechaRespaldo?: string | Date | null,
  diasRespaldo?: number | string | null
): ResumenAusencia {
  const items = Array.isArray(detalles) ? detalles : [];

  const procesados = items
    .map((fila) => {
      const fecha = formatearFecha(fila?.fecha_ausencia);
      if (!fecha) return null;

      const dias = obtenerDiasFila(fila);
      const horario = String(fila?.horario_ausencia || '').trim();
      const etiqueta =
        dias === 0.5 ? `${fecha} (${horario || '0.5 día'})` : fecha;

      return { fecha, etiqueta, dias };
    })
    .filter(
      (x): x is { fecha: string; etiqueta: string; dias: number } => x !== null
    );

  if (procesados.length > 0) {
    const fechasLista = procesados.map((p) => p.fecha);
    const suma = procesados.reduce((acc, cur) => acc + cur.dias, 0);
    const totalDias = Number(suma.toFixed(2));

    return {
      fechasConJornada: procesados.map((p) => p.etiqueta).join(', '),
      fechasSinJornada: fechasLista.join(', '),
      fechasLista,
      totalDias,
      totalDiasTexto: totalDias.toFixed(2),
    };
  }

  const fechaUnica = formatearFecha(fechaRespaldo) || '—';
  const diasNum = Number(diasRespaldo);
  const totalDias = !Number.isNaN(diasNum) && diasNum > 0 ? diasNum : 0;

  return {
    fechasConJornada: fechaUnica,
    fechasSinJornada: fechaUnica,
    fechasLista: fechaUnica !== '—' ? [fechaUnica] : [],
    totalDias,
    totalDiasTexto: totalDias.toFixed(2),
  };
}

export async function guardarPdfYEvidenciasEnCarpeta(
  baseUploadsDir: string,
  datos: ExpedienteSolicitudInput
): Promise<{ carpetaPath: string; pdfPath: string }> {
  const carpetaPath = path.join(baseUploadsDir, `Solicitud_${datos.id}`);
  fs.mkdirSync(carpetaPath, { recursive: true });

  const pdfPath = path.join(carpetaPath, `Ficha_Solicitud_${datos.id}.pdf`);

  if (Array.isArray(datos.evidencias)) {
    datos.evidencias.forEach((ev, idx) => {
      if (typeof ev?.dataUrl === 'string' && ev.dataUrl.includes(',')) {
        const base64Parte = ev.dataUrl.split(',')[1];
        const nombreLimpio = path.basename(
          ev.nombre || `Evidencia_${idx + 1}.bin`
        );
        fs.writeFileSync(
          path.join(carpetaPath, `Evidencia_${nombreLimpio}`),
          Buffer.from(base64Parte, 'base64')
        );
      }
    });
  }

  const raw = datos as Record<string, any>;
  const resumen = resolverFechasAusencia(
    datos.detalle_ausencias,
    datos.fecha_solicitud,
    datos.dias_disponibles_vacaciones
  );
  const diasTomadosTexto = resolverDiasTomadosTexto(datos, resumen);
  const estadoSolicitud =
    String(datos.estado ?? raw.estado_solicitud ?? 'Pendiente').trim() ||
    'Pendiente';
  const estadoConstancia =
    String(
      datos.estado_constancia ??
        datos.estadoConstancia ??
        datos.constancia ??
        raw.estadoConstancia ??
        'Pendiente'
    ).trim() || 'Pendiente';

  const nombreColaborador =
    String(datos.nombre_colaborador || '—').trim() || '—';
  const codigoColaborador =
    String(
      datos.codigo_empleado ??
        datos.codigo ??
        raw.codigoEmpleado ??
        raw.empleado?.codigo_empleado ??
        '—'
    ).trim() || '—';
  const ubicacionColaborador =
    String(
      datos.ubicacion ??
        datos.sucursal ??
        raw.empleado?.lugar ??
        raw.empleado?.ubicacion ??
        '—'
    ).trim() || '—';
  const jefeInmediato =
    String(
      datos.nombre_jefe_inmediato ??
        datos.jefe_inmediato ??
        raw.nombreJefeInmediato ??
        raw.empleado?.jefe_inmediato ??
        '—'
    ).trim() || '—';
  const fechaHoy =
    obtenerFechaHoy() || formatearFecha(datos.fecha_solicitud) || '—';

  const diasDisp = resolverDiasDisponibles(datos);
  const obsTexto = limpiarObservaciones(datos.observaciones);
  const logoPath = resolverRutaLogo(baseUploadsDir);

  const qrColaboradorBuf = resolverQrFirmaBuffer(
    baseUploadsDir,
    [nombreColaborador],
    datos.qr_colaborador
  );
  const qrJefeBuf = resolverQrFirmaBuffer(
    baseUploadsDir,
    [jefeInmediato],
    datos.qr_jefe_inmediato
  );

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 36, size: 'LETTER' });
    const stream = fs.createWriteStream(pdfPath);

    doc.pipe(stream);

    const yHeader = doc.y;
    let xTextoEncabezado = 36;

    if (logoPath) {
      doc.image(logoPath, 36, yHeader, {
        fit: [105, 58],
      });
      xTextoEncabezado = 152;
    }

    doc
      .fontSize(14)
      .fillColor('#0f294a')
      .font('Helvetica-Bold')
      .text(
        'FFDL DE GUATEMALA — FICHA DE SOLICITUD DE AUSENCIA',
        xTextoEncabezado,
        yHeader + 4,
        {
          width: doc.page.width - 36 - xTextoEncabezado,
          align: 'left',
        }
      );
    doc
      .fontSize(9)
      .fillColor('#6b7280')
      .font('Helvetica')
      .text(
        `Expediente / Solicitud #${datos.id}   |   Fecha de emisión: ${fechaHoy}`,
        xTextoEncabezado,
        doc.y + 3,
        {
          width: doc.page.width - 36 - xTextoEncabezado,
          align: 'left',
        }
      );

    doc.y = Math.max(doc.y, yHeader + 64);
    doc.moveDown(0.5);

    const tablaX = 36;
    const tablaW = doc.page.width - 72;
    const col1W = 105;
    const col2W = tablaW - col1W * 2 - 115;
    const col3W = 105;
    const col4W = tablaW - col1W - col2W - col3W;
    const rowH = 22;

    const filasInfo: Array<[string, string, string, string]> = [
      ['Colaborador:', nombreColaborador, 'Código:', codigoColaborador],
      ['Cargo:', datos.cargo || '—', 'Ubicación:', ubicacionColaborador],
      ['Jefe inmediato:', jefeInmediato, 'Fecha de hoy:', fechaHoy],
    ];

    let yTabla = doc.y;
    filasInfo.forEach(([etq1, val1, etq2, val2], idx) => {
      const bgEtq = '#f1f5f9';
      const bgVal = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
      const borde = '#cbd5e1';

      const celdas = [
        {
          x: tablaX,
          w: col1W,
          texto: etq1,
          bg: bgEtq,
          bold: true,
          color: '#0f294a',
        },
        {
          x: tablaX + col1W,
          w: col2W,
          texto: val1,
          bg: bgVal,
          bold: false,
          color: '#111827',
        },
        {
          x: tablaX + col1W + col2W,
          w: col3W,
          texto: etq2,
          bg: bgEtq,
          bold: true,
          color: '#0f294a',
        },
        {
          x: tablaX + col1W + col2W + col3W,
          w: col4W,
          texto: val2,
          bg: bgVal,
          bold: etq2 === 'Fecha de hoy:',
          color: '#111827',
        },
      ];

      celdas.forEach((c) => {
        doc.rect(c.x, yTabla, c.w, rowH).fillAndStroke(c.bg, borde);
        doc
          .font(c.bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(8.5)
          .fillColor(c.color)
          .text(c.texto, c.x + 6, yTabla + 6.5, {
            width: c.w - 12,
            lineBreak: false,
            ellipsis: true,
          });
      });

      yTabla += rowH;
    });

    doc.y = yTabla + 10;
    doc.fillColor('#111827').fontSize(10);

    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#0f294a')
      .text('Detalles de la solicitud:');
    doc.font('Helvetica').fontSize(9).fillColor('#111827');
    doc.moveDown(0.3);

    const filas =
      Array.isArray(datos.detalle_ausencias) &&
      datos.detalle_ausencias.length > 0
        ? datos.detalle_ausencias
        : [{}];

    filas.forEach((f, index) => {
      const fechaFmt = formatearFecha(f.fecha_ausencia) || '—';
      const cantidadTexto =
        f.dias_horas_solicitadas ||
        `${f.cantidad_solicitada ?? '—'} ${f.unidad_tiempo ?? ''}`.trim();
      doc.text(
        `${index + 1}. Fecha: ${fechaFmt} | Horario: ${f.horario_ausencia || '—'} | Cantidad: ${cantidadTexto} | Motivo: ${f.motivo || '—'} | Tipo: ${f.tipo_permiso || '—'}`
      );
    });
    doc.moveDown(0.8);

    const aviso = datos.seleccion_x?.tipo_aviso || '';
    const modalidad = datos.seleccion_x?.modalidad_horario || '';
    const salario = datos.seleccion_x?.condicion_salario || '';

    doc.fontSize(10);
    doc.text(
      `[${aviso === 'coordinacion_anticipada' ? 'X' : ' '}] Coordinación anticipada     [${aviso === 'aviso_posterior' ? 'X' : ' '}] Aviso posterior`
    );
    if (modalidad || salario) {
      doc
        .fontSize(9)
        .fillColor('#374151')
        .text(
          `Modalidad: ${modalidad || '—'}   |   Condición salarial: ${salario || '—'}`
        );
      doc.fillColor('#111827').fontSize(10);
    }
    doc.moveDown(0.7);

    doc.text(
      `Detalle de evidencia adjunta: ${datos.evidencia_descripcion || '—'}`
    );
    doc.moveDown(0.6);

    const boxX = 36;
    const boxY = doc.y;
    const boxW = doc.page.width - 72;
    const boxH = 54;

    doc
      .roundedRect(boxX, boxY, boxW, boxH, 6)
      .fillAndStroke('#f8fafc', '#cbd5e1');

    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#0f294a')
      .text('Importante:', boxX + 12, boxY + 8);

    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#0f294a')
      .text(
        'Anotar número de días disponibles de vacaciones a fecha del formato:',
        boxX + 12,
        boxY + 26,
        { width: boxW - 190 }
      );

    const inputW = 86;
    const inputH = 24;
    const inputX = boxX + boxW - inputW - 88;
    const inputY = boxY + 21;

    doc
      .roundedRect(inputX, inputY, inputW, inputH, 5)
      .fillAndStroke('#ffffff', '#94a3b8');

    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor('#0f294a')
      .text(diasDisp.valorFormateado, inputX + 4, inputY + 7, {
        width: inputW - 12,
        align: 'right',
      });

    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .fillColor('#0f294a')
      .text(diasDisp.etiquetaDias, inputX + inputW + 8, inputY + 8, {
        width: 80,
        align: 'left',
      });

    doc.y = boxY + boxH + 10;
    doc.fillColor('#111827').fontSize(10);

    doc.font('Helvetica-Bold').text('Observaciones:');
    doc.font('Helvetica').fontSize(9.5).fillColor('#111827');
    doc.text(`Días tomados: ${diasTomadosTexto}`);
    doc.text(`Estado: ${estadoSolicitud} | Constancia: ${estadoConstancia}`);
    doc.text(
      `Días disponibles de vacaciones: ${diasDisp.valorFormateado} ${diasDisp.etiquetaDias}`
    );
    if (obsTexto && obsTexto.toLowerCase() !== 'sin observaciones.') {
      doc.text(`Notas: ${obsTexto}`);
    }
    doc.moveDown(0.9);

    const qrSize = 68;
    const altoBloqueFirma = 128;
    if (doc.y + altoBloqueFirma > doc.page.height - 36) {
      doc.addPage();
    }

    const xColab = 36;
    const xJefe = 320;
    const yBaseFirma = doc.y;

    if (qrColaboradorBuf) {
      doc.image(qrColaboradorBuf, xColab, yBaseFirma, {
        fit: [qrSize, qrSize],
      });
    } else if (
      typeof datos.firma_colaborador === 'string' &&
      datos.firma_colaborador.includes(',')
    ) {
      const b64Colab = datos.firma_colaborador.split(',')[1];
      doc.image(Buffer.from(b64Colab, 'base64'), xColab, yBaseFirma, {
        width: 160,
        height: 55,
      });
    }

    if (qrJefeBuf) {
      doc.image(qrJefeBuf, xJefe, yBaseFirma, {
        fit: [qrSize, qrSize],
      });
    } else if (
      typeof datos.firma_jefe_inmediato === 'string' &&
      datos.firma_jefe_inmediato.includes(',')
    ) {
      const b64Jefe = datos.firma_jefe_inmediato.split(',')[1];
      doc.image(Buffer.from(b64Jefe, 'base64'), xJefe, yBaseFirma, {
        width: 160,
        height: 55,
      });
    }

    const yLineaFirma = yBaseFirma + qrSize + 6;
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#111827')
      .text('___________________________', xColab, yLineaFirma);
    doc.text('___________________________', xJefe, yLineaFirma);

    const yEtiquetaFirma = yLineaFirma + 12;
    doc.text('Firma del colaborador', xColab, yEtiquetaFirma);
    doc.text('Vo. Bo. Jefe inmediato', xJefe, yEtiquetaFirma);

    const yNombreFirma = yEtiquetaFirma + 12;
    doc
      .font('Helvetica-Bold')
      .text(
        nombreColaborador !== '—' ? nombreColaborador : '',
        xColab,
        yNombreFirma
      );
    doc.text(jefeInmediato !== '—' ? jefeInmediato : '', xJefe, yNombreFirma);

    doc.end();
    stream.on('finish', () => resolve());
    stream.on('error', reject);
  });

  return { carpetaPath, pdfPath };
}

/**
 * Genera el PDF de Finiquito de Vacaciones con códigos QR individuales por persona.
 */
export async function generarFiniquitoVacacionesPdf(
  baseUploadsDir: string,
  datos: FiniquitoVacacionesInput
): Promise<{ carpetaPath: string; pdfPath: string }> {
  const idReferencia = datos.id ?? datos.codigo_empleado ?? 'finiquito';
  const carpetaPath = path.join(baseUploadsDir, `Finiquito_${idReferencia}`);
  fs.mkdirSync(carpetaPath, { recursive: true });

  const pdfPath = path.join(
    carpetaPath,
    `Finiquito_Vacaciones_${idReferencia}.pdf`
  );

  const nombreColaborador =
    String(datos.nombre_colaborador || '—').trim() || '—';
  const codigoColaborador =
    String(datos.codigo_empleado ?? '—').trim() || '—';
  const puesto = String(datos.puesto ?? datos.cargo ?? '—').trim() || '—';
  const lugar = String(datos.lugar ?? datos.sucursal ?? '—').trim() || '—';
  const fechaIngreso = formatearFecha(datos.fecha_ingreso) || '—';
  const fechaEgreso = formatearFecha(datos.fecha_egreso) || '—';
  const periodoInicio = formatearFecha(datos.periodo_inicio) || '—';
  const periodoFin = formatearFecha(datos.periodo_fin) || '—';
  const fechaHoy = obtenerFechaHoy();
  const responsableRrhh =
    String(
      datos.responsable_rrhh ||
        datos.jefe_inmediato ||
        'Iliana Siomara Salazar Galindo'
    ).trim() || 'Iliana Siomara Salazar Galindo';

  const logoPath = resolverRutaLogo(baseUploadsDir);
  const qrColaboradorBuf = resolverQrFirmaBuffer(
    baseUploadsDir,
    [nombreColaborador],
    datos.qr_colaborador
  );
  const qrResponsableBuf = resolverQrFirmaBuffer(
    baseUploadsDir,
    [responsableRrhh],
    datos.qr_responsable
  );

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 36, size: 'LETTER' });
    const stream = fs.createWriteStream(pdfPath);

    doc.pipe(stream);

    const yHeader = doc.y;
    let xTexto = 36;
    if (logoPath) {
      doc.image(logoPath, 36, yHeader, { fit: [105, 58] });
      xTexto = 152;
    }

    doc
      .font('Helvetica-Bold')
      .fontSize(14)
      .fillColor('#0f294a')
      .text(
        'FUNDACIÓN FONDO DE DESARROLLO LOCAL DE GUATEMALA',
        xTexto,
        yHeader + 2,
        { width: doc.page.width - 36 - xTexto }
      );
    doc
      .font('Helvetica-Oblique')
      .fontSize(9)
      .fillColor('#475569')
      .text('“En todo amar y servir”', xTexto, doc.y + 2);
    doc
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor('#0f294a')
      .text('FINIQUITO DE VACACIONES', xTexto, doc.y + 4);
    doc
      .font('Helvetica')
      .fontSize(8.5)
      .fillColor('#6b7280')
      .text(`Fecha de emisión: ${fechaHoy}`, xTexto, doc.y + 2);

    doc.y = Math.max(doc.y, yHeader + 68);
    doc.moveDown(0.6);

    const diasObtenidos = Number(datos.dias_obtenidos ?? 0).toFixed(2);
    const diasGozados = Number(datos.dias_gozados ?? 0).toFixed(2);
    const diasDisponibles = Number(datos.dias_disponibles ?? 0).toFixed(2);
    const montoLiquidacion =
      datos.monto_liquidacion !== undefined &&
      datos.monto_liquidacion !== null &&
      String(datos.monto_liquidacion).trim() !== ''
        ? `Q ${Number(datos.monto_liquidacion).toFixed(2)}`
        : '—';

    doc
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#111827')
      .text(
        `Por medio del presente documento se hace constar el cálculo y finiquito de vacaciones correspondiente a ${nombreColaborador} (Código: ${codigoColaborador}), desempeñándose en el puesto de ${puesto} en ${lugar}, con fecha de ingreso ${fechaIngreso} y fecha de egreso ${fechaEgreso}, para el período comprendido del ${periodoInicio} al ${periodoFin}.`,
        { align: 'justify' }
      );

    doc.moveDown(0.8);

    const tablaX = 36;
    const tablaW = doc.page.width - 72;
    const halfW = tablaW / 2;
    const rowH = 22;
    let yRow = doc.y;

    const resumenFilas: Array<[string, string]> = [
      ['Días de vacaciones obtenidos:', `${diasObtenidos} días`],
      ['Días gozados / tomados:', `${diasGozados} días`],
      ['Días disponibles pendientes:', `${diasDisponibles} días`],
      ['Monto de liquidación:', montoLiquidacion],
    ];

    resumenFilas.forEach(([etq, val], i) => {
      const bg = i % 2 === 0 ? '#f8fafc' : '#ffffff';
      doc.rect(tablaX, yRow, halfW, rowH).fillAndStroke('#f1f5f9', '#cbd5e1');
      doc.rect(tablaX + halfW, yRow, halfW, rowH).fillAndStroke(bg, '#cbd5e1');

      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#0f294a')
        .text(etq, tablaX + 8, yRow + 6.5, { width: halfW - 16 });
      doc
        .font('Helvetica-Bold')
        .fontSize(9)
        .fillColor('#111827')
        .text(val, tablaX + halfW + 8, yRow + 6.5, {
          width: halfW - 16,
          align: 'right',
        });

      yRow += rowH;
    });

    doc.y = yRow + 12;

    if (datos.observaciones && String(datos.observaciones).trim()) {
      doc
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#0f294a')
        .text('Observaciones:');
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#111827')
        .text(String(datos.observaciones).trim());
      doc.moveDown(0.8);
    }

    const qrSize = 68;
    const xColab = 36;
    const xResp = 320;
    const yBase = doc.y;

    if (qrColaboradorBuf) {
      doc.image(qrColaboradorBuf, xColab, yBase, { fit: [qrSize, qrSize] });
    }
    if (qrResponsableBuf) {
      doc.image(qrResponsableBuf, xResp, yBase, { fit: [qrSize, qrSize] });
    }

    const yLinea = yBase + qrSize + 6;
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#111827')
      .text('___________________________', xColab, yLinea);
    doc.text('___________________________', xResp, yLinea);

    doc.text('Firma / QR Colaborador', xColab, yLinea + 12);
    doc.text('Vo. Bo. / QR Gestión Humana', xResp, yLinea + 12);

    doc
      .font('Helvetica-Bold')
      .text(nombreColaborador, xColab, yLinea + 24);
    doc.text(responsableRrhh, xResp, yLinea + 24);

    doc.end();
    stream.on('finish', () => resolve());
    stream.on('error', reject);
  });

  return { carpetaPath, pdfPath };
}