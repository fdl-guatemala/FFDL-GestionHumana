import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import fs from "node:fs";
import path from "node:path";
import { PassThrough } from "node:stream";
import { EmpleadoRepository } from "../repositories/EmpleadoRepository.ts";
import { RegistroVacacionesRepository } from "../repositories/RegistroVacacionesRepository.ts";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const archiverPkg = require("archiver") as {
  Archiver: new (format?: string, options?: Record<string, any>) => any;
  ZipArchive: new (format?: string, options?: Record<string, any>) => any;
};

const PDFDocumentCtor: any =
  typeof PDFDocument === "function"
    ? PDFDocument
    : (PDFDocument as any)?.default;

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

interface DetalleAusenciaPdfItem {
  fecha: string;
  horario: string;
  cantidadTexto: string;
  cantidadDias: number;
  tipoPermiso: string;
  motivo: string;
}

interface ContextoSolicitudPdf {
  indice: number;
  registrosAgrupados: Record<string, any>[];
  fechaSolicitudTexto: string;
  diasDisponiblesTexto: string;
  estadoEtiqueta: string;
}

function resolverRutaLogo(): string | null {
  const nombresArchivo = ["ffdl.png", "ffdl (1).png", "logo.png", "logo-ffdl.png"];
  const carpetasBase = [
    path.resolve(__dirname, "..", "assets"),
    path.resolve(__dirname, "..", "..", "src", "assets"),
    path.resolve(process.cwd(), "src", "assets"),
    path.resolve(process.cwd(), "backend", "src", "assets"),
    path.resolve(process.cwd(), "assets"),
    path.resolve(process.cwd(), "public"),
    path.resolve(process.cwd(), "uploads"),
  ];

  for (const carpeta of carpetasBase) {
    for (const nombre of nombresArchivo) {
      const ruta = path.join(carpeta, nombre);
      if (fs.existsSync(ruta) && fs.statSync(ruta).isFile()) {
        return ruta;
      }
    }
  }
  return null;
}

