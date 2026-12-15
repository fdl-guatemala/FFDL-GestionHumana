import { pool } from "../config/database.ts"; // Ajusta la ruta a tu conexión MySQL si es distinta
import { MailService } from "./MailService.ts";

export class NotificacionProcesoService {
  private mailService = new MailService();

  async notificarPorEmpleadoId(
    empleadoId: number | string,
    estadoProceso: string,
    detalleProceso: string
  ) {
    const [rows]: any = await pool.query(
      `SELECT codigo_empleado, nombre_completo, correo
       FROM empleados
       WHERE id = ?
       LIMIT 1`,
      [empleadoId]
    );

    if (!rows.length) return;
    const emp = rows[0];

    if (!emp.correo || String(emp.correo).trim() === "") {
      return;
    }

    await this.mailService.enviarNotificacionProceso({
      correo: String(emp.correo).trim(),
      nombreEmpleado: emp.nombre_completo,
      codigoEmpleado: String(emp.codigo_empleado),
      estadoProceso,
      detalleProceso,
    });
  }
}