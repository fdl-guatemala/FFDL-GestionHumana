import crypto from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { UsuarioRepository } from "../repositories/UsuarioRepository.ts";

interface RegistroUsuario {
  id?: number | string;
  codigo_empleado?: string | number | null;
  password_hash?: string | null;
  contrasena?: string | null;
  password?: string | null;
  clave?: string | null;
  pin?: string | null;
  estado_cuenta?: string | null;
  activo?: boolean | number | string | null;
  [key: string]: unknown;
}

export class UsuarioService {
  private readonly repo: UsuarioRepository;

  constructor(repo = new UsuarioRepository()) {
    this.repo = repo;
  }

  private async verificarClave(
    claveIngresada: string,
    claveGuardada: string
  ): Promise<boolean> {
    if (!claveGuardada || !claveIngresada) return false;

    if (/^\$2[aby]\$\d{2}\$/.test(claveGuardada)) {
      try {
        const modName = "bcryptjs";
        const bcryptjs = await import(/* @vite-ignore */ modName).catch(() => null);
        if (bcryptjs?.compare) {
          return await bcryptjs.compare(claveIngresada, claveGuardada);
        }
      } catch {
        // Continúa si no está bcryptjs
      }

      try {
        const modName = "bcrypt";
        const bcrypt = await import(/* @vite-ignore */ modName).catch(() => null);
        if (bcrypt?.compare) {
          return await bcrypt.compare(claveIngresada, claveGuardada);
        }
      } catch {
        // Continúa si no está bcrypt
      }
    }

    // Verifica formato `${salt}:${derivedKeyHex}` generado con scryptSync
    const partes = claveGuardada.split(":");
    if (partes.length === 2 && partes[0] && partes[1] && /^[0-9a-fA-F]+$/.test(partes[1])) {
      const [salt, keyHex] = partes;
      const keyBuffer = Buffer.from(keyHex, "hex");
      const derivedBuffer = crypto.scryptSync(claveIngresada, salt, keyBuffer.length);
      if (keyBuffer.length === derivedBuffer.length) {
        return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
      }
    }

    return claveGuardada.trim() === claveIngresada.trim() || claveGuardada === claveIngresada;
  }

  private limpiarDatosSensibles(usuario: RegistroUsuario) {
    const {
      password_hash: _p,
      contrasena: _c,
      password: _pw,
      clave: _cl,
      pin: _pn,
      ...usuarioSeguro
    } = usuario;
    return usuarioSeguro;
  }

  private usuarioEstaBloqueado(usuario: RegistroUsuario): boolean {
    if (usuario.activo !== undefined && usuario.activo !== null) {
      const activoNorm = String(usuario.activo).trim().toLowerCase();
      if (
        usuario.activo === false ||
        usuario.activo === 0 ||
        activoNorm === "0" ||
        activoNorm === "false"
      ) {
        return true;
      }
    }

    const estadoNormalizado = String(usuario.estado_cuenta ?? "activo")
      .trim()
      .toLowerCase();

    if (
      estadoNormalizado &&
      estadoNormalizado !== "activo" &&
      estadoNormalizado !== "1" &&
      estadoNormalizado !== "true"
    ) {
      return true;
    }

    return false;
  }

