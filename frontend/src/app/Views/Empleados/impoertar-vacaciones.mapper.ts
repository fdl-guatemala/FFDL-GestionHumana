export interface ColaboradorVacacionesFila {
  codigo: string;
  nombre_completo: string;
  correo: string;
  dpi: string;
  fecha_ingreso: string;
  dias_laborados: number;
  dias_obtenidos: number;
  dias_tomados: number;
  dias_disponibles: number;
  sucursal: string;
  periodos_cumplidos: number;
}

export function normalizarFecha(valor: unknown): string {
  if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
    const dia = String(valor.getUTCDate()).padStart(2, '0');
    const mes = String(valor.getUTCMonth() + 1).padStart(2, '0');
    const anio = valor.getUTCFullYear();
    return `${anio}-${mes}-${dia}`;
  }

  const texto = String(valor ?? '').trim();
  if (!texto) return '';

  const partesBarra = texto.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (partesBarra) {
    const [, dia, mes, anio] = partesBarra;
    return `${anio}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
  }

  const partesGuion = texto.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (partesGuion) {
    const [, anio, mes, dia] = partesGuion;
    return `${anio}-${mes.padStart(2, '0')}-${dia.padStart(2, '0')}`;
  }

  return texto;
}

export function mapearFilaVacacionesHoy(
  row: Record<string, unknown>
): ColaboradorVacacionesFila {
  return {
    codigo: String(row['No'] ?? '').trim(),
    nombre_completo: String(row['Empleado'] ?? '').trim(),
    correo: String(row['Correos'] ?? '').trim().toLowerCase(),
    dpi: String(row['Número de DPI'] ?? '').trim(),
    fecha_ingreso: normalizarFecha(row['Fecha de ingreso']),
    dias_laborados: Number(row['Días Laborados'] ?? 0) || 0,
    dias_obtenidos: Number(row['Dias de vacaciones obtenidos'] ?? 0) || 0,
    dias_tomados: Number(row['Días tomados'] ?? 0) || 0,
    dias_disponibles: Number(row['Días disponibles'] ?? 0) || 0,
    sucursal: String(row['Lugar'] ?? '').trim(),
    periodos_cumplidos: Number(row['Numero de periodos cumplidos'] ?? 0) || 0,
  };
}