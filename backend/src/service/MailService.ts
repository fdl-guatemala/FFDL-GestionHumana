import nodemailer from "nodemailer";

export class MailService {
  private crearTransportador() {
    const host = process.env.SMTP_HOST || "smtp.gmail.com";
    const port = Number(process.env.SMTP_PORT || 587);
    const secureEnv = String(process.env.SMTP_SECURE ?? "").trim().toLowerCase();
    const secure = secureEnv === "true" || port === 465;
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS;

    if (!user || !pass) {
      throw new Error("Faltan SMTP_USER y SMTP_PASS en el archivo .env");
    }

    return nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });
  }

  async enviarCorreo(para: string, asunto: string, html: string, text?: string) {
    const destino = String(para || "").trim();
    if (!destino) return false;

    const transporter = this.crearTransportador();
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;

    await transporter.sendMail({
      from,
      to: destino,
      subject: asunto,
      ...(text ? { text } : {}),
      html,
    });

    return true;
  }

  async enviarSolicitudAusenciaRevision(params: {
    correo: string;
    nombreColaborador: string;
    urlProceso?: string;
  }) {
    const nombre = String(params.nombreColaborador || "").trim();
    const enlace = String(
      params.urlProceso ||
        process.env.PROCESO_AUSENCIA_URL ||
        "http://localhost:4200/login"
    ).trim();

    const textoPlano = [
      `Estimado(a) ${nombre}:`,
      "su solicitud ha sido enviada para Revisión.",
      "Ver proceso de ausencia:",
      enlace,
      "Saludos Cordiales.",
    ].join("\n");

    const html = `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
        <p style="margin: 0 0 12px;">Estimado(a) ${nombre}:</p>
        <p style="margin: 0 0 12px;">su solicitud ha sido enviada para Revisión.</p>
        <p style="margin: 0 0 4px;">Ver proceso de ausencia:</p>
        <p style="margin: 0 0 14px;"><a href="${enlace}">${enlace}</a></p>
        <p style="margin: 0;">Saludos Cordiales.</p>
      </div>
    `;

    return this.enviarCorreo(
      params.correo,
      "Solicitud de Ausencia",
      html,
      textoPlano
    );
  }

  async enviarCodigoRecuperacion(correo: string, codigoEmpleado: string, codigo: string) {
    return this.enviarCorreo(
      correo,
      "Código de recuperación de contraseña - Gestión Humana FFDL",
      `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
        <h2>Recuperación de contraseña</h2>
        <p>Se solicitó restablecer la contraseña para el código de empleado <strong>${codigoEmpleado}</strong>.</p>
        <p>Tu código de verificación es:</p>
        <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; background: #f1f5f9; padding: 12px 20px; display: inline-block; border-radius: 8px; margin: 8px 0;">
          ${codigo}
        </div>
        <p>Vence en 15 minutos. Si no solicitaste este cambio, ignora este correo.</p>
      </div>
      `
    );
  }

  async enviarNotificacionProceso(params: {
    correo: string;
    nombreEmpleado: string;
    codigoEmpleado: string;
    estadoProceso: string;
    detalleProceso: string;
  }) {
    return this.enviarCorreo(
      params.correo,
      `Actualización de proceso (${params.estadoProceso}) - Gestión Humana FFDL`,
      `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
        <h2>Gestión Humana - FFDL de Guatemala</h2>
        <p>Hola <strong>${params.nombreEmpleado}</strong> (Código: <strong>${params.codigoEmpleado}</strong>),</p>
        <p>Hay una actualización en tu proceso:</p>
        <div style="background: #f8fafc; border-left: 4px solid #2563eb; padding: 12px 16px; margin: 12px 0;">
          <p style="margin: 0 0 6px 0;"><strong>Estado:</strong> ${params.estadoProceso}</p>
          <p style="margin: 0;">${params.detalleProceso}</p>
        </div>
        <p style="font-size: 12px; color: #64748b;">Notificación automática del sistema de Gestión Humana.</p>
      </div>
      `
    );
  }
}