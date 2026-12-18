import nodemailer from "nodemailer";

export interface OpcionesCorreo {
  para: string | string[];
  asunto: string;
  texto: string;
  html?: string;
}

export interface OpcionesSolicitudAusenciaRevision {
  para: string | string[];
  nombreColaborador: string;
  urlProceso?: string;
}

export interface OpcionesSolicitudAusenciaJefe {
  para: string | string[];
  nombreColaborador: string;
  nombreJefeInmediato: string;
  urlProceso?: string;
}

export interface OpcionesSolicitudAusenciaRevisada {
  para: string | string[];
  nombreColaborador: string;
  urlProceso?: string;
}

export interface OpcionesSolicitudAusenciaGestionHumana {
  para: string | string[];
  nombreColaborador: string;
  urlProceso?: string;
}

export class CorreoService {
  private formatearFechasEnTextoADiaMesAnio(contenido: string): string {
    if (!contenido) return contenido;

    // Convierte fechas ISO AAAA-MM-DD (incluso seguidas de hora) a dd/mm/aaaa
    return contenido.replace(
      /\b(\d{4})-(\d{2})-(\d{2})(?=T\d{2}:\d{2}|\b)/g,
      (_match, anio: string, mes: string, dia: string) => `${dia}/${mes}/${anio}`
    );
  }

  private crearTransportador() {
    const host = process.env.SMTP_HOST?.trim();
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim();
    const secure =
      String(process.env.SMTP_SECURE || "false").toLowerCase() === "true" ||
      port === 465;

    if (!host || !user || !pass) {
      return null;
    }

    return nodemailer.createTransport({
      host,
      port,
      secure,
      auth: {
        user,
        pass,
      },
    });
  }

  async enviarCorreo(
    opciones: OpcionesCorreo
  ): Promise<{ enviado: boolean; modo: "smtp" | "log" }> {
    const destinatarios = (
      Array.isArray(opciones.para) ? opciones.para : [opciones.para]
    )
      .map((d) => String(d ?? "").trim())
      .filter((d) => d.includes("@"));

    if (destinatarios.length === 0) {
      return { enviado: false, modo: "log" };
    }

    const remitente =
      process.env.SMTP_FROM?.trim() ||
      process.env.SMTP_USER?.trim() ||
      "no-reply@ffdlguatemala.org";

    const textoFormateado = this.formatearFechasEnTextoADiaMesAnio(opciones.texto);
    const htmlBase =
      opciones.html ?? `<p>${textoFormateado.replace(/\n/g, "<br>")}</p>`;
    const htmlFormateado = this.formatearFechasEnTextoADiaMesAnio(htmlBase);

    const transportador = this.crearTransportador();

    if (!transportador) {
      console.log("[CorreoService - modo sin SMTP configurado]", {
        de: remitente,
        para: destinatarios,
        asunto: opciones.asunto,
        texto: textoFormateado,
      });
      return { enviado: false, modo: "log" };
    }

    await transportador.sendMail({
      from: remitente,
      to: destinatarios.join(", "),
      subject: opciones.asunto,
      text: textoFormateado,
      html: htmlFormateado,
    });

    return { enviado: true, modo: "smtp" };
  }

