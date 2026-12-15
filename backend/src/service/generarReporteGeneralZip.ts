import { createRequire } from "node:module";
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { EmpleadoRepository } from "../repositories/EmpleadoRepository.ts";
import { RegistroVacacionesRepository } from "../repositories/RegistroVacacionesRepository.ts";

const require = createRequire(import.meta.url);
const archiverPkg = require("archiver") as {
  Archiver: new (format?: string, options?: Record<string, any>) => any;
  ZipArchive: new (format?: string, options?: Record<string, any>) => any;
};

function crearZipArchive(options?: Record<string, any>): any {
  if (typeof archiverPkg.ZipArchive === "function") {
    return new archiverPkg.ZipArchive("zip", options);
  }
  if (typeof archiverPkg.Archiver === "function") {
    return new archiverPkg.Archiver("zip", options);
  }
  throw new Error("No se encontró la clase ZipArchive ni Archiver en el paquete 'archiver'.");
}

export interface OpcionesReporteZip {
  fechaCorteIso?: string;
}

function normalizarTexto(val: unknown): string {
  return String(val ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function sanitizarSegmentoRuta(nombre: string, fallback = "Colaborador"): string {
  const limpio = String(nombre || fallback)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return limpio || fallback;
}

function primerNombre(nombreCompleto: string): string {
  const partes = sanitizarSegmentoRuta(nombreCompleto, "colaborador").split(/\s+/);
  return (partes[0] || "colaborador").toLowerCase();
}

function parsearFechaUtc(valor: unknown): Date | null {
  if (!valor) return null;
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    return new Date(Date.UTC(valor.getUTCFullYear(), valor.getUTCMonth(), valor.getUTCDate()));
  }
  const texto = String(valor).trim();
  const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
  }
  const latam = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (latam) {
    return new Date(Date.UTC(Number(latam[3]), Number(latam[2]) - 1, Number(latam[1])));
  }
  const d = new Date(texto);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function formatoFecha(valor: unknown): string {
  const d = parsearFechaUtc(valor);
  if (!d) return String(valor || "—");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function sumarDiasUtc(fecha: Date, dias: number): Date {
  const msPorDia = 1000 * 60 * 60 * 24;
  return new Date(fecha.getTime() + Math.round(dias) * msPorDia);
}

function generarPdfBuffer(
  construirContenido: (doc: InstanceType<typeof PDFDocument>) => void
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 54, size: "LETTER" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    construirContenido(doc);
    doc.end();
  });
}

function construirPdfSolicitud(sol: Record<string, any>, indice: number): Promise<Buffer> {
  return generarPdfBuffer((doc) => {
    doc
      .fontSize(12)
      .fillColor("#0f294a")
      .font("Helvetica-Bold")
      .text("FFDL DE GUATEMALA");
    doc
      .fontSize(8.5)
      .fillColor("#374151")
      .font("Helvetica")
      .text("Fundación Fondo de Desarrollo Local de Guatemala · Microcrédito para el desarrollo");
    doc.moveDown(0.8);

    doc
      .fontSize(13)
      .fillColor("#0f294a")
      .font("Helvetica-Bold")
      .text(`SOLICITUD DE AUSENCIA / VACACIONES #${indice}`);
    doc.fontSize(8.5).fillColor("#6b7280").font("Helvetica").text(`ID Registro: ${sol.id ?? "—"}`);
    doc.moveDown(0.8);

    doc.fontSize(10).fillColor("#111827");
    doc.text(`Colaborador: ${sol.nombre_completo || sol.nombre_colaborador || "—"}`);
    doc.text(`Código: ${sol.codigo_empleado || "—"}`);
    doc.text(
      `Cargo: ${sol.puesto || sol.cargo || "—"} | Ubicación: ${sol.lugar || sol.sucursal || "—"}`
    );
    doc.text(`Jefe inmediato: ${sol.jefe_inmediato || "—"}`);
    doc.moveDown(0.6);

    doc.font("Helvetica-Bold").text("Detalle de la solicitud:");
    doc.font("Helvetica");
    doc.text(`Tipo / Motivo: ${sol.tipo_ausencia || sol.motivo || "Vacaciones"}`);
    doc.text(`Fecha de disfrute: ${formatoFecha(sol.fecha_disfrute)}`);
    doc.text(`Días tomados: ${sol.dias_tomados ?? "—"}`);
    doc.text(`Estado: ${sol.estado || "—"} | Constancia: ${sol.estado_constancia || "—"}`);
    doc.moveDown(0.6);

    doc.font("Helvetica-Bold").text("Observaciones:");
    doc.font("Helvetica").text(sol.observaciones || "Sin observaciones.");
  });
}

