import { jsPDF } from "jspdf";
import {
  cargarQrComoDataUrl,
  normalizarTextoQr,
  obtenerCandidatosQr,
} from "./qr-firmas.util";

async function dibujarQr(
  doc: jsPDF,
  titulo: string,
  nombre: string,
  dataUrl: string | null,
  x: number,
  y: number
): Promise<void> {
  doc.setFontSize(10);
  doc.text(titulo, x, y);
  doc.setFontSize(8.5);
  doc.text(nombre || "Sin asignar", x, y + 5);

  if (dataUrl) {
    const formato = dataUrl.includes("image/jpeg") ? "JPEG" : "PNG";
    doc.addImage(dataUrl, formato, x, y + 8, 28, 28);
  } else {
    doc.rect(x, y + 8, 28, 28);
    doc.setFontSize(7);
    doc.text("Sin QR", x + 9, y + 23);
  }
}

export async function descargarPdfSolicitudVacaciones(params: {
  colaboradorNombre: string;
  colaboradorSucursal?: string | null;
  colaboradorCodigo?: string | number | null;
  jefeNombre: string;
  jefeSucursal?: string | null;
  resumenLineas?: string[];
}): Promise<void> {
  const doc = new jsPDF();
  doc.setFontSize(14);
  doc.text("Solicitud de Vacaciones", 14, 20);

  doc.setFontSize(10);
  let y = 34;
  for (const linea of params.resumenLineas ?? []) {
    doc.text(linea, 14, y);
    y += 7;
  }

  const candCol = obtenerCandidatosQr({
    nombre: params.colaboradorNombre,
    codigoEmpleado: params.colaboradorCodigo,
    sucursal: params.colaboradorSucursal,
  });
  const candJefe = Array.from(
    new Set([
      ...obtenerCandidatosQr({
        nombre: params.jefeNombre,
        sucursal: params.jefeSucursal || params.colaboradorSucursal,
      }),
      ...obtenerCandidatosQr({
        nombre: params.jefeNombre,
        sucursal: "QR Oficina Central",
      }),
    ])
  );

  const [qrCol, qrJefe] = await Promise.all([
    cargarQrComoDataUrl(candCol),
    cargarQrComoDataUrl(candJefe),
  ]);

  await dibujarQr(
    doc,
    "Firma QR Colaborador",
    params.colaboradorNombre,
    qrCol.dataUrl,
    14,
    220
  );
  await dibujarQr(
    doc,
    "Firma QR Jefe Inmediato",
    params.jefeNombre,
    qrJefe.dataUrl,
    110,
    220
  );

  const slug =
    normalizarTextoQr(params.colaboradorNombre).replace(/\s+/g, "-") ||
    "colaborador";
  doc.save(`solicitud-vacaciones-${slug}.pdf`);
}

export async function descargarPdfFiniquitoVacaciones(params: {
  colaboradorNombre: string;
  colaboradorSucursal?: string | null;
  colaboradorCodigo?: string | number | null;
  qrDataUrlDesdeApi?: string | null;
  resumenLineas?: string[];
}): Promise<void> {
  const doc = new jsPDF();
  doc.setFontSize(14);
  doc.text("Finiquito de Vacaciones", 14, 20);

  doc.setFontSize(10);
  let y = 34;
  for (const linea of params.resumenLineas ?? []) {
    doc.text(linea, 14, y);
    y += 7;
  }

  let dataUrl = params.qrDataUrlDesdeApi ?? null;
  if (!dataUrl) {
    const candCol = obtenerCandidatosQr({
      nombre: params.colaboradorNombre,
      codigoEmpleado: params.colaboradorCodigo,
      sucursal: params.colaboradorSucursal,
    });
    const res = await cargarQrComoDataUrl(candCol);
    dataUrl = res.dataUrl;
  }

  await dibujarQr(
    doc,
    "Firma QR Colaborador",
    params.colaboradorNombre,
    dataUrl,
    14,
    220
  );

  const slug =
    normalizarTextoQr(params.colaboradorNombre).replace(/\s+/g, "-") ||
    "colaborador";
  doc.save(`finiquito-vacaciones-${slug}.pdf`);
}