function normalizarTexto(val: unknown): string {
  return String(val ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function normalizarEstadoSolicitud(valor: unknown): "Aprobado" | "Solicitado" | "Rechazado" {
  const limpio = normalizarTexto(valor);
  if (/rechaz|deneg|cancel|anula/.test(limpio)) {
    return "Rechazado";
  }
  if (/aprob|autoriz|valid/.test(limpio)) {
    return "Aprobado";
  }
  return "Solicitado";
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

function limpiarObservacionesParaMostrar(obs: unknown): string {
  const limpio = String(obs ?? "")
    .replace(/\[FECHAS_DETALLE:[\s\S]*?\]/g, "")
    .replace(/^\]+|\]+$/g, "")
    .trim();
  return limpio && limpio.toLowerCase() !== "sin observaciones." ? limpio : "";
}

function extraerMarcadorDetalle(obs: unknown): DetalleAusenciaPdfItem[] | null {
  const texto = String(obs ?? "");
  const match = texto.match(/\[FECHAS_DETALLE:([\s\S]*?)\]/);
  if (!match || !match[1]) return null;

  try {
    const parsed = JSON.parse(match[1]);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;

    return parsed.map((item: any, idx: number) => {
      const fecha = item?.fecha ? formatoFecha(item.fecha) : `Fecha #${idx + 1}`;
      const horario = String(item?.horario || "Jornada completa (07:00 - 16:00)").trim();
      const diasNum = Number(item?.dias);
      const cantidadDias = Number.isFinite(diasNum) && diasNum > 0 ? diasNum : 1;
      const cantidadTexto = String(
        item?.cantidadTexto ||
          (cantidadDias === 0.5 ? "0.5 días (4 horas)" : `${cantidadDias} día(s)`)
      ).trim();

      return {
        fecha,
        horario,
        cantidadTexto,
        cantidadDias,
        tipoPermiso: String(item?.tipoPermiso || "Vacaciones").trim(),
        motivo: String(item?.motivo || "—").trim(),
      };
    });
  } catch {
    return null;
  }
}

function sumarDiasUtc(fecha: Date, dias: number): Date {
  const msPorDia = 1000 * 60 * 60 * 24;
  return new Date(fecha.getTime() + Math.round(dias) * msPorDia);
}

function generarPdfBuffer(
  construirContenido: (doc: any) => void
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    if (typeof PDFDocumentCtor !== "function") {
      reject(new Error("No se pudo cargar el constructor de PDFDocument."));
      return;
    }

    const doc: any = new PDFDocumentCtor({ margin: 44, size: "LETTER" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    try {
      construirContenido(doc);
      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function obtenerListaCandidataDetalle(fuente: Record<string, any>): unknown[] | null {
  const candidatos = [
    fuente.detalle_ausencias,
    fuente.detalleAusencias,
    fuente.detalle,
    fuente.fechas,
    fuente.ausencias,
    fuente.filas,
    fuente.linea_proceso?.detalle_ausencias,
  ];

  for (const cand of candidatos) {
    if (Array.isArray(cand) && cand.length > 0) {
      return cand;
    }
    if (typeof cand === "string" && cand.trim().startsWith("[")) {
      try {
        const parsed = JSON.parse(cand);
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

function convertirFilaDetalle(
  item: any,
  idx: number,
  sol: Record<string, any>
): DetalleAusenciaPdfItem {
  const fila = item && typeof item === "object" ? item : {};
  const fechaRaw =
    fila.fecha_ausencia ??
    fila.fechaAusencia ??
    fila.fecha ??
    fila.fecha_disfrute ??
    sol.fecha_disfrute ??
    "";
  const fechaStr = fechaRaw ? formatoFecha(fechaRaw) : `Fecha #${idx + 1}`;

  const horarioStr = String(
    fila.horario_ausencia ??
      fila.horarioAusencia ??
      fila.horario ??
      "Jornada completa (07:00 - 16:00)"
  ).trim();

  const unidadRaw = String(fila.unidad_tiempo ?? fila.unidadTiempo ?? "días")
    .trim()
    .toLowerCase();
  const esHoras = unidadRaw.startsWith("hora");

  const numCantidad = Number(
    fila.cantidad_solicitada ??
      fila.cantidadSolicitada ??
      fila.dias_tomados ??
      fila.diasTomados ??
      fila.dias ??
      0
  );

  const esMediaJornada =
    numCantidad === 0.5 ||
    (esHoras && numCantidad === 4) ||
    /media\s*jornada|medio\s*d[ií]a|08:00\s*[-–a]\s*12:00|13:00\s*[-–a]\s*17:00/i.test(
      horarioStr
    );

  const cantidadDias = esMediaJornada
    ? 0.5
    : Number.isFinite(numCantidad) && numCantidad > 0
      ? esHoras
        ? Number((numCantidad / 8).toFixed(2))
        : numCantidad
      : 1;

  const cantidadTexto = String(
    fila.dias_horas_solicitadas ??
      fila.diasHorasSolicitadas ??
      (Number.isFinite(numCantidad) && numCantidad > 0
        ? `${numCantidad} ${esHoras ? (numCantidad === 1 ? "hora" : "horas") : numCantidad === 1 ? "día" : "días"}`
        : esMediaJornada
          ? "0.5 días (4 horas)"
          : "1 día")
  ).trim();

  const tipoPermisoStr = String(
    fila.tipo_permiso ??
      fila.tipoPermiso ??
      fila.tipo_ausencia ??
      sol.tipo_ausencia ??
      "Vacaciones"
  ).trim();

  const motivoStr = String(
    fila.motivo ?? sol.motivo ?? "—"
  ).trim();

  return {
    fecha: fechaStr,
    horario: horarioStr || "—",
    cantidadTexto: cantidadTexto || "—",
    cantidadDias,
    tipoPermiso: tipoPermisoStr || "Vacaciones",
    motivo: motivoStr || "—",
  };
}

function deduplicarDetalle(items: DetalleAusenciaPdfItem[]): DetalleAusenciaPdfItem[] {
  const vistos = new Set<string>();
  const resultado: DetalleAusenciaPdfItem[] = [];

  for (const item of items) {
    const clave = normalizarTexto(
      `${item.fecha}|${item.horario}|${item.cantidadTexto}|${item.tipoPermiso}|${item.motivo}`
    );
    if (!vistos.has(clave)) {
      vistos.add(clave);
      resultado.push(item);
    }
  }

  return resultado;
}

function extraerDetalleAusenciasSolicitud(
  sol: Record<string, any>,
  registrosAgrupados: Record<string, any>[] = []
): DetalleAusenciaPdfItem[] {
  const fuentes = [sol, ...registrosAgrupados];

  for (const fuente of fuentes) {
    if (!fuente || typeof fuente !== "object") continue;
    const rawLista = obtenerListaCandidataDetalle(fuente);
    if (rawLista && rawLista.length > 0) {
      return deduplicarDetalle(
        rawLista.map((item, idx) => convertirFilaDetalle(item, idx, sol))
      );
    }
  }

  for (const fuente of fuentes) {
    if (!fuente || typeof fuente !== "object") continue;
    const marcador = extraerMarcadorDetalle(fuente.observaciones);
    if (marcador && marcador.length > 0) {
      return deduplicarDetalle(marcador);
    }
  }

  if (registrosAgrupados.length > 1) {
    const itemsGrupo = registrosAgrupados.map((reg, idx) =>
      convertirFilaDetalle(
        {
          fecha_ausencia: reg.fecha_disfrute,
          horario_ausencia: reg.horario_ausencia ?? "Jornada completa (07:00 - 16:00)",
          dias_tomados: reg.dias_tomados,
          tipo_permiso: reg.tipo_ausencia ?? sol.tipo_ausencia ?? "Vacaciones",
          motivo: reg.motivo ?? sol.motivo ?? "—",
        },
        idx,
        sol
      )
    );
    return deduplicarDetalle(itemsGrupo);
  }

  return [];
}

function separarSolicitudesEmpleado(registros: any[]): Record<string, any>[][] {
  const ordenados = [...registros].sort(
    (a: any, b: any) => Number(a?.id ?? 0) - Number(b?.id ?? 0)
  );
  return ordenados.map((reg) => [reg as Record<string, any>]);
}

function resolverDiasDisponiblesTexto(params: {
  sol: Record<string, any>;
  grupo: Record<string, any>[];
  emp: Record<string, any>;
  diasDisponiblesCalculado: number;
}): string {
  const { sol, grupo, emp, diasDisponiblesCalculado } = params;
  const fuentes: Record<string, any>[] = [sol, ...grupo, emp];

  for (const f of fuentes) {
    if (!f || typeof f !== "object") continue;
    const candidatos = [
      f.dias_disponibles_vacaciones,
      f.dias_disponibles,
      f.diasDisponiblesVacaciones,
      f.diasDisponibles,
      f.dias_disponibles_formato,
      f.saldo_vacaciones,
      f.saldoVacaciones,
      f.periodo?.dias_disponibles,
      f.empleado?.dias_disponibles,
    ];

    for (const c of candidatos) {
      if (c === null || c === undefined || String(c).trim() === "") continue;
      const limpio = String(c).trim().replace(",", ".");
      const num = Number(limpio);
      if (Number.isFinite(num)) {
        const textoNum = Number.isInteger(num) ? num.toFixed(2) : String(num);
        return `${textoNum} días`;
      }
      return String(c).trim();
    }
  }

  return `${diasDisponiblesCalculado.toFixed(2)} días`;
}

function resolverFechaSolicitudTexto(params: {
  sol: Record<string, any>;
  grupo: Record<string, any>[];
  fallbackHoyTexto: string;
}): string {
  const { sol, grupo, fallbackHoyTexto } = params;
  const fuentes: Record<string, any>[] = [sol, ...grupo];

  for (const f of fuentes) {
    if (!f || typeof f !== "object") continue;
    const raw =
      f.fecha_solicitud ??
      f.fechaSolicitud ??
      f.created_at ??
      f.createdAt ??
      f.fecha_creacion;
    if (raw !== null && raw !== undefined && String(raw).trim() !== "") {
      return formatoFecha(raw);
    }
  }

  return fallbackHoyTexto;
}

function resolverEstadoFinal(
  sol: Record<string, any>,
  grupo: Record<string, any>[]
): "Aprobado" | "Solicitado" | "Rechazado" {
  for (const item of [sol, ...grupo]) {
    if (!item || typeof item !== "object") continue;
    const raw = item.estado ?? item.estado_solicitud ?? item.estado_gh;
    if (raw !== null && raw !== undefined && String(raw).trim() !== "") {
      return normalizarEstadoSolicitud(raw);
    }
  }
  return "Solicitado";
}

function construirPdfSolicitud(
  sol: Record<string, any>,
  contexto: number | ContextoSolicitudPdf,
  registrosAgrupadosLegacy: Record<string, any>[] = []
): Promise<Buffer> {
  const ctx: ContextoSolicitudPdf =
    typeof contexto === "number"
      ? {
          indice: contexto,
          registrosAgrupados: registrosAgrupadosLegacy,
          fechaSolicitudTexto: resolverFechaSolicitudTexto({
            sol,
            grupo: registrosAgrupadosLegacy,
            fallbackHoyTexto: formatoFecha(new Date()),
          }),
          diasDisponiblesTexto: String(
            sol.dias_disponibles_vacaciones ?? sol.dias_disponibles ?? "—"
          ),
          estadoEtiqueta: resolverEstadoFinal(sol, registrosAgrupadosLegacy),
        }
      : contexto;

  const {
    indice,
    registrosAgrupados,
    fechaSolicitudTexto,
    diasDisponiblesTexto,
    estadoEtiqueta,
  } = ctx;
  const logoPath = resolverRutaLogo();

  return generarPdfBuffer((doc: any) => {
    const pageWidth: number = doc.page.width;
    const leftMargin: number = doc.page.margins.left;
    const rightEdge: number = pageWidth - doc.page.margins.right;
    const usableWidth: number = rightEdge - leftMargin;
    const bottomLimit: number = doc.page.height - doc.page.margins.bottom;

    const asegurarEspacio = (altoNecesario = 36) => {
      if (doc.y + altoNecesario > bottomLimit) {
        doc.addPage();
      }
    };

    const yTop = doc.y;
    let yDebajoLogo = yTop;

    if (logoPath) {
      doc.image(logoPath, leftMargin, yTop, {
        fit: [108, 60],
      });
      yDebajoLogo = yTop + 64;
    }

    doc
      .fontSize(9)
      .fillColor("#374151")
      .font("Helvetica")
      .text(
        "Fundación Fondo de Desarrollo Local de Guatemala · Microcrédito para el desarrollo",
        leftMargin,
        yDebajoLogo,
        { width: usableWidth }
      );

    doc.y = doc.y + 12;
    doc
      .moveTo(leftMargin, doc.y)
      .lineTo(rightEdge, doc.y)
      .lineWidth(1)
      .strokeColor("#cbd5e1")
      .stroke();
    doc.y += 22;

    const idsTexto =
      registrosAgrupados.length > 1
        ? registrosAgrupados
            .map((r) => r.id)
            .filter(Boolean)
            .join(", ")
        : String(sol.id ?? "—");

    doc
      .fontSize(14)
      .fillColor("#0f294a")
      .font("Helvetica-Bold")
      .text(`SOLICITUD DE AUSENCIA / VACACIONES #${indice}`, leftMargin);
    doc
      .fontSize(9)
      .fillColor("#6b7280")
      .font("Helvetica")
      .text(`ID Registro: ${idsTexto || "—"}`, leftMargin, doc.y + 5);
    doc.y += 24;

    const detalles = extraerDetalleAusenciasSolicitud(sol, registrosAgrupados);

    const diasTotales =
      detalles.length > 0
        ? Number(
            detalles
              .reduce((acc, item) => acc + (Number(item.cantidadDias) || 0), 0)
              .toFixed(2)
          ) || sol.dias_tomados
        : sol.dias_tomados;

    const colLabelW = 98;
    const colRightLabelW = 104;
    const colRightValW = 92;
    const colLeftValW = Math.max(
      105,
      usableWidth - colLabelW - colRightLabelW - colRightValW
    );
    const altoFilaTabla = 28;

    const filasTabla: Array<[string, string, string, string]> = [
      [
        "Colaborador:",
        String(sol.nombre_completo || sol.nombre_colaborador || "—"),
        "Código:",
        String(sol.codigo_empleado || "—"),
      ],
      [
        "Cargo:",
        String(sol.puesto || sol.cargo || "—"),
        "Ubicación:",
        String(sol.lugar || sol.sucursal || "—"),
      ],
      [
        "Jefe inmediato:",
        String(sol.jefe_inmediato || "—"),
        "Fecha de solicitud:",
        fechaSolicitudTexto || "—",
      ],
    ];

    let yTabla = doc.y;
    filasTabla.forEach(([etq1, val1, etq2, val2], idx) => {
      const bgEtq = "#f1f5f9";
      const bgVal = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
      const borde = "#cbd5e1";

      const celdas = [
        { x: leftMargin, w: colLabelW, texto: etq1, bg: bgEtq, bold: true, color: "#0f294a" },
        { x: leftMargin + colLabelW, w: colLeftValW, texto: val1, bg: bgVal, bold: false, color: "#111827" },
        { x: leftMargin + colLabelW + colLeftValW, w: colRightLabelW, texto: etq2, bg: bgEtq, bold: true, color: "#0f294a" },
        { x: leftMargin + colLabelW + colLeftValW + colRightLabelW, w: colRightValW, texto: val2, bg: bgVal, bold: etq2 === "Fecha de solicitud:", color: "#111827" },
      ];

      celdas.forEach((c) => {
        doc.rect(c.x, yTabla, c.w, altoFilaTabla).fillAndStroke(c.bg, borde);
        doc
          .font(c.bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(9)
          .fillColor(c.color)
          .text(c.texto, c.x + 7, yTabla + 9, {
            width: c.w - 14,
            lineBreak: false,
            ellipsis: true,
          });
      });

      yTabla += altoFilaTabla;
    });

    doc.y = yTabla + 28;

    if (detalles.length > 0) {
      asegurarEspacio(70);
      doc
        .fontSize(11)
        .fillColor("#0f294a")
        .font("Helvetica-Bold")
        .text("Detalles de la solicitud:", leftMargin);
      doc.y += 12;

      const colFechaX = leftMargin;
      const colHorarioX = leftMargin + 82;
      const colCantX = leftMargin + 258;
      const colTipoX = leftMargin + 328;
      const colMotivoX = leftMargin + 412;
      const colMotivoW = Math.max(60, rightEdge - colMotivoX);

      doc.fontSize(9).fillColor("#0f294a").font("Helvetica-Bold");
      const yHeader: number = doc.y;
      doc.text("Fecha", colFechaX, yHeader, { width: 78 });
      doc.text("Horario", colHorarioX, yHeader, { width: 172 });
      doc.text("Cantidad", colCantX, yHeader, { width: 66 });
      doc.text("Tipo", colTipoX, yHeader, { width: 80 });
      doc.text("Motivo", colMotivoX, yHeader, { width: colMotivoW });

      const yLinea = yHeader + 18;
      doc
        .moveTo(leftMargin, yLinea)
        .lineTo(rightEdge, yLinea)
        .lineWidth(1)
        .strokeColor("#cbd5e1")
        .stroke();
      doc.y = yLinea + 12;

      doc.fontSize(9).fillColor("#111827").font("Helvetica");
      for (const item of detalles) {
        const hFecha: number = doc.heightOfString(item.fecha, { width: 78 });
        const hHorario: number = doc.heightOfString(item.horario, { width: 172 });
        const hCant: number = doc.heightOfString(item.cantidadTexto, { width: 66 });
        const hTipo: number = doc.heightOfString(item.tipoPermiso, { width: 80 });
        const hMotivo: number = doc.heightOfString(item.motivo, { width: colMotivoW });
        const altoFila = Math.max(hFecha, hHorario, hCant, hTipo, hMotivo, 14);

        asegurarEspacio(altoFila + 16);
        const yFila: number = doc.y;

        doc.text(item.fecha, colFechaX, yFila, { width: 78 });
        doc.text(item.horario, colHorarioX, yFila, { width: 172 });
        doc.text(item.cantidadTexto, colCantX, yFila, { width: 66 });
        doc.text(item.tipoPermiso, colTipoX, yFila, { width: 80 });
        doc.text(item.motivo, colMotivoX, yFila, { width: colMotivoW });

        doc.y = yFila + altoFila + 16;
      }

      doc.y += 16;
    }

    asegurarEspacio(90);
    doc
      .fontSize(11)
      .fillColor("#0f294a")
      .font("Helvetica-Bold")
      .text("Observaciones:", leftMargin);
    doc.y += 10;

    doc.fontSize(10).fillColor("#111827").font("Helvetica");
    doc.text(
      `Días disponibles: ${diasDisponiblesTexto || "—"}`,
      leftMargin,
      doc.y
    );
    doc.y += 10;
    doc.text(`Días tomados: ${diasTotales ?? "—"}`, leftMargin, doc.y);
    doc.y += 10;
    doc.text(
      `Estado: ${estadoEtiqueta} | Constancia: ${sol.estado_constancia || "—"}`,
      leftMargin,
      doc.y
    );

    const obsExtra = limpiarObservacionesParaMostrar(sol.observaciones);
    if (obsExtra) {
      doc.y += 14;
      doc.text(obsExtra, leftMargin, doc.y, {
        width: usableWidth,
      });
    }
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
  const logoPath = resolverRutaLogo();

  return generarPdfBuffer((doc: any) => {
    const pageWidth: number = doc.page.width;
    const leftMargin: number = doc.page.margins.left;
    const rightEdge: number = pageWidth - doc.page.margins.right;

    const yTop = doc.y;
    let yDebajoLogo = yTop;

    if (logoPath) {
      doc.image(logoPath, leftMargin, yTop, {
        fit: [108, 60],
      });
      yDebajoLogo = yTop + 64;
    }

    doc
      .fontSize(9)
      .fillColor("#374151")
      .font("Helvetica")
      .text(
        "Fundación Fondo de Desarrollo Local de Guatemala · Microcrédito para el desarrollo",
        leftMargin,
        yDebajoLogo
      );

    doc.y = doc.y + 12;
    doc
      .moveTo(leftMargin, doc.y)
      .lineTo(rightEdge, doc.y)
      .lineWidth(1.5)
      .strokeColor("#0f294a")
      .stroke();
    doc.moveDown(1.8);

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
      const yInicio: number = doc.y + extraTop;
      doc
        .fontSize(10.5)
        .fillColor("#111827")
        .font("Helvetica")
        .text(etiqueta, labelX, yInicio, { width: valueX - labelX - 12 });
      const yFinEtiqueta: number = doc.y;

      doc
        .fontSize(10.5)
        .fillColor("#111827")
        .font("Helvetica")
        .text(contenido, valueX, yInicio, { width: valueWidth });
      const yFinValor: number = doc.y;

      doc.y = Math.max(yFinEtiqueta, yFinValor) + 18;
    };

    agregarFilaCampo("Nombre del empleado:", datos.nombre);
    agregarFilaCampo("Cargo:", datos.cargo || "—");
    agregarFilaCampo("Ubicación:", datos.ubicacion || "—");
    agregarFilaCampo("Fecha de ingreso:", formatoFecha(datos.fechaIngreso));

    const yPeriodo: number = doc.y;
    doc
      .fontSize(10.5)
      .fillColor("#111827")
      .font("Helvetica")
      .text("Período de vacaciones\ndel:", labelX, yPeriodo, { width: valueX - labelX - 12 });
    const yFinLabelPeriodo: number = doc.y;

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

    const yDias: number = doc.y;
    doc
      .fontSize(10.5)
      .fillColor("#111827")
      .font("Helvetica")
      .text("Días de vacaciones\notorgados:", labelX, yDias, { width: valueX - labelX - 12 });
    const yFinLabelDias: number = doc.y;

    doc
      .fontSize(10.5)
      .fillColor("#111827")
      .font("Helvetica-Bold")
      .text(String(datos.diasOtorgados), valueX, yDias + 10, { width: valueWidth });

    doc.y = Math.max(yFinLabelDias, doc.y) + 34;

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

  console.log(
    `[ReporteZIP] Empleados cargados: ${empleados.length} | Registros de vacaciones cargados: ${registros.length}`
  );

  const fechaCorte =
    (opciones.fechaCorteIso ? parsearFechaUtc(opciones.fechaCorteIso) : null) ??
    new Date(
      Date.UTC(
        new Date().getUTCFullYear(),
        new Date().getUTCMonth(),
        new Date().getUTCDate()
      )
    );

  const fechaHoyTexto = formatoFecha(fechaCorte);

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
    const codigoNorm = normalizarTexto(emp?.codigo_empleado ?? emp?.codigo ?? "");

    const solicitudesEmp = registros
      .filter((r: any) => {
        const rEmpId = Number(
          r?.empleado_id ?? r?.id_empleado ?? r?.colaborador_id ?? r?.usuario_id ?? 0
        );
        if (empId > 0 && rEmpId === empId) return true;
        const rCod = normalizarTexto(r?.codigo_empleado ?? r?.codigo ?? "");
        if (codigoNorm && rCod && rCod === codigoNorm) return true;
        const rNom = normalizarTexto(
          r?.nombre_completo ?? r?.nombre_colaborador ?? r?.nombre ?? ""
        );
        return Boolean(nombreNorm && rNom && rNom === nombreNorm);
      })
      .sort((a: any, b: any) => Number(a?.id ?? 0) - Number(b?.id ?? 0));

    console.log(
      `[ReporteZIP] Colaborador "${nombreCompleto}" (id=${empId}, cod=${codigoNorm || "—"}): ${solicitudesEmp.length} registros encontrados`
    );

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

    const gruposSolicitudes = separarSolicitudesEmpleado(solicitudesEmp);

    for (let idx = 0; idx < gruposSolicitudes.length; idx++) {
      const grupo = gruposSolicitudes[idx];
      const solPrincipal = grupo[0];
      const numSolicitud = idx + 1;
      const diasDisponiblesTexto = resolverDiasDisponiblesTexto({
        sol: solPrincipal,
        grupo,
        emp: emp ?? {},
        diasDisponiblesCalculado: diasDisponibles,
      });
      const fechaSolicitudTexto = resolverFechaSolicitudTexto({
        sol: solPrincipal,
        grupo,
        fallbackHoyTexto: fechaHoyTexto,
      });
      const estadoEtiqueta = resolverEstadoFinal(solPrincipal, grupo);

      const pdfSol = await construirPdfSolicitud(solPrincipal, {
        indice: numSolicitud,
        registrosAgrupados: grupo,
        fechaSolicitudTexto,
        diasDisponiblesTexto,
        estadoEtiqueta,
      });

      archive.append(pdfSol, {
        name: `${carpetaColaborador}/solicitud ${numSolicitud}-${aliasArchivo}.pdf`,
      });

      for (const regItem of grupo) {
        const carpetaExp = path.resolve(
          process.cwd(),
          "uploads",
          "expedientes",
          `Solicitud_${regItem.id}`
        );
        if (regItem.id && fs.existsSync(carpetaExp) && fs.statSync(carpetaExp).isDirectory()) {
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
    }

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