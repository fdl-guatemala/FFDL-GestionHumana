import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';

export interface ExpedienteSolicitudInput {
  id: number | string;
  nombre_colaborador?: string;
  fecha_solicitud?: string;
  sucursal?: string;
  cargo?: string;
  detalle_ausencias?: Array<{
    fecha_ausencia?: string;
    horario_ausencia?: string;
    cantidad_solicitada?: number | string;
    unidad_tiempo?: string;
    dias_horas_solicitadas?: string;
    motivo?: string;
    tipo_permiso?: string;
  }>;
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
  observaciones?: string;
  firma_colaborador?: string | null;
  nombre_jefe_inmediato?: string;
  firma_jefe_inmediato?: string | null;
}

export async function guardarPdfYEvidenciasEnCarpeta(
  baseUploadsDir: string,
  datos: ExpedienteSolicitudInput
): Promise<{ carpetaPath: string; pdfPath: string }> {
  const carpetaPath = path.join(baseUploadsDir, `Solicitud_${datos.id}`);
  fs.mkdirSync(carpetaPath, { recursive: true });

  const pdfPath = path.join(carpetaPath, `Ficha_Solicitud_${datos.id}.pdf`);

  // Guardar archivos de evidencia adjuntos dentro de la carpeta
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

  await new Promise<void>((resolve, reject) => {
    const doc = new PDFDocument({ margin: 36, size: 'LETTER' });
    const stream = fs.createWriteStream(pdfPath);

    doc.pipe(stream);

    // Encabezado institucional
    doc
      .fontSize(15)
      .fillColor('#0f294a')
      .font('Helvetica-Bold')
      .text('FFDL DE GUATEMALA — FICHA DE SOLICITUD DE AUSENCIA', {
        align: 'left',
      });
    doc
      .fontSize(9)
      .fillColor('#6b7280')
      .font('Helvetica')
      .text(`Expediente / Solicitud #${datos.id}`);
    doc.moveDown(0.9);

    // Datos del colaborador
    doc.fontSize(10).fillColor('#111827');
    doc.text(`Nombre Colaborador: ${datos.nombre_colaborador || '—'}`, {
      continued: true,
    });
    doc.text(`      Fecha: ${datos.fecha_solicitud || '—'}`);
    doc.text(`Sucursal: ${datos.sucursal || '—'}`, { continued: true });
    doc.text(`      Cargo: ${datos.cargo || '—'}`);
    doc.moveDown(0.9);

    // Detalle de ausencias
    doc.font('Helvetica-Bold').text('Detalle de ausencia reportada:');
    doc.font('Helvetica').fontSize(9);

    const filas =
      Array.isArray(datos.detalle_ausencias) && datos.detalle_ausencias.length > 0
        ? datos.detalle_ausencias
        : [{}];

    filas.forEach((f, index) => {
      const cantidadTexto =
        f.dias_horas_solicitadas ||
        `${f.cantidad_solicitada ?? '—'} ${f.unidad_tiempo ?? ''}`.trim();
      doc.text(
        `${index + 1}. Fecha: ${f.fecha_ausencia || '—'} | Horario: ${f.horario_ausencia || '—'} | Cantidad: ${cantidadTexto} | Motivo: ${f.motivo || '—'} | Tipo: ${f.tipo_permiso || '—'}`
      );
    });
    doc.moveDown(0.8);

    // Marcaciones (X)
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
    doc.moveDown(0.8);

    // Evidencia, días disponibles y observaciones
    doc.text(
      `Detalle de evidencia adjunta: ${datos.evidencia_descripcion || '—'}`
    );
    doc.text(
      `Días disponibles de vacaciones a fecha del formato: ${datos.dias_disponibles_vacaciones ?? '—'}`
    );
    doc.moveDown(0.5);
    doc.font('Helvetica-Bold').text('Observaciones:');
    doc
      .font('Helvetica')
      .text(datos.observaciones || 'Sin observaciones.');
    doc.moveDown(1.1);

    // Firmas
    const yFirmas = doc.y;
    if (
      typeof datos.firma_colaborador === 'string' &&
      datos.firma_colaborador.includes(',')
    ) {
      const b64Colab = datos.firma_colaborador.split(',')[1];
      doc.image(Buffer.from(b64Colab, 'base64'), 36, yFirmas, {
        width: 160,
        height: 55,
      });
    }

    if (
      typeof datos.firma_jefe_inmediato === 'string' &&
      datos.firma_jefe_inmediato.includes(',')
    ) {
      const b64Jefe = datos.firma_jefe_inmediato.split(',')[1];
      doc.image(Buffer.from(b64Jefe, 'base64'), 320, yFirmas, {
        width: 160,
        height: 55,
      });
    }

    doc.y = yFirmas + 62;
    doc.fontSize(9).text('___________________________', 36, doc.y);
    doc.text('___________________________', 320, doc.y - 12);
    doc.moveDown(0.3);
    doc.text('Firma del colaborador', 36, doc.y);
    doc.text('Vo. Bo. Jefe inmediato', 320, doc.y - 12);
    doc.moveDown(0.3);
    doc.font('Helvetica-Bold').text(datos.nombre_colaborador || '', 36, doc.y);
    doc.text(datos.nombre_jefe_inmediato || '', 320, doc.y - 12);

    doc.end();
    stream.on('finish', () => resolve());
    stream.on('error', reject);
  });

  return { carpetaPath, pdfPath };
}