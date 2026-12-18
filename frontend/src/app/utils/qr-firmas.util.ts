export interface ResolverQrParams {
  nombre?: string | null;
  codigoEmpleado?: string | number | null;
  sucursal?: string | null;
}

const CARPETAS_QR_SUCURSAL: Record<string, string> = {
  'oficinas central': 'QR Oficinas Central',
  'oficina central': 'QR Oficinas Central',
  'central': 'QR Oficinas Central',
  'chimaltenango': 'QR sucursal de Chimaltenango',
  'sucursal de chimaltenango': 'QR sucursal de Chimaltenango',
  'mazatenango': 'QR sucursal de Mazatenango',
  'sucursal de mazatenango': 'QR sucursal de Mazatenango',
  'quetzaltenango': 'QR Sucursal de Quetzaltenango',
  'sucursal de quetzaltenango': 'QR Sucursal de Quetzaltenango',
};

export function normalizarTextoQr(valor?: string | number | null): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(lcda?\.?|licda?\.?|lic\.?|ing\.?|mgtr\.?|sr\.?|sra\.)\b/gi, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function resolverCarpetaQrSucursal(sucursal?: string | null): string {
  const norm = normalizarTextoQr(sucursal);
  if (!norm) return 'QR Oficinas Central';

  if (CARPETAS_QR_SUCURSAL[norm]) {
    return CARPETAS_QR_SUCURSAL[norm];
  }

  for (const [clave, carpeta] of Object.entries(CARPETAS_QR_SUCURSAL)) {
    if (norm.includes(clave)) return carpeta;
  }

  return 'QR Oficinas Central';
}

export function obtenerCandidatosQr({
  nombre,
  codigoEmpleado,
  sucursal,
}: ResolverQrParams): string[] {
  const carpeta = resolverCarpetaQrSucursal(sucursal);
  const carpetaCodificada = carpeta
    .split('/')
    .map((p) => encodeURIComponent(p))
    .join('/');

  const partesNombre = normalizarTextoQr(nombre)
    .split(' ')
    .filter(Boolean);

  const candidatos: string[] = [];

  if (partesNombre.length > 0) {
    const primerNombre = partesNombre[0];
    const compactado = partesNombre.join('');
    const conGuion = partesNombre.join('-');
    const pascal = partesNombre
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
      .join('');

    for (const variante of [compactado, pascal, conGuion, primerNombre]) {
      const ruta = `/QR/${carpetaCodificada}/qr-${variante}.png`;
      if (!candidatos.includes(ruta)) candidatos.push(ruta);
    }
  }

  if (
    codigoEmpleado !== undefined &&
    codigoEmpleado !== null &&
    String(codigoEmpleado).trim() !== ''
  ) {
    const cod = normalizarTextoQr(codigoEmpleado).replace(/\s+/g, '-');
    const rutaCod = `/QR/${carpetaCodificada}/qr-${cod}.png`;
    if (!candidatos.includes(rutaCod)) candidatos.push(rutaCod);
  }

  return candidatos;
}

export function resolverQrAbsoluto(rutaRelativa?: string | null): string {
  if (!rutaRelativa) return '';
  if (/^https?:\/\//i.test(rutaRelativa) || rutaRelativa.startsWith('data:')) {
    return rutaRelativa;
  }
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const limp = rutaRelativa.startsWith('/') ? rutaRelativa : `/${rutaRelativa}`;
  return `${origin}${limp}`;
}