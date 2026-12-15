import nodemailer from "nodemailer";

export interface OpcionesCorreo {
  para: string | string[];
  asunto: string;
  texto: string;
  html?: string;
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

  async enviarCorreo(opciones: OpcionesCorreo): Promise<{ enviado: boolean; modo: "smtp" | "log" }> {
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
    const htmlBase = opciones.html ?? `<p>${textoFormateado.replace(/\n/g, "<br>")}</p>`;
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
}