  async enviarSolicitudAusenciaRevision(
    opciones: OpcionesSolicitudAusenciaRevision
  ): Promise<{ enviado: boolean; modo: "smtp" | "log" }> {
    const nombre = String(opciones.nombreColaborador ?? "").trim();
    const enlace = String(
      opciones.urlProceso ||
        process.env.PROCESO_AUSENCIA_URL ||
        "http://localhost:4200/login"
    ).trim();

    const texto = [
      `Estimado(a) ${nombre}:`,
      "",
      "su solicitud ha sido enviada para Revisión.",
      "",
      "Ver proceso de ausencia:",
      enlace,
      "",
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

    return this.enviarCorreo({
      para: opciones.para,
      asunto: "Solicitud de Ausencia",
      texto,
      html,
    });
  }

  async enviarSolicitudAusenciaJefeInmediato(
    opciones: OpcionesSolicitudAusenciaJefe
  ): Promise<{ enviado: boolean; modo: "smtp" | "log" }> {
    const nombreColaborador = String(opciones.nombreColaborador ?? "").trim();
    const nombreJefe = String(
      opciones.nombreJefeInmediato || "Jefe Inmediato"
    ).trim();
    const enlace = String(
      opciones.urlProceso ||
        process.env.PROCESO_AUSENCIA_URL ||
        "http://localhost:4200/login"
    ).trim();

    const texto = [
      `Colaborador: ${nombreColaborador}.`,
      "",
      `Estimado(a) ${nombreJefe}:`,
      "",
      "Tiene una solicitud de ausencia pendiente de aprobación.",
      "",
      "Ingrese al siguiente enlace:",
      `SGH - FFDLG (${enlace})`,
      "",
      "Saludos cordiales.",
    ].join("\n");

    const html = `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
        <p style="margin: 0 0 12px;">Colaborador: ${nombreColaborador}.</p>
        <p style="margin: 0 0 12px;">Estimado(a) ${nombreJefe}:</p>
        <p style="margin: 0 0 12px;">Tiene una solicitud de ausencia pendiente de aprobación.</p>
        <p style="margin: 0 0 4px;">Ingrese al siguiente enlace:</p>
        <p style="margin: 0 0 14px;"><a href="${enlace}" style="color: #2563eb; font-weight: bold; text-decoration: underline;">SGH - FFDLG</a></p>
        <p style="margin: 0;">Saludos cordiales.</p>
      </div>
    `;

    return this.enviarCorreo({
      para: opciones.para,
      asunto: "Solicitud de Ausencia",
      texto,
      html,
    });
  }

  async enviarSolicitudAusenciaRevisada(
    opciones: OpcionesSolicitudAusenciaRevisada
  ): Promise<{ enviado: boolean; modo: "smtp" | "log" }> {
    const nombre = String(opciones.nombreColaborador ?? "").trim();
    const enlace = String(
      opciones.urlProceso ||
        process.env.PROCESO_AUSENCIA_URL ||
        "http://localhost:4200/login"
    ).trim();

    const texto = [
      `Estimado(a) ${nombre}:`,
      "",
      "Su solicitud ya fue Revisada,",
      "favor ingresar al enlace para ver el estado de su solicitud.",
      `SGH - FFDLG (${enlace})`,
      "",
      "Saludos cordiales.",
    ].join("\n");

    const html = `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
        <p style="margin: 0 0 12px;">Estimado(a) ${nombre}:</p>
        <p style="margin: 0 0 4px;">Su solicitud ya fue Revisada,</p>
        <p style="margin: 0 0 12px;">favor ingresar al enlace para ver el estado de su solicitud.</p>
        <p style="margin: 0 0 14px;"><a href="${enlace}" style="color: #2563eb; font-weight: bold; text-decoration: underline;">SGH - FFDLG</a></p>
        <p style="margin: 0;">Saludos cordiales.</p>
      </div>
    `;

    return this.enviarCorreo({
      para: opciones.para,
      asunto: "Solicitud de ausencia-Revisada",
      texto,
      html,
    });
  }

  async enviarSolicitudAusenciaGestionHumana(
    opciones: OpcionesSolicitudAusenciaGestionHumana
  ): Promise<{ enviado: boolean; modo: "smtp" | "log" }> {
    const nombreColaborador = String(opciones.nombreColaborador ?? "").trim();
    const enlace = String(
      opciones.urlProceso ||
        process.env.PROCESO_AUSENCIA_URL ||
        "http://localhost:4200/login"
    ).trim();

    const texto = [
      `Colaborador ${nombreColaborador}:`,
      "",
      "Se tiene una solicitud de ausencia por revisión y aprobación.",
      "",
      "Ingresar al siguiente enlace:",
      `SGH - FFDLG (${enlace})`,
      "",
      "Saludos cordiales",
    ].join("\n");

    const html = `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1e293b;">
        <p style="margin: 0 0 12px;">Colaborador ${nombreColaborador}:</p>
        <p style="margin: 0 0 12px;">Se tiene una solicitud de ausencia por revisión y aprobación.</p>
        <p style="margin: 0 0 4px;">Ingresar al siguiente enlace:</p>
        <p style="margin: 0 0 14px;"><a href="${enlace}" style="color: #2563eb; font-weight: bold; text-decoration: underline;">SGH - FFDLG</a></p>
        <p style="margin: 0;">Saludos cordiales</p>
      </div>
    `;

    return this.enviarCorreo({
      para: opciones.para,
      asunto: "Solicitud de ausencia",
      texto,
      html,
    });
  }
}