  async login(codigo_empleado: string, clave: string) {
    const codigoLimpio = String(codigo_empleado ?? "").trim();
    const claveLimpia = String(clave ?? "");

    if (!codigoLimpio || !claveLimpia) {
      throw new Error("Debes ingresar tu código de empleado y contraseña");
    }

    const rawUsuario = (await this.repo.buscarPorCodigo(codigoLimpio)) as
      | RegistroUsuario
      | RegistroUsuario[]
      | null
      | undefined;

    const usuario = Array.isArray(rawUsuario) ? rawUsuario[0] : rawUsuario;

    if (!usuario || typeof usuario !== "object") {
      console.warn(`[UsuarioService.login] No se encontró usuario con código: "${codigoLimpio}"`);
      throw new Error("Usuario no encontrado");
    }

    if (this.usuarioEstaBloqueado(usuario)) {
      throw new Error(
        "El usuario se encuentra bloqueado/desactivado. Contacta a Gestión Humana."
      );
    }

    const passwordGuardada = String(
      usuario.password_hash ??
        usuario.contrasena ??
        usuario.password ??
        usuario.clave ??
        usuario.pin ??
        ""
    );

    const claveValida = await this.verificarClave(claveLimpia, passwordGuardada);
    if (!claveValida) {
      console.warn(
        `[UsuarioService.login] Contraseña incorrecta para código: "${codigoLimpio}" (tiene clave guardada: ${Boolean(passwordGuardada)})`
      );
      throw new Error("Contraseña incorrecta");
    }

    return {
      exito: true,
      mensaje: "Inicio de sesión exitoso",
      usuario: this.limpiarDatosSensibles(usuario),
    };
  }

  async solicitarRecuperacionPassword(codigo_empleado: string) {
    const codigoLimpio = String(codigo_empleado ?? "").trim();
    if (!codigoLimpio) {
      throw new Error("Debes ingresar tu código de empleado");
    }

    const rawUsuario = (await this.repo.buscarPorCodigo(codigoLimpio)) as
      | RegistroUsuario
      | RegistroUsuario[]
      | null
      | undefined;

    const usuario = Array.isArray(rawUsuario) ? rawUsuario[0] : rawUsuario;
    if (!usuario || typeof usuario !== "object" || !usuario.id) {
      throw new Error("Usuario no encontrado");
    }

    if (this.usuarioEstaBloqueado(usuario)) {
      throw new Error(
        "El usuario se encuentra bloqueado/desactivado. Contacta a Gestión Humana."
      );
    }

    const codigoToken = String(crypto.randomInt(100000, 999999));
    const tokenHash = crypto
      .createHash("sha256")
      .update(codigoToken)
      .digest("hex");

    const { pool } = await import("../config/database.ts");
    await pool.query(
      `UPDATE recuperacion_password
       SET usado = 1
       WHERE usuario_id = ? AND usado = 0`,
      [Number(usuario.id)]
    );

    await pool.query(
      `INSERT INTO recuperacion_password (
        usuario_id,
        codigo_empleado,
        token,
        expira_en,
        usado
      ) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 15 MINUTE), 0)`,
      [Number(usuario.id), codigoLimpio, tokenHash]
    );

    return {
      exito: true,
      mensaje: "Se generó tu código de recuperación (vigente por 15 minutos).",
      codigo_recuperacion: codigoToken,
    };
  }

