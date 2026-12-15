import { pool } from "../config/database.ts";
import type { RowDataPacket, ResultSetHeader } from "mysql2/promise";

export class UsuarioRepository {
  private tieneColumnaActivoCache: boolean | null = null;

  private async tieneColumnaActivo(): Promise<boolean> {
    if (this.tieneColumnaActivoCache !== null) {
      return this.tieneColumnaActivoCache;
    }

    try {
      const [rows] = await pool.query<RowDataPacket[]>(
        "SHOW COLUMNS FROM usuarios LIKE 'activo'"
      );
      const existe = Array.isArray(rows) && rows.length > 0;
      this.tieneColumnaActivoCache = existe;
      return existe;
    } catch {
      this.tieneColumnaActivoCache = false;
      return false;
    }
  }

  async buscarPorCodigo(codigo_empleado: string | number) {
    const codigoLimpio = String(codigo_empleado).trim();
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         u.*,
         e.*,
         u.id AS id,
         u.id AS usuario_id,
         e.id AS empleado_registro_id,
         u.codigo_empleado AS codigo_empleado,
         e.lugar AS sucursal
       FROM usuarios u
       LEFT JOIN empleados e
         ON e.id = u.empleado_id
         OR TRIM(CAST(e.codigo_empleado AS CHAR)) = TRIM(CAST(u.codigo_empleado AS CHAR))
       WHERE TRIM(CAST(u.codigo_empleado AS CHAR)) = ?
          OR TRIM(CAST(e.codigo_empleado AS CHAR)) = ?
       LIMIT 1`,
      [codigoLimpio, codigoLimpio]
    );
    return rows[0] ?? null;
  }

  async buscarPorId(id: number) {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         u.*,
         e.*,
         u.id AS id,
         u.id AS usuario_id,
         e.id AS empleado_registro_id,
         u.codigo_empleado AS codigo_empleado,
         e.lugar AS sucursal
       FROM usuarios u
       LEFT JOIN empleados e
         ON e.id = u.empleado_id
         OR TRIM(CAST(e.codigo_empleado AS CHAR)) = TRIM(CAST(u.codigo_empleado AS CHAR))
       WHERE u.id = ?
       LIMIT 1`,
      [id]
    );
    return rows[0] ?? null;
  }

  async listar() {
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
         u.*,
         e.*,
         u.id AS id,
         u.id AS usuario_id,
         e.id AS empleado_registro_id,
         u.codigo_empleado AS codigo_empleado,
         e.lugar AS sucursal
       FROM usuarios u
       LEFT JOIN empleados e
         ON e.id = u.empleado_id
         OR TRIM(CAST(e.codigo_empleado AS CHAR)) = TRIM(CAST(u.codigo_empleado AS CHAR))`
    );
    return rows;
  }

  async crear(datos: Record<string, unknown>) {
    const codigo = String(datos.codigo_empleado ?? "").trim();
    const clave = String(datos.password_hash ?? datos.contrasena ?? "");
    const estado = String(datos.estado_cuenta ?? "activo");

    const [result] = await pool.query<ResultSetHeader>(
      "INSERT INTO usuarios (codigo_empleado, contrasena, estado_cuenta) VALUES (?, ?, ?)",
      [codigo, clave, estado]
    );
    return { id: result.insertId, codigo_empleado: codigo, estado_cuenta: estado };
  }

  async actualizar(id: number, datos: Record<string, unknown>) {
    const actual = await this.buscarPorId(id);
    if (!actual) return null;

    const codigo =
      datos.codigo_empleado !== undefined
        ? String(datos.codigo_empleado).trim()
        : actual.codigo_empleado;
    const clave =
      datos.password !== undefined ||
      datos.password_hash !== undefined ||
      datos.contrasena !== undefined
        ? String(datos.password ?? datos.password_hash ?? datos.contrasena)
        : (actual.contrasena ?? actual.password_hash);
    const estado =
      datos.estado_cuenta !== undefined
        ? String(datos.estado_cuenta)
        : actual.estado_cuenta;

    await pool.query<ResultSetHeader>(
      "UPDATE usuarios SET codigo_empleado = ?, contrasena = ?, estado_cuenta = ? WHERE id = ?",
      [codigo, clave, estado, id]
    );

    if (datos.activo !== undefined && (await this.tieneColumnaActivo())) {
      await pool.query<ResultSetHeader>(
        "UPDATE usuarios SET activo = ? WHERE id = ?",
        [Boolean(datos.activo) ? 1 : 0, id]
      );
    }

    return await this.buscarPorId(id);
  }

  async cambiarEstado(id: number, bloqueado: boolean) {
    const actual = await this.buscarPorId(id);
    if (!actual) return null;

    const nuevoEstado = bloqueado ? "bloqueado" : "activo";
    const activoValor = bloqueado ? 0 : 1;

    await pool.query<ResultSetHeader>(
      "UPDATE usuarios SET estado_cuenta = ? WHERE id = ?",
      [nuevoEstado, id]
    );

    if (await this.tieneColumnaActivo()) {
      await pool.query<ResultSetHeader>(
        "UPDATE usuarios SET activo = ? WHERE id = ?",
        [activoValor, id]
      );
    }

    return await this.buscarPorId(id);
  }

  async bloquear(id: number) {
    return await this.cambiarEstado(id, true);
  }

  async activar(id: number) {
    return await this.cambiarEstado(id, false);
  }

  async eliminar(id: number) {
    const actual = await this.buscarPorId(id);
    if (!actual) return null;

    await pool.query<ResultSetHeader>(
      "UPDATE usuarios SET estado_cuenta = 'bloqueado' WHERE id = ?",
      [id]
    );

    if (await this.tieneColumnaActivo()) {
      await pool.query<ResultSetHeader>(
        "UPDATE usuarios SET activo = 0 WHERE id = ?",
        [id]
      );
    }

    return await this.buscarPorId(id);
  }
}