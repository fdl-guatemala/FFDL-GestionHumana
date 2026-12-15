import crypto from "crypto";
import nodemailer from "nodemailer";
import { UsuarioRepository } from "../repositories/UsuarioRepository.ts";

export interface RegistroUsuarioInput {
  codigo_empleado: string | number;
  contrasena: string;
  [key: string]: unknown;
}

export interface NotificacionProcesoInput {
  correo: string;
  nombreEmpleado: string;
  codigoEmpleado: string | number;
  estadoProceso: string;
  detalleProceso: string;
}

interface CodigoRecuperacion {
  codigo_empleado: string;
  correo: string;
  codigoVerificacion: string;
  expiraEn: number;
  verificado: boolean;
}

export class AuthService {
  private repo = new UsuarioRepository();
  private codigosRecuperacion = new Map<string, CodigoRecuperacion>();

  private crearTransportadorCorreo() {
    const host = process.env.SMTP_HOST || "smtp.gmail.com";
    const port = Number(process.env.SMTP_PORT || 587);
    const secureEnv = String(process.env.SMTP_SECURE ?? "").trim().toLowerCase();
    const secure = secureEnv === "true" || port === 465;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (!user || !pass) {
      return null;
    }

    return nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
    });
  }

  private extraerCorreo(usuario: Record<string, unknown>): string {
    return String(
      usuario["correo"] ??
        usuario["email"] ??
        usuario["correo_electronico"] ??
        usuario["correo_personal"] ??
        usuario["correo_institucional"] ??
        usuario["correo_empleado"] ??
        ""
    ).trim();
  }

  private enmascararCorreo(correo: string): string {
    const [nombre, dominio] = correo.split("@");
    if (!nombre || !dominio) return correo;
    const visible = nombre.slice(0, 2);
    return `${visible}${"*".repeat(Math.max(nombre.length - 2, 2))}@${dominio}`;
  }

  async enviarNotificacionProceso(datos: NotificacionProcesoInput): Promise<boolean> {
    const destino = String(datos.correo || "").trim();
    if (!destino) return false;

    const transporter = this.crearTransportadorCorreo();
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;

    if (!transporter) {
      console.log(
        `[MODO SIN SMTP - NOTIFICACIÓN] Para: ${destino} | Empleado: ${datos.nombreEmpleado} (${datos.codigoEmpleado}) | Estado: ${datos.estadoProceso} | Detalle: ${datos.detalleProceso}`
      );
      return true;
    }

    try {
      await transporter.sendMail({
        from,
        to: destino,
        subject: `Actualización de proceso (${datos.estadoProceso}) - Gestión Humana FFDL`,
        html: `
          <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
            <h2>Gestión Humana - FFDL de Guatemala</h2>
            <p>Hola <strong>${datos.nombreEmpleado}</strong> (Código: <strong>${datos.codigoEmpleado}</strong>),</p>
            <p>Te informamos una actualización en tu proceso:</p>
            <div style="background: #f8fafc; border-left: 4px solid #0f294a; padding: 12px 16px; margin: 12px 0; border-radius: 4px;">
              <p style="margin: 0 0 6px 0;"><strong>Estado:</strong> ${datos.estadoProceso}</p>
              <p style="margin: 0;">${datos.detalleProceso}</p>
            </div>
            <p style="font-size: 12px; color: #64748b;">Mensaje automático del sistema de Gestión Humana.</p>
          </div>
        `,
      });
      return true;
    } catch (error) {
      console.error("Error al enviar notificación por correo (usando respaldo en consola):", error);
      console.log(
        `[RESPALDO NOTIFICACIÓN] Para: ${destino} | Empleado: ${datos.nombreEmpleado} (${datos.codigoEmpleado}) | Estado: ${datos.estadoProceso} | Detalle: ${datos.detalleProceso}`
      );
      return true;
    }
  }

  async notificarPorCodigoEmpleado(
    codigo_empleado: string | number,
    estadoProceso: string,
    detalleProceso: string
  ): Promise<boolean> {
    const usuario = await this.repo.buscarPorCodigo(codigo_empleado);
    if (!usuario) return false;

    const correo = this.extraerCorreo(usuario as Record<string, unknown>);
    if (!correo) return false;

    const nombreEmpleado = String(
      (usuario as Record<string, unknown>)["nombre_completo"] ??
        (usuario as Record<string, unknown>)["nombre_empleados"] ??
        (usuario as Record<string, unknown>)["nombre"] ??
        `Código ${codigo_empleado}`
    ).trim();

    return this.enviarNotificacionProceso({
      correo,
      nombreEmpleado,
      codigoEmpleado: codigo_empleado,
      estadoProceso,
      detalleProceso,
    });
  }

  async login(codigo_empleado: string | number, contrasena: string) {
    const usuario = await this.repo.buscarPorCodigo(codigo_empleado);

    if (!usuario) {
      return { exito: false, mensaje: "Usuario no encontrado" };
    }

    const passwordGuardada = usuario.contrasena ?? usuario.password_hash;
    if (passwordGuardada !== contrasena) {
      return { exito: false, mensaje: "Contraseña incorrecta" };
    }

    const estadoNormalizado = String(usuario.estado_cuenta ?? "")
      .trim()
      .toLowerCase();

    if (estadoNormalizado !== "activo") {
      return { exito: false, mensaje: "Cuenta no activa" };
    }

    const { contrasena: _, password_hash: __, ...usuarioSinPassword } = usuario;

    return {
      exito: true,
      usuario: {
        ...usuarioSinPassword,
        activo: true,
      },
    };
  }

  async registro(datos: RegistroUsuarioInput) {
    const usuarioExistente = await this.repo.buscarPorCodigo(datos.codigo_empleado);

    if (usuarioExistente) {
      return { exito: false, mensaje: "El código de empleado ya está registrado" };
    }

    try {
      const creado = await this.repo.crear(datos);
      return {
        exito: true,
        mensaje: "Usuario registrado exitosamente",
        empleado_id: creado.id,
      };
    } catch (error) {
      console.error("Error en el servicio de registro:", error);
      return {
        exito: false,
        mensaje: "Error al registrar el usuario en la base de datos",
      };
    }
  }

  async buscarCorreoPorCodigo(codigo_empleado: string | number) {
    const usuario = await this.repo.buscarPorCodigo(codigo_empleado);
    if (!usuario) {
      return null;
    }

    const correo = this.extraerCorreo(usuario as Record<string, unknown>);
    return correo ? { correo } : null;
  }

  async iniciarRecuperacionPorCodigo(codigo_empleado: string | number) {
    const codigoLimpio = String(codigo_empleado).trim();
    const usuario = await this.repo.buscarPorCodigo(codigoLimpio);

    if (!usuario) {
      return {
        exito: false,
        status: 404,
        mensaje: "No se encontró un usuario con ese código de empleado.",
      };
    }

    const correoRegistrado = this.extraerCorreo(usuario as Record<string, unknown>);
    if (!correoRegistrado) {
      return {
        exito: false,
        status: 404,
        mensaje: "Este usuario no tiene un correo electrónico registrado en la base de datos.",
      };
    }

    const codigoVerificacion = crypto.randomInt(100000, 999999).toString();
    const expiraEn = Date.now() + 15 * 60 * 1000;

    this.codigosRecuperacion.set(codigoLimpio, {
      codigo_empleado: codigoLimpio,
      correo: correoRegistrado,
      codigoVerificacion,
      expiraEn,
      verificado: false,
    });

    const correoEnmascarado = this.enmascararCorreo(correoRegistrado);
    const transporter = this.crearTransportadorCorreo();
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;

    if (!transporter) {
      console.log(
        `[MODO SIN SMTP - CÓDIGO RECUPERACIÓN] Código empleado: ${codigoLimpio} | Correo: ${correoRegistrado} | Código: ${codigoVerificacion}`
      );
      return {
        exito: true,
        status: 200,
        correoEnmascarado,
        mensaje: `Código generado para ${correoEnmascarado} (revisa la consola del servidor).`,
      };
    }

    try {
      await transporter.sendMail({
        from,
        to: correoRegistrado,
        subject: "Código de recuperación de contraseña - Gestión Humana",
        html: `
          <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
            <h2>Recuperación de contraseña</h2>
            <p>Se solicitó restablecer la contraseña para el código de empleado <strong>${codigoLimpio}</strong>.</p>
            <p>Tu código de verificación es:</p>
            <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; background: #f1f5f9; padding: 12px 20px; display: inline-block; border-radius: 8px; margin: 8px 0;">
              ${codigoVerificacion}
            </div>
            <p>Este código vence en 15 minutos. Si no solicitaste este cambio, ignora este mensaje.</p>
          </div>
        `,
      });

      return {
        exito: true,
        status: 200,
        correoEnmascarado,
        mensaje: `Enviamos un código de verificación a ${correoEnmascarado}.`,
      };
    } catch (error) {
      console.error("Error al enviar correo de recuperación (usando respaldo en consola):", error);
      console.log(
        `[RESPALDO CÓDIGO RECUPERACIÓN] Código empleado: ${codigoLimpio} | Correo: ${correoRegistrado} | Código: ${codigoVerificacion}`
      );
      return {
        exito: true,
        status: 200,
        correoEnmascarado,
        mensaje: `No se pudo contactar al servidor SMTP; se generó el código para ${correoEnmascarado} (revisa la consola del backend).`,
      };
    }
  }

  async verificarCodigoRecuperacion(codigo_empleado: string | number, codigo: string) {
    const codigoLimpio = String(codigo_empleado).trim();
    const codigoIngresado = String(codigo).trim();
    const registro = this.codigosRecuperacion.get(codigoLimpio);

    if (!registro) {
      return {
        exito: false,
        status: 400,
        mensaje: "Primero solicita el código de recuperación para este código de empleado.",
      };
    }

    if (Date.now() > registro.expiraEn) {
      this.codigosRecuperacion.delete(codigoLimpio);
      return {
        exito: false,
        status: 400,
        mensaje: "El código de verificación ha expirado. Solicita uno nuevo.",
      };
    }

    if (registro.codigoVerificacion !== codigoIngresado) {
      return {
        exito: false,
        status: 400,
        mensaje: "El código ingresado no coincide con el enviado a tu correo.",
      };
    }

    registro.verificado = true;
    this.codigosRecuperacion.set(codigoLimpio, registro);

    return {
      exito: true,
      status: 200,
      mensaje: "Código verificado correctamente. Ahora ingresa tu nueva contraseña.",
    };
  }

  async restablecerContrasena(
    codigo_empleado: string | number,
    codigo: string,
    nuevaContrasena: string
  ) {
    const codigoLimpio = String(codigo_empleado).trim();
    const codigoIngresado = String(codigo).trim();
    const claveNueva = String(nuevaContrasena);

    if (claveNueva.length < 4) {
      return {
        exito: false,
        status: 400,
        mensaje: "La nueva contraseña debe tener al menos 4 caracteres.",
      };
    }

    const registro = this.codigosRecuperacion.get(codigoLimpio);

    if (!registro || !registro.verificado || registro.codigoVerificacion !== codigoIngresado) {
      return {
        exito: false,
        status: 400,
        mensaje: "Debes verificar primero el código enviado a tu correo.",
      };
    }

    if (Date.now() > registro.expiraEn) {
      this.codigosRecuperacion.delete(codigoLimpio);
      return {
        exito: false,
        status: 400,
        mensaje: "La sesión de recuperación expiró. Solicita un nuevo código.",
      };
    }

    const usuario = await this.repo.buscarPorCodigo(codigoLimpio);
    const usuarioId = Number(usuario?.usuario_id ?? usuario?.id);

    if (!usuario || !usuarioId) {
      return {
        exito: false,
        status: 404,
        mensaje: "No se encontró el usuario para actualizar la contraseña.",
      };
    }

    await this.repo.actualizar(usuarioId, { contrasena: claveNueva });
    this.codigosRecuperacion.delete(codigoLimpio);

    const correosGh = String(process.env.CORREOS_GESTION_HUMANA ?? "")
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);

    if (correosGh.length > 0) {
      const transporter = this.crearTransportadorCorreo();
      const from = process.env.SMTP_FROM || process.env.SMTP_USER;

      if (!transporter) {
        console.log(
          `[MODO SIN SMTP - AVISO GH] Cambio de contraseña para código ${codigoLimpio} (${registro.correo}) -> Notificar a: ${correosGh.join(", ")}`
        );
      } else {
        try {
          void transporter
            .sendMail({
              from,
              to: correosGh.join(","),
              subject: `Cambio de contraseña - Código ${codigoLimpio}`,
              text: `El usuario con código ${codigoLimpio} (${registro.correo}) restableció su contraseña en Gestión Humana.`,
            })
            .catch((err) => {
              console.error("Error notificando a Gestión Humana:", err);
              console.log(
                `[RESPALDO AVISO GH] Cambio de contraseña para código ${codigoLimpio} (${registro.correo}) -> ${correosGh.join(", ")}`
              );
            });
        } catch (err) {
          console.error("No se pudo preparar notificación a Gestión Humana:", err);
        }
      }
    }

    return {
      exito: true,
      status: 200,
      mensaje: "Contraseña actualizada correctamente. Ya puedes iniciar sesión.",
    };
  }
}