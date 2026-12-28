import type { Request, Response } from "express";
import { EmpleadoService } from "../service/EmpleadoService.ts";
import { resolverQrColaboradorArchivo } from "../utils/firmaDigital.ts";

export class EmpleadoController {
  private readonly empleadoService: EmpleadoService;

  constructor(empleadoService = new EmpleadoService()) {
    this.empleadoService = empleadoService;
  }

  siguienteCodigo = async (req: Request, res: Response): Promise<void> => {
    try {
      const lugar = String(req.query.lugar ?? "").trim();
      const codigo = await this.empleadoService.obtenerSiguienteCodigo(
        lugar || undefined
      );
      res.status(200).json({ codigo_empleado: codigo });
    } catch (error) {
      const mensaje =
        error instanceof Error
          ? error.message
          : "Error al calcular el siguiente código de empleado";
      res.status(500).json({ message: mensaje });
    }
  };

  listar = async (_req: Request, res: Response): Promise<void> => {
    try {
      const empleados = await this.empleadoService.listarEmpleados();
      res.status(200).json(empleados);
    } catch (error) {
      const mensaje =
        error instanceof Error ? error.message : "Error al obtener empleados";
      res.status(500).json({ message: mensaje });
    }
  };

  miExpediente = async (req: Request, res: Response): Promise<void> => {
    try {
      const empleadoId = Number(req.query.empleado_id);
      const codigoEmpleado = String(req.query.codigo_empleado ?? "").trim();

      const expediente = await this.empleadoService.obtenerMiExpediente(
        empleadoId,
        codigoEmpleado
      );
      res.status(200).json(expediente);
    } catch (error) {
      const mensaje =
        error instanceof Error ? error.message : "Error al obtener expediente";
      const status = mensaje === "Empleado no encontrado" ? 404 : 500;
      res.status(status).json({ message: mensaje });
    }
  };

  obtenerPorId = async (req: Request, res: Response): Promise<void> => {
    try {
      const raw = String(req.params.id ?? "").trim();
      if (!raw) {
        res.status(400).json({ message: "ID o código de empleado inválido" });
        return;
      }

      const id = Number(raw);
      if (Number.isInteger(id) && id > 0) {
        try {
          const empleado = await this.empleadoService.obtenerEmpleado(id);
          res.status(200).json(empleado);
          return;
        } catch {
          // Si no coincide como ID primario, intenta buscarlo como codigo_empleado
        }
      }

      const expediente = await this.empleadoService.obtenerMiExpediente(0, raw);
      res.status(200).json(expediente);
    } catch (error) {
      const mensaje =
        error instanceof Error ? error.message : "Error al buscar empleado";
      const status = mensaje === "Empleado no encontrado" ? 404 : 500;
      res.status(status).json({ message: mensaje });
    }
  };

  crear = async (req: Request, res: Response): Promise<void> => {
    try {
      const creado = await this.empleadoService.crearEmpleado(req.body);
      res.status(201).json(creado);
    } catch (error) {
      const mensaje =
        error instanceof Error ? error.message : "Error al crear empleado";
      const status =
        mensaje.includes("Faltan campos") || mensaje.includes("Ya existe")
          ? 400
          : 500;
      res.status(status).json({ message: mensaje });
    }
  };

  actualizar = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de empleado inválido" });
        return;
      }

      const actualizado = await this.empleadoService.actualizarEmpleado(
        id,
        req.body
      );
      res.status(200).json(actualizado);
    } catch (error) {
      const mensaje =
        error instanceof Error ? error.message : "Error al actualizar empleado";
      let status = 500;
      if (mensaje === "Empleado no encontrado") status = 404;
      else if (mensaje.includes("ya está asignado")) status = 400;
      res.status(status).json({ message: mensaje });
    }
  };

  eliminarPorCodigo = async (req: Request, res: Response): Promise<void> => {
    try {
      const codigo = String(
        req.params.codigo ??
          req.query.codigo_empleado ??
          req.body?.codigo_empleado ??
          ""
      ).trim();

      if (!codigo) {
        res
          .status(400)
          .json({ message: "El código de empleado es obligatorio" });
        return;
      }

      const resultado =
        await this.empleadoService.eliminarEmpleadoPorCodigo(codigo);
      res.status(200).json(resultado);
    } catch (error) {
      const mensaje =
        error instanceof Error ? error.message : "Error al eliminar empleado";
      let status = 500;
      if (mensaje === "Empleado no encontrado") status = 404;
      else if (mensaje.includes("obligatorio")) status = 400;
      res.status(status).json({ message: mensaje });
    }
  };

  generarFiniquito = async (req: Request, res: Response): Promise<void> => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ message: "ID de empleado inválido" });
        return;
      }

      const empleado = await this.empleadoService.obtenerEmpleado(id);
      if (!empleado) {
        res.status(404).json({ message: "Empleado no encontrado" });
        return;
      }

      const empRecord = empleado as Record<string, unknown>;
      const nombreColaborador = String(
        empRecord.nombre_completo ?? empRecord.nombre ?? ""
      ).trim();
      const codigoEmpleado = String(empRecord.codigo_empleado ?? "").trim();
      const lugar = String(empRecord.lugar ?? empRecord.sucursal ?? "").trim();

      const qrColaborador = resolverQrColaboradorArchivo({
        nombre: nombreColaborador,
        codigoEmpleado,
        lugar,
      });

      const finiquito = await this.empleadoService.generarFiniquito(id, {
        fechaFiniquito: req.body?.fecha_finiquito,
        descontarDias: Boolean(req.body?.descontar_dias),
      });

      const finiquitoObj =
        finiquito && typeof finiquito === "object"
          ? (finiquito as Record<string, unknown>)
          : { valor: finiquito };

      res.status(200).json({
        message: "Finiquito generado correctamente",
        finiquito: {
          ...finiquitoObj,
          firmas_qr: {
            colaborador: {
              nombre: nombreColaborador,
              qr_ruta: qrColaborador.rutaRelativa,
              qr_data_url: qrColaborador.dataUrl,
            },
          },
        },
      });
    } catch (error) {
      const mensaje =
        error instanceof Error ? error.message : "Error al generar finiquito";
      let status = 500;
      if (mensaje === "Empleado no encontrado") status = 404;
      else if (mensaje.includes("No se puede generar el finiquito"))
        status = 400;
      res.status(status).json({ message: mensaje });
    }
  };
}