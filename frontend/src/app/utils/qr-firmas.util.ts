export interface ResolverQrParams {
  nombre?: string | null;
  codigoEmpleado?: string | number | null;
  sucursal?: string | null;
}

const CARPETAS_QR_SUCURSAL: Record<string, string> = {
  "oficinas central": "QR Oficina Central",
  "oficina central": "QR Oficina Central",
  "central": "QR Oficina Central",
  "of central": "QR Oficina Central",

  "chimaltenango": "QR sucursal de Chimaltenango",
  "sucursal de chimaltenango": "QR sucursal de Chimaltenango",
  "sucursal chimaltenango": "QR sucursal de Chimaltenango",
  "chimal": "QR sucursal de Chimaltenango",

  "mazatenango": "QR Sucursal de Mazatenango",
  "sucursal de mazatenango": "QR Sucursal de Mazatenango",
  "sucursal mazatenango": "QR Sucursal de Mazatenango",
  "maza": "QR Sucursal de Mazatenango",

  "quetzaltenango": "QR Sucursal de Quetzaltenango",
  "sucursal de quetzaltenango": "QR Sucursal de Quetzaltenango",
  "sucursal quetzaltenango": "QR Sucursal de Quetzaltenango",
  "xela": "QR Sucursal de Quetzaltenango",
};

const TODAS_LAS_CARPETAS_QR = [
  "QR Oficina Central",
  "QR sucursal de Chimaltenango",
  "QR Sucursal de Mazatenango",
  "QR Sucursal de Quetzaltenango",
];

const EXTENSIONES_QR_MINUS = [".png", ".jpg", ".jpeg", ".webp"];
const EXTENSIONES_QR_MAYUS = [".PNG", ".JPG", ".JPEG", ".WEBP"];

const CONECTORES_NOMBRE = new Set(["de", "del", "la", "las", "los", "y"]);

const ALIAS_QR_PERSONA: Record<string, string[]> = {
  consejo: ["consejo", "eva", "iliana", "gloria"],
  rosa: ["rosa", "andrea", "rosa andrea", "rosa pellecer"],
};

export function normalizarTextoQr(valor?: string | number | null): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\b(lcda?\.?|licda?\.?|lic\.?|ing\.?|mgtr\.?|sr\.?|sra\.?)\b/gi, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function resolverCarpetaQrSucursal(sucursal?: string | null): string {
  const norm = normalizarTextoQr(sucursal);
  if (!norm) return "QR Oficina Central";
  if (CARPETAS_QR_SUCURSAL[norm]) return CARPETAS_QR_SUCURSAL[norm];
  for (const [clave, carpeta] of Object.entries(CARPETAS_QR_SUCURSAL)) {
    if (norm.includes(clave)) return carpeta;
  }
  return "QR Oficina Central";
}

function tokenizarSinConectores(texto: string): string[] {
  return normalizarTextoQr(texto)
    .split(" ")
    .filter((p) => p.length > 0 && !CONECTORES_NOMBRE.has(p));
}

function construirVariantesArchivo(texto: string): string[] {
  const partes = tokenizarSinConectores(texto);
  if (partes.length === 0) return [];

  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const primero = partes[0];
  const variantes = new Set<string>([
    cap(primero),
    primero,
    partes.map(cap).join(""),
    partes.join(""),
    partes.join("-"),
    partes.join("_"),
  ]);

  for (let i = 1; i < partes.length; i++) {
    const token = partes[i];
    variantes.add(cap(token));
    variantes.add(token);

    variantes.add(`${cap(primero)}${cap(token)}`);
    variantes.add(`${primero}${token}`);
    variantes.add(`${primero}-${token}`);
    variantes.add(`${primero}_${token}`);
  }

  return Array.from(variantes);
}

function construirVariantesConAcento(texto: string): string[] {
  const partes = String(texto ?? "")
    .replace(/\b(lcda?\.?|licda?\.?|lic\.?|ing\.?|mgtr\.?|sr\.?|sra\.?)\b/gi, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0 && !CONECTORES_NOMBRE.has(p.toLowerCase()));

  if (partes.length === 0) return [];

  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  const variantes = new Set<string>();

  for (const parte of partes) {
    variantes.add(cap(parte));
    variantes.add(parte.toLowerCase());
  }

  return Array.from(variantes);
}