function construirPdfFiniquito(datos: {
  nombre: string;
  cargo: string;
  ubicacion: string;
  fechaIngreso: Date;
  periodoInicio: Date;
  periodoFin: Date;
  diasOtorgados: number;
}): Promise<Buffer> {
  return generarPdfBuffer((doc) => {
    const pageWidth = doc.page.width;
    const leftMargin = doc.page.margins.left;
    const rightEdge = pageWidth - doc.page.margins.right;

    // Encabezado institucional FFDL
    doc
      .fontSize(12)
      .fillColor("#0f294a")
      .font("Helvetica-Bold")
      .text("FFDL DE GUATEMALA", leftMargin, doc.y);
    doc.moveDown(0.2);
    doc
      .moveTo(leftMargin, doc.y)
      .lineTo(leftMargin + 135, doc.y)
      .lineWidth(1.5)
      .strokeColor("#0f294a")
      .stroke();
    doc.moveDown(0.8);

    doc
      .fontSize(8.5)
      .fillColor("#374151")
      .font("Helvetica")
      .text("Fundación Fondo de Desarrollo Local de Guatemala · Microcrédito para el desarrollo");
    doc.moveDown(0.25);
    doc
      .moveTo(leftMargin, doc.y)
      .lineTo(rightEdge, doc.y)
      .lineWidth(1.5)
      .strokeColor("#0f294a")
      .stroke();
    doc.moveDown(1.8);

    // Título centrado
    doc
      .fontSize(12.5)
      .fillColor("#0f294a")
      .font("Helvetica-Bold")
      .text("FINIQUITO DE VACACIONES", leftMargin, doc.y, {
        width: rightEdge - leftMargin,
        align: "center",
      });
    doc.moveDown(2.2);

    const labelX = leftMargin + 40;
    const valueX = leftMargin + 225;
    const valueWidth = rightEdge - valueX;

    const agregarFilaCampo = (etiqueta: string, contenido: string, extraTop = 0) => {
      const yInicio = doc.y + extraTop;
      doc
        .fontSize(10.5)
        .fillColor("#111827")
        .font("Helvetica")
        .text(etiqueta, labelX, yInicio, { width: valueX - labelX - 12 });
      const yFinEtiqueta = doc.y;

      doc
        .fontSize(10.5)
        .fillColor("#111827")
        .font("Helvetica")
        .text(contenido, valueX, yInicio, { width: valueWidth });
      const yFinValor = doc.y;

      doc.y = Math.max(yFinEtiqueta, yFinValor) + 18;
    };

    agregarFilaCampo("Nombre del empleado:", datos.nombre);
    agregarFilaCampo("Cargo:", datos.cargo || "—");
    agregarFilaCampo("Ubicación:", datos.ubicacion || "—");
    agregarFilaCampo("Fecha de ingreso:", formatoFecha(datos.fechaIngreso));

    // Fila Período de vacaciones del: / Al:
    const yPeriodo = doc.y;
    doc
      .fontSize(10.5)
      .fillColor("#111827")
      .font("Helvetica")
      .text("Período de vacaciones\ndel:", labelX, yPeriodo, { width: valueX - labelX - 12 });
    const yFinLabelPeriodo = doc.y;

    doc
      .fontSize(10.5)
      .fillColor("#111827")
      .font("Helvetica")
      .text(formatoFecha(datos.periodoInicio), valueX, yPeriodo, { width: valueWidth });

    doc
      .fontSize(10.5)
      .fillColor("#111827")
      .font("Helvetica-Bold")
      .text("Al: ", valueX + 18, doc.y + 4, { continued: true })
      .font("Helvetica")
      .text(formatoFecha(datos.periodoFin));

    doc.y = Math.max(yFinLabelPeriodo, doc.y) + 22;

    // Días de vacaciones otorgados
    const yDias = doc.y;
    doc
      .fontSize(10.5)
      .fillColor("#111827")
      .font("Helvetica")
      .text("Días de vacaciones\notorgados:", labelX, yDias, { width: valueX - labelX - 12 });
    const yFinLabelDias = doc.y;

    doc
      .fontSize(10.5)
      .fillColor("#111827")
      .font("Helvetica-Bold")
      .text(String(datos.diasOtorgados), valueX, yDias + 10, { width: valueWidth });

    doc.y = Math.max(yFinLabelDias, doc.y) + 34;

    // Párrafo final de constancia con partes en negrita
    const fechaInicioStr = formatoFecha(datos.periodoInicio);
    const fechaFinStr = formatoFecha(datos.periodoFin);

    doc
      .fontSize(9.5)
      .fillColor("#111827")
      .font("Helvetica")
      .text("Yo, ", leftMargin, doc.y, {
        width: rightEdge - leftMargin,
        align: "justify",
        continued: true,
      })
      .font("Helvetica-Bold")
      .text(datos.nombre, { continued: true })
      .font("Helvetica")
      .text(", hago constar que he disfrutado de un total de ", { continued: true })
      .font("Helvetica-Bold")
      .text(String(datos.diasOtorgados), { continued: true })
      .font("Helvetica")
      .text(" días de vacaciones correspondientes al período de trabajo comprendido del ", {
        continued: true,
      })
      .font("Helvetica-Bold")
      .text(fechaInicioStr, { continued: true })
      .font("Helvetica")
      .text(" al ", { continued: true })
      .font("Helvetica-Bold")
      .text(`${fechaFinStr}.`);
  });
}

