import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const META_SHEETS = new Set([
  'Reporte General',
  'Resumen',
  'Desv. Periodos',
  'Vacaciones a HOY',
  'Desvinculaciones',
  'Formato',
]);

const cellText = (val) => {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') {
    if (Array.isArray(val.richText)) {
      return val.richText.map((part) => part.text || '').join('').trim();
    }
    if (val.text !== undefined && val.text !== null) return String(val.text).trim();
    if (val.result !== undefined && val.result !== null) return cellText(val.result);
    if (val instanceof Date && !Number.isNaN(val.getTime())) {
      return val.toISOString().slice(0, 10);
    }
  }
  return String(val).trim();
};

const toDateStr = (val) => {
  const raw =
    val && typeof val === 'object' && val.result !== undefined && val.result !== null
      ? val.result
      : val;
  if (!raw) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
};

const normName = (s) =>
  cellText(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');

const firstAndLastKey = (norm) => {
  const parts = norm.split(' ').filter(Boolean);
  if (parts.length < 2) return '';
  return `${parts[0]}|${parts[parts.length - 1]}`;
};

async function main() {
  const xlsxPath = process.argv[2];
  if (!xlsxPath) throw new Error('Falta la ruta del .xlsx');

  // 1. Cargar Correos.xlsx (col 3 = Nombre, col 5 = Correo)
  const correosExact = new Map();
  const correosByPair = new Map();
  const correosPath = path.resolve(__dirname, '..', 'Correos.xlsx');
  if (fs.existsSync(correosPath)) {
    const cWb = new ExcelJS.Workbook();
    await cWb.xlsx.readFile(correosPath);
    cWb.worksheets[0].eachRow((row, r) => {
      if (r <= 1) return;
      const nombre = normName(row.getCell(3).value);
      const correo = cellText(row.getCell(5).value).toLowerCase();
      if (!nombre || !correo) return;
      correosExact.set(nombre, correo);

      const pair = firstAndLastKey(nombre);
      if (pair) {
        const list = correosByPair.get(pair) || [];
        list.push(correo);
        correosByPair.set(pair, list);
      }
    });
  }

  const resolveCorreo = (nombreRaw) => {
    const norm = normName(nombreRaw);
    if (correosExact.has(norm)) return correosExact.get(norm);
    const pair = firstAndLastKey(norm);
    const candidates = pair ? correosByPair.get(pair) || [] : [];
    const unique = [...new Set(candidates)];
    return unique.length === 1 ? unique[0] : null;
  };

  // 2. Cargar Vacaciones a HOY (col 2=No, 3=Empleado, 4=DPI, 5=Prueba, 6=Ingreso, 14=Lugar)
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(xlsxPath);

  const hoyMap = new Map();
  const wsHoy = wb.getWorksheet('Vacaciones a HOY');
  if (wsHoy) {
    wsHoy.eachRow((row, r) => {
      if (r <= 2) return;
      const noRaw = row.getCell(2).value;
      const no = typeof noRaw === 'number' ? Math.trunc(noRaw) : Number(cellText(noRaw));
      const nombre = cellText(row.getCell(3).value);
      if (Number.isFinite(no) && no > 0 && nombre) {
        hoyMap.set(normName(nombre), {
          codigo: String(no),
          dpi: cellText(row.getCell(4).value) || 'SIN-DPI',
          fechaPrueba: toDateStr(row.getCell(5).value),
          fechaIngreso: toDateStr(row.getCell(6).value),
          lugar: cellText(row.getCell(14).value) || 'Oficinas Centrales',
        });
      }
    });
  }

  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'fdl_Guatemala',
    charset: 'utf8mb4',
  });

  const [roles] = await conn.query('SELECT id, nombre FROM roles');
  const rolColabId = roles.find((r) => r.nombre === 'COLABORADOR')?.id ?? null;

  let procesados = 0;

  for (const ws of wb.worksheets) {
    if (META_SHEETS.has(ws.name)) continue;

    let nombre = ws.name;
    let puesto = 'Por definir';
    let lugar = null;
    let fechaIngreso = null;
    let fechaEgreso = null;

    for (let r = 1; r <= 6; r++) {
      const row = ws.getRow(r);
      const c1 = normName(row.getCell(1).value);
      const c2 = cellText(row.getCell(2).value);
      const c6 = normName(row.getCell(6).value);
      const c7 = row.getCell(7).value;

      if (c1 === 'nombre' && c2) nombre = c2;
      if (c1 === 'puesto' && c2) puesto = c2;
      if (c1.startsWith('sucursal') && c2) lugar = c2;
      if (c6 === 'ingreso' && c7) fechaIngreso = toDateStr(c7);
      if (c6 === 'egreso' && c7) fechaEgreso = toDateStr(c7);
    }

    const baseHoy = hoyMap.get(normName(nombre)) || {};
    const codigo = baseHoy.codigo || `HOJA-${normName(ws.name).replace(/[^a-z0-9]+/g, '_').slice(0, 14)}`;
    const dpi = baseHoy.dpi || 'SIN-DPI';
    const lugarFinal = lugar || baseHoy.lugar || 'Oficinas Centrales';
    const ingresoFinal = fechaIngreso || baseHoy.fechaIngreso || '2026-01-01';
    const correo = resolveCorreo(nombre);
    const estado = fechaEgreso ? 'Egresado' : 'Activo';

    await conn.beginTransaction();
    try {
      await conn.execute(
        `INSERT INTO empleados (
          codigo_empleado, correo, dpi_empleado, nombre_completo, puesto, lugar,
          fecha_ingreso, fecha_ingreso_prueba, fecha_egreso, estado
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          correo = COALESCE(VALUES(correo), correo),
          dpi_empleado = VALUES(dpi_empleado),
          nombre_completo = VALUES(nombre_completo),
          puesto = VALUES(puesto),
          lugar = VALUES(lugar),
          fecha_ingreso = VALUES(fecha_ingreso),
          fecha_ingreso_prueba = VALUES(fecha_ingreso_prueba),
          fecha_egreso = VALUES(fecha_egreso),
          estado = VALUES(estado)`,
        [codigo, correo, dpi, nombre, puesto, lugarFinal, ingresoFinal, baseHoy.fechaPrueba || null, fechaEgreso, estado]
      );

      const [[emp]] = await conn.execute(
        'SELECT id FROM empleados WHERE codigo_empleado = ? LIMIT 1',
        [codigo]
      );

      const [[usrExist]] = await conn.execute(
        'SELECT id FROM usuarios WHERE codigo_empleado = ? LIMIT 1',
        [codigo]
      );

      let usuarioId = usrExist?.id;
      if (!usuarioId) {
        const hash = await bcrypt.hash(`FFDL-${codigo}-2026!`, 10);
        const [insUsr] = await conn.execute(
          `INSERT INTO usuarios (empleado_id, codigo_empleado, nombre_empleados, password_hash, rol_id, activo)
           VALUES (?, ?, ?, ?, ?, 1)`,
          [emp.id, codigo, nombre.slice(0, 100), hash, rolColabId]
        );
        usuarioId = insUsr.insertId;
        if (rolColabId) {
          await conn.execute(
            'INSERT IGNORE INTO usuario_roles (usuario_id, rol_id) VALUES (?, ?)',
            [usuarioId, rolColabId]
          );
        }
      } else {
        await conn.execute(
          'UPDATE usuarios SET empleado_id = ?, nombre_empleados = ? WHERE id = ?',
          [emp.id, nombre.slice(0, 100), usuarioId]
        );
      }

      await conn.commit();
      procesados++;
    } catch (err) {
      await conn.rollback();
      console.error(`Error en hoja "${ws.name}":`, err.message);
    }
  }

  console.log(`Hojas procesadas: ${procesados}`);
  await conn.end();
}

main().catch(console.error);