export function obtenerCandidatosQr(
  { nombre, codigoEmpleado, sucursal }: ResolverQrParams,
  opciones: { soloSucursal?: boolean } = {}
): string[] {
  const carpetaPrincipal = resolverCarpetaQrSucursal(sucursal);
  const carpetasOrdenadas = opciones.soloSucursal
    ? [carpetaPrincipal]
    : [
        carpetaPrincipal,
        ...TODAS_LAS_CARPETAS_QR.filter((c) => c !== carpetaPrincipal),
      ];

  const textoNorm = normalizarTextoQr(nombre);
  const variantes = new Set<string>(construirVariantesArchivo(nombre ?? ""));
  const variantesConAcento = new Set<string>(construirVariantesConAcento(nombre ?? ""));

  for (const [clave, aliases] of Object.entries(ALIAS_QR_PERSONA)) {
    if (textoNorm.includes(clave)) {
      for (const alias of aliases) {
        for (const v of construirVariantesArchivo(alias)) variantes.add(v);
        for (const v of construirVariantesConAcento(alias)) variantesConAcento.add(v);
      }
    }
  }

  const candidatos: string[] = [];
  const vistos = new Set<string>();
  const agregar = (ruta: string) => {
    if (!vistos.has(ruta)) {
      vistos.add(ruta);
      candidatos.push(ruta);
    }
  };

  for (const carpeta of carpetasOrdenadas) {
    const carpetaCodificada = carpeta
      .split("/")
      .map((p) => encodeURIComponent(p))
      .join("/");

    // 1) Variantes normalizadas sin acento + extensiones en minúscula
    for (const variante of variantes) {
      for (const ext of EXTENSIONES_QR_MINUS) {
        agregar(`/QR/${carpetaCodificada}/qr-${variante}${ext}`);
        agregar(`/QR/${carpetaCodificada}/${variante}${ext}`);
      }
    }

    // 2) Código de empleado
    if (
      codigoEmpleado !== undefined &&
      codigoEmpleado !== null &&
      String(codigoEmpleado).trim() !== ""
    ) {
      const cod = normalizarTextoQr(codigoEmpleado).replace(/\s+/g, "-");
      for (const ext of EXTENSIONES_QR_MINUS) {
        agregar(`/QR/${carpetaCodificada}/qr-${cod}${ext}`);
        agregar(`/QR/${carpetaCodificada}/${cod}${ext}`);
      }
    }

    // 3) Variantes con acento original (sin doble encodeURIComponent)
    for (const variante of variantesConAcento) {
      for (const ext of EXTENSIONES_QR_MINUS) {
        agregar(`/QR/${carpetaCodificada}/qr-${variante}${ext}`);
        agregar(`/QR/${carpetaCodificada}/${variante}${ext}`);
      }
    }

    // 4) Respaldo: extensiones en mayúsculas
    for (const variante of variantes) {
      for (const ext of EXTENSIONES_QR_MAYUS) {
        agregar(`/QR/${carpetaCodificada}/qr-${variante}${ext}`);
        agregar(`/QR/${carpetaCodificada}/${variante}${ext}`);
      }
    }
  }

  return candidatos;
}

export function resolverQrPrincipal(params: ResolverQrParams): string {
  return obtenerCandidatosQr(params)[0] ?? "";
}

export function resolverQrAbsoluto(rutaRelativa?: string | null): string {
  if (!rutaRelativa) return "";
  if (/^https?:\/\//i.test(rutaRelativa) || rutaRelativa.startsWith("data:")) {
    return rutaRelativa;
  }
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const limp = rutaRelativa.startsWith("/") ? rutaRelativa : `/${rutaRelativa}`;
  return `${origin}${limp}`;
}

export async function cargarQrComoDataUrl(
  candidatos: string[]
): Promise<{ dataUrl: string | null; rutaUsada: string | null }> {
  for (const ruta of candidatos) {
    if (ruta.startsWith("data:")) {
      return { dataUrl: ruta, rutaUsada: ruta };
    }
    try {
      const res = await fetch(resolverQrAbsoluto(ruta));
      if (!res.ok) continue;
      const blob = await res.blob();
      if (blob.type && !blob.type.startsWith("image/")) continue;
      const dataUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () =>
          resolve(typeof reader.result === "string" ? reader.result : null);
        reader.readAsDataURL(blob);
      });
      if (dataUrl) return { dataUrl, rutaUsada: ruta };
    } catch {
      // Siguiente candidato
    }
  }
  return { dataUrl: null, rutaUsada: null };
}

export function diagnosticarCandidatosQr(params: ResolverQrParams): string[] {
  const candidatos = obtenerCandidatosQr(params);
  console.debug("[QR-FIRMAS] Candidatos para", params, candidatos);
  return candidatos;
}