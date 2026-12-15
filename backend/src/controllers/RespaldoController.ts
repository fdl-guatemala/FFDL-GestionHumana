import type { Request, Response } from "express";
import fs from "fs";
import path from "path";
import { pool } from "../config/database.ts"; // Ajusta al archivo real en src/config/

// Compatible con CommonJS / NodeNext sin depender de default export
// eslint-disable-next-line @typescript-eslint/no-var-requires
const archiver = require("archiver") as (
  format: "zip" | "tar",
  options?: { zlib?: { level: number } }
) => {
  on: (event: "error", cb: (err: Error) => void) => void;
  pipe: (dest: Response) => void;
  file: (filepath: string, data: { name: string }) => void;
  append: (source: string | Buffer, data: { name: string }) => void;
  finalize: () => Promise<void>;
};

export class RespaldoController {
  descargarCarpetaEmpleado = async (req: Request, res: Response) => {
    try {
      const empleadoId = Number(req.params.empleadoId);
      if (!empleadoId) {
        return res.status(400).json({ exito: false, mensaje: "ID de empleado inválido" });
      }

      const [empRows]: any = await pool.query(
        `SELECT id, codigo_empleado, nombre_completo, puesto, lugar, correo
         FROM empleados
         WHERE id = ?
         LIMIT 1`,
        [empleadoId]
      );

      if (!empRows.length) {
        return res.status(404).json({ exito: false, mensaje: "Empleado no encontrado" });
      }

      const emp = empRows[0];

      // Ajusta el nombre de tu tabla de solicitudes si se llama distinto
      const [solicitudes]: any = await pool.query(
        `SELECT *
         FROM solicitudes
         WHERE empleado_id = ?
         ORDER BY id DESC`,
        [empleadoId]
      );

      const nombreLimpio = String(emp.nombre_completo || "empleado").replace(
        /[^a-zA-Z0-9_-]/g,
        "_"
      );
      const nombreZip = `Expediente_${emp.codigo_empleado}_${nombreLimpio}.zip`;

      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="${nombreZip}"`);

      const archive = archiver("zip", { zlib: { level: 9 } });
      archive.on("error", (err) => {
        console.error("Error en archiver:", err);
        if (!res.headersSent) {
          res.status(500).json({ exito: false, mensaje: "Error al generar el archivo ZIP" });
        }
      });

      archive.pipe(res);

      let csv =
        "\uFEFFID Solicitud,Codigo Empleado,Nombre,Puesto,Sucursal,Estado,Motivo,Evidencia\n";

      for (const sol of solicitudes) {
        const evidenciaCampo =
          sol.evidencia_url ?? sol.archivo_evidencia ?? sol.evidencia ?? sol.documento ?? "";
        const estadoCampo = sol.estado ?? sol.estado_solicitud ?? "";
        const motivoCampo = String(sol.motivo ?? sol.observaciones ?? "").replace(/"/g, '""');

        csv += `${sol.id},"${emp.codigo_empleado}","${emp.nombre_completo}","${emp.puesto}","${emp.lugar}","${estadoCampo}","${motivoCampo}","${evidenciaCampo || "Sin evidencia"}"\n`;

        if (evidenciaCampo) {
          const nombreArchivo = path.basename(String(evidenciaCampo));
          const posiblesRutas = [
            path.resolve(process.cwd(), "uploads", nombreArchivo),
            path.resolve(process.cwd(), "uploads/evidencias", nombreArchivo),
            path.resolve(process.cwd(), String(evidenciaCampo).replace(/^\/+/, "")),
          ];

          const rutaEncontrada = posiblesRutas.find((p) => fs.existsSync(p));
          if (rutaEncontrada) {
            archive.file(rutaEncontrada, {
              name: `evidencias/Solicitud_${sol.id}_${nombreArchivo}`,
            });
          }
        }
      }

      archive.append(csv, { name: `resumen_solicitudes_${emp.codigo_empleado}.csv` });
      await archive.finalize();
    } catch (error) {
      console.error("Error al descargar carpeta del empleado:", error);
      if (!res.headersSent) {
        res.status(500).json({ exito: false, mensaje: "Error interno al generar el respaldo" });
      }
    }
  };
}