  async restablecerPassword(
    codigo_empleado: string,
    token: string,
    nueva_password: string
  ) {
    const codigoLimpio = String(codigo_empleado ?? "").trim();
    const tokenLimpio = String(token ?? "").trim();
    const claveNueva = String(nueva_password ?? "");

    if (!codigoLimpio || !tokenLimpio || !claveNueva.trim()) {
      throw new Error(
        "Debes ingresar el código de empleado, el código de verificación y la nueva contraseña"
      );
    }

    if (claveNueva.trim().length < 4) {
      throw new Error("La nueva contraseña debe tener al menos 4 caracteres");
    }

    const rawUsuario = (await this.repo.buscarPorCodigo(codigoLimpio)) as
      | RegistroUsuario
      | RegistroUsuario[]
      | null
      | undefined;

    const usuario = Array.isArray(rawUsuario) ? rawUsuario[0] : rawUsuario;
    if (!usuario || typeof usuario !== "object" || !usuario.id) {
      throw new Error("Usuario no encontrado");
    }

    if (this.usuarioEstaBloqueado(usuario)) {
      throw new Error(
        "El usuario se encuentra bloqueado/desactivado. Contacta a Gestión Humana."
      );
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(tokenLimpio)
      .digest("hex");

    const { pool } = await import("../config/database.ts");
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id
       FROM recuperacion_password
       WHERE usuario_id = ?
         AND (token = ? OR token = ?)
         AND usado = 0
         AND expira_en > NOW()
       ORDER BY id DESC
       LIMIT 1`,
      [Number(usuario.id), tokenHash, tokenLimpio]
    );

    const tokensEncontrados = rows as Array<{ id: number }>;
    const registroToken = Array.isArray(tokensEncontrados) ? tokensEncontrados[0] : null;
    if (!registroToken) {
      throw new Error("El código de verificación es inválido o ha expirado");
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const derivedKey = crypto.scryptSync(claveNueva, salt, 64).toString("hex");
    const claveHasheada = `${salt}:${derivedKey}`;

    await this.repo.actualizar(Number(usuario.id), {
      password: claveHasheada,
      password_hash: claveHasheada,
      contrasena: claveHasheada,
    });

    await pool.query(
      `UPDATE recuperacion_password
       SET usado = 1
       WHERE id = ?`,
      [registroToken.id]
    );

    return {
      exito: true,
      mensaje: "Contraseña actualizada correctamente. Ya puedes iniciar sesión.",
    };
  }

  async listarUsuarios() {
    const rows = await this.repo.listar();
    if (!Array.isArray(rows)) return rows;
    return rows.map((item) =>
      item && typeof item === "object"
        ? this.limpiarDatosSensibles(item as RegistroUsuario)
        : item
    );
  }

  async obtenerUsuario(id: number) {
    const rawUsuario = (await this.repo.buscarPorId(id)) as
      | RegistroUsuario
      | RegistroUsuario[]
      | null
      | undefined;
    const usuario = Array.isArray(rawUsuario) ? rawUsuario[0] : rawUsuario;

    if (!usuario || typeof usuario !== "object") {
      throw new Error("Usuario no encontrado");
    }

    return this.limpiarDatosSensibles(usuario);
  }

  async crearUsuario(datos: unknown) {
    const payload = (datos ?? {}) as Record<string, unknown>;
    const codigo_empleado = String(
      payload.codigo_empleado ?? payload.codigoEmpleado ?? ""
    ).trim();
    const clave = String(
      payload.password ?? payload.password_hash ?? payload.contrasena ?? payload.clave ?? ""
    );

    if (!codigo_empleado || !clave) {
      throw new Error("Faltan campos obligatorios: codigo_empleado y password");
    }

    const existente = await this.repo.buscarPorCodigo(codigo_empleado);
    if (existente) {
      throw new Error("Ya existe un usuario con ese código de empleado");
    }

    return await this.repo.crear({
      ...payload,
      codigo_empleado,
      contrasena: clave,
      password_hash: clave,
    });
  }

  async actualizarUsuario(id: number, datos: unknown) {
    const existente = await this.repo.buscarPorId(id);
    if (!existente) {
      throw new Error("Usuario no encontrado");
    }

    const payload = (datos ?? {}) as Record<string, unknown>;
    if (payload.codigo_empleado !== undefined) {
      const nuevoCodigo = String(payload.codigo_empleado).trim();
      if (nuevoCodigo) {
        const rawOtro = (await this.repo.buscarPorCodigo(nuevoCodigo)) as
          | RegistroUsuario
          | RegistroUsuario[]
          | null
          | undefined;
        const otroConCodigo = Array.isArray(rawOtro) ? rawOtro[0] : rawOtro;
        if (otroConCodigo && Number(otroConCodigo.id) !== id) {
          throw new Error("El código de empleado ya está en uso");
        }
      }
    }

    return await this.repo.actualizar(id, payload);
  }

  async eliminarUsuario(id: number) {
    const existente = await this.repo.buscarPorId(id);
    if (!existente) {
      throw new Error("Usuario no encontrado");
    }

    const bloqueado = await this.repo.eliminar(id);
    return {
      bloqueado: true,
      mensaje: "Usuario bloqueado/desactivado correctamente",
      usuario: bloqueado ? this.limpiarDatosSensibles(bloqueado as RegistroUsuario) : null,
    };
  }
}