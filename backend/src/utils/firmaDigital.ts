import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface QrColaboradorResultado {
  rutaRelativa: string | null;
  dataUrl: string | null;
}

const CARPETAS_QR = [
  "QR Oficina Central",
  "QR sucursal de Chimaltenango",
  "QR Sucursal de Mazatenango",
  "QR Sucursal de Quetzaltenango",
];

const EXTENSIONES = [".png", ".jpg", ".jpeg", ".webp"];

function normalizarNombre(valor?: string | number | null): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(lcda?\.?|licda?\.?|lic\.?|ing\.?|mgtr\.?|sr\.?|sra\.?)\b/gi, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function resolverBaseQrDir(): string | null {
  const candidatos = [
    process.env.QR_PUBLIC_DIR ? path.resolve(process.env.QR_PUBLIC_DIR) : null,
    path.resolve(process.cwd(), "../frontend/public/QR"),
    path.resolve(process.cwd(), "frontend/public/QR"),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidatos) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

function construirVariantes(params: {
  nombre?: string | null;
  codigoEmpleado?: string | number | null;
}): string[] {
  const variantes = new Set<string>();
  const norm = normalizarNombre(params.nombre);
  const partes = norm.split(" ").filter(Boolean);

  if (partes.length > 0) {
    const primero = partes[0];
    variantes.add(primero);
    variantes.add(primero.charAt(0).toUpperCase() + primero.slice(1));

    if (partes.length >= 2) {
      variantes.add(`${partes[0]}${partes[1]}`);
      variantes.add(
        `${partes[0].charAt(0).toUpperCase() + partes[0].slice(1)}${
          partes[1].charAt(0).toUpperCase() + partes[1].slice(1)
        }`
      );
      variantes.add(`${partes[0]}-${partes[1]}`);
    }
  }

  if (params.codigoEmpleado !== undefined && params.codigoEmpleado !== null) {
    const cod = normalizarNombre(params.codigoEmpleado).replace(/\s+/g, "-");
    if (cod) variantes.add(cod);
  }

  return Array.from(variantes).filter((v) => /^[a-zA-Z0-9-]+$/.test(v));
}

export function generarHashFirma(datos: unknown): string {
  const texto = typeof datos === "string" ? datos : JSON.stringify(datos ?? {});
  return crypto.createHash("sha256").update(texto).digest("hex");
}

export function resolverQrColaboradorArchivo(params: {
  nombre?: string | null;
  codigoEmpleado?: string | number | null;
  lugar?: string | null;
}): QrColaboradorResultado {
  const baseDir = resolverBaseQrDir();
  if (!baseDir) {
    return { rutaRelativa: null, dataUrl: null };
  }

  const variantes = construirVariantes(params);
  if (variantes.length === 0) {
    return { rutaRelativa: null, dataUrl: null };
  }

  const lugarNorm = normalizarNombre(params.lugar);
  const carpetasOrdenadas = [...CARPETAS_QR].sort((a, b) => {
    const aMatch = lugarNorm && normalizarNombre(a).includes(lugarNorm) ? -1 : 0;
    const bMatch = lugarNorm && normalizarNombre(b).includes(lugarNorm) ? -1 : 0;
    return aMatch - bMatch;
  });

  for (const carpeta of carpetasOrdenadas) {
    const carpetaResuelta = path.resolve(baseDir, carpeta);
    if (!carpetaResuelta.startsWith(baseDir)) continue;

    for (const variante of variantes) {
      for (const ext of EXTENSIONES) {
        const rutaFisica = path.join(carpetaResuelta, `qr-${variante}${ext}`);
        if (!rutaFisica.startsWith(carpetaResuelta)) continue;

        if (fs.existsSync(rutaFisica)) {
          const mime =
            ext === ".jpg" || ext === ".jpeg"
              ? "image/jpeg"
              : ext === ".webp"
                ? "image/webp"
                : "image/png";
          const base64 = fs.readFileSync(rutaFisica).toString("base64");
          const carpetaUrl = encodeURIComponent(carpeta);
          return {
            rutaRelativa: `/QR/${carpetaUrl}/qr-${variante}${ext}`,
            dataUrl: `data:${mime};base64,${base64}`,
          };
        }
      }
    }
  }

  return { rutaRelativa: null, dataUrl: null };
}