function finiquitoListoYCumple15Dias(params: {
  diasAcumulados: number;
  diasDisponibles: number;
  diasOtorgados: number;
  empleado: Record<string, any>;
}): boolean {
  const { diasAcumulados, diasDisponibles, diasOtorgados, empleado } = params;

  const estadoCampo = normalizarTexto(
    empleado.estado_finiquito ?? empleado.finiquito_estado ?? ""
  );
  const marcadoNoListo =
    estadoCampo === "pendiente" ||
    estadoCampo === "no listo" ||
    estadoCampo === "en proceso" ||
    empleado.finiquito_listo === 0 ||
    empleado.finiquito_listo === false;

  if (marcadoNoListo) return false;

  return diasOtorgados >= 15 || diasAcumulados >= 15 || diasDisponibles >= 15;
}

export async function generarReporteGeneralZip(
  opciones: OpcionesReporteZip = {}
): Promise<{ stream: PassThrough; nombreArchivo: string }> {
  const empleadoRepo = new EmpleadoRepository();
  const registroRepo = new RegistroVacacionesRepository();

  const empleadosRaw =
    typeof (empleadoRepo as any).obtenerTodos === "function"
      ? await (empleadoRepo as any).obtenerTodos()
      : [];
  const registrosRaw = await registroRepo.obtenerTodos();

  const empleados = Array.isArray(empleadosRaw) ? empleadosRaw : [];
  const registros = Array.isArray(registrosRaw) ? registrosRaw : [];

  const fechaCorte =
    (opciones.fechaCorteIso ? parsearFechaUtc(opciones.fechaCorteIso) : null) ??
    new Date(
      Date.UTC(
        new Date().getUTCFullYear(),
        new Date().getUTCMonth(),
        new Date().getUTCDate()
      )
    );

  const passThrough = new PassThrough();
  const archive = crearZipArchive({ zlib: { level: 9 } });

  archive.on("error", (err: unknown) => {
    passThrough.destroy(err instanceof Error ? err : new Error(String(err)));
  });

  archive.pipe(passThrough);

  const msPorDia = 1000 * 60 * 60 * 24;

  for (const emp of empleados) {
    const empId = Number(emp?.id ?? 0);
    const nombreCompleto = String(
      emp?.nombre_completo ?? emp?.nombre ?? `Colaborador_${empId || "sin_id"}`
    ).trim();

    const carpetaColaborador = sanitizarSegmentoRuta(nombreCompleto);
    const aliasArchivo = primerNombre(nombreCompleto);

    const nombreNorm = normalizarTexto(nombreCompleto);
    const codigoNorm = normalizarTexto(emp?.codigo_empleado ?? "");

    const solicitudesEmp = registros
      .filter((r: any) => {
        const rEmpId = Number(r?.empleado_id ?? 0);
        if (empId > 0 && rEmpId === empId) return true;
        const rCod = normalizarTexto(r?.codigo_empleado ?? "");
        if (codigoNorm && rCod && rCod === codigoNorm) return true;
        const rNom = normalizarTexto(r?.nombre_completo ?? r?.nombre_colaborador ?? "");
        return Boolean(nombreNorm && rNom && rNom === nombreNorm);
      })
      .sort((a: any, b: any) => Number(a?.id ?? 0) - Number(b?.id ?? 0));

    for (let idx = 0; idx < solicitudesEmp.length; idx++) {
      const sol = solicitudesEmp[idx] as Record<string, any>;
      const numSolicitud = idx + 1;
      const pdfSol = await construirPdfSolicitud(sol, numSolicitud);
      archive.append(pdfSol, {
        name: `${carpetaColaborador}/solicitud ${numSolicitud}-${aliasArchivo}.pdf`,
      });

      const carpetaExp = path.resolve(
        process.cwd(),
        "uploads",
        "expedientes",
        `Solicitud_${sol.id}`
      );
      if (sol.id && fs.existsSync(carpetaExp) && fs.statSync(carpetaExp).isDirectory()) {
        const archivosExp = fs.readdirSync(carpetaExp);
        for (const arch of archivosExp) {
          if (arch.toLowerCase().startsWith("evidencia_")) {
            const rutaCompleta = path.join(carpetaExp, arch);
            if (fs.statSync(rutaCompleta).isFile()) {
              archive.append(fs.createReadStream(rutaCompleta), {
                name: `${carpetaColaborador}/evidencias_solicitud_${numSolicitud}/${arch}`,
              });
            }
          }
        }
      }
    }

    const fechaIngreso =
      parsearFechaUtc(emp?.fecha_ingreso ?? emp?.fechaIngreso ?? emp?.fecha_alta) ??
      fechaCorte;
    const diasLaborados = Math.max(
      0,
      Math.floor((fechaCorte.getTime() - fechaIngreso.getTime()) / msPorDia)
    );
    const diasAcumulados =
      Math.round(((diasLaborados / 365) * 15 + Number.EPSILON) * 100) / 100;

    const diasTomados =
      Math.round(
        (solicitudesEmp.reduce((acc: number, r: any) => {
          const est = normalizarTexto(r?.estado ?? "");
          const estGh = normalizarTexto(r?.estado_gh ?? "");
          const aprobada =
            est === "aprobada" ||
            est === "aprobado" ||
            estGh === "aprobada" ||
            estGh === "aprobado";
          return aprobada ? acc + Number(r?.dias_tomados ?? 0) : acc;
        }, 0) +
          Number.EPSILON) *
          100
      ) / 100;

    const diasDisponibles =
      Math.round((diasAcumulados - diasTomados + Number.EPSILON) * 100) / 100;

    const diasOtorgados =
      Number(emp?.dias_vacaciones_otorgados ?? emp?.dias_otorgados ?? 0) > 0
        ? Number(emp?.dias_vacaciones_otorgados ?? emp?.dias_otorgados)
        : diasTomados >= 15
          ? diasTomados
          : 15;

    if (
      finiquitoListoYCumple15Dias({
        diasAcumulados,
        diasDisponibles,
        diasOtorgados,
        empleado: emp ?? {},
      })
    ) {
      const periodoInicio =
        parsearFechaUtc(emp?.periodo_vacaciones_inicio ?? emp?.fecha_inicio_vacaciones) ??
        fechaIngreso;
      const periodoFin =
        parsearFechaUtc(emp?.periodo_vacaciones_fin ?? emp?.fecha_fin_vacaciones) ??
        sumarDiasUtc(periodoInicio, 365);

      const pdfFiniquito = await construirPdfFiniquito({
        nombre: nombreCompleto,
        cargo: String(emp?.puesto ?? emp?.cargo ?? ""),
        ubicacion: String(emp?.lugar ?? emp?.sucursal ?? emp?.ubicacion ?? "Oficinas Centrales"),
        fechaIngreso,
        periodoInicio,
        periodoFin,
        diasOtorgados,
      });

      archive.append(pdfFiniquito, {
        name: `${carpetaColaborador}/Finiquito de ${aliasArchivo}.pdf`,
      });
    }
  }

  await archive.finalize();

  const fechaStamp = fechaCorte.toISOString().slice(0, 10);
  return {
    stream: passThrough,
    nombreArchivo: `Reporte_General_Gestion_Humana_${fechaStamp}.zip`,
  };
}