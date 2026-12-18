import { Router, type Request, type Response } from "express";
import multer from "multer";
import {
  RegistroVacacionesService,
  type ContextoUsuarioService,
} from "../service/RegistroVacacionesService.ts";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 6 },
});
const vacacionesService = new RegistroVacacionesService();

export type ContextoUsuarioSolicitud = ContextoUsuarioService & {
  esGestionHumana: boolean;
  esAdmin: boolean;
  esJefe: boolean;
};

function normalizarTexto(valor: unknown): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function extraerContextoUsuario(req: Request): ContextoUsuarioSolicitud {
  const reqConUsuario = req as Request & { user?: Record<string, any> };
  const usuarioToken = reqConUsuario.user ?? {};
  const body = (req.body ?? {}) as Record<string, any>;
  const query = (req.query ?? {}) as Record<string, any>;

  const rawEmpleadoId =
    usuarioToken.empleado_id ??
    usuarioToken.empleadoId ??
    req.header("x-empleado-id") ??
    query.empleado_id ??
    query.empleadoId ??
    body.empleado_id ??
    body.empleadoId;

  const rawUsuarioId =
    usuarioToken.id ??
    usuarioToken.usuario_id ??
    usuarioToken.usuarioId ??
    req.header("x-usuario-id") ??
    query.usuario_id ??
    query.usuarioId ??
    body.usuario_id ??
    body.usuarioId;

  const rolCandidato =
    usuarioToken.rol ??
    usuarioToken.nombre_rol ??
    (Array.isArray(usuarioToken.roles) ? usuarioToken.roles.join(",") : "") ??
    req.header("x-rol") ??
    req.header("x-user-role") ??
    query.rol ??
    body.rol ??
    "";

  const rolNorm = normalizarTexto(rolCandidato);
  const empleadoNum = Number(rawEmpleadoId);
  const usuarioNum = Number(rawUsuarioId);

  const esAdmin =
    rolNorm.includes("admin") ||
    rolNorm.includes("administrador") ||
    rolNorm.includes("super");

  const esGestionHumana =
    esAdmin ||
    rolNorm.includes("gestion humana") ||
    rolNorm.includes("rrhh") ||
    rolNorm.includes("recursos humanos") ||
    rolNorm === "gh";

  const esJefe =
    rolNorm.includes("jefe") ||
    rolNorm.includes("gerente") ||
    rolNorm.includes("coordinador") ||
    rolNorm.includes("supervisor") ||
    rolNorm.includes("consejo");

  return {
    empleadoId:
      Number.isInteger(empleadoNum) && empleadoNum > 0 ? empleadoNum : undefined,
    usuarioId:
      Number.isInteger(usuarioNum) && usuarioNum > 0 ? usuarioNum : undefined,
    rol: String(rolCandidato || "").trim() || undefined,
    esGestionHumana,
    esAdmin,
    esJefe,
  };
}

const listarHandler = async (req: Request, res: Response) => {
  try {
    const contexto = extraerContextoUsuario(req);
    const registros = await vacacionesService.listarRegistros(contexto);
    return res.json(registros);
  } catch (error: any) {
    return res.status(500).json({
      mensaje: error?.message ?? "Error al listar registros de vacaciones",
    });
  }
};

const obtenerPorIdHandler = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }
    const contexto = extraerContextoUsuario(req);
    const registro = await vacacionesService.obtenerRegistro(id, contexto);
    return res.json(registro);
  } catch (error: any) {
    const mensaje = error?.message ?? "Registro de vacaciones no encontrado";
    const mensajeNorm = normalizarTexto(mensaje);
    const status =
      mensajeNorm.includes("permiso") || mensajeNorm.includes("autoriz")
        ? 403
        : 404;
    return res.status(status).json({ mensaje });
  }
};

const crearSolicitudHandler = async (req: Request, res: Response) => {
  try {
    const contexto = extraerContextoUsuario(req);
    const body = (req.body ?? {}) as Record<string, any>;
    const payload: Record<string, any> = {
      ...body,
      empleado_id: body.empleado_id ?? contexto.empleadoId,
      usuario_id: body.usuario_id ?? contexto.usuarioId,
    };
    const resultado = await vacacionesService.crearRegistro(payload as any);
    return res.status(201).json(resultado);
  } catch (error: any) {
    return res.status(400).json({
      mensaje: error?.message ?? "Error al crear la solicitud de vacaciones",
      message: error?.message ?? "Error al crear la solicitud de vacaciones",
    });
  }
};

const obtenerEvidenciasHandler = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }
    const contexto = extraerContextoUsuario(req);
    const registro = await vacacionesService.obtenerRegistro(id, contexto);
    const estadoConstancia = String(
      (registro as any)?.estado_constancia ?? ""
    ).toLowerCase();
    const cargada =
      estadoConstancia === "cargada" ||
      estadoConstancia === "validada" ||
      Boolean((registro as any)?.evidencia_enviada);

    return res.json({
      solicitud_id: id,
      evidencia_cargada: cargada,
      estado_constancia: (registro as any)?.estado_constancia ?? "Pendiente",
      archivos: [],
    });
  } catch (error: any) {
    return res.status(404).json({
      mensaje: error?.message ?? "No se encontraron evidencias",
    });
  }
};

const subirEvidenciaHandler = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }
    const archivos = Array.isArray(req.files)
      ? (req.files as Express.Multer.File[])
      : [];
    const body = (req.body ?? {}) as Record<string, any>;
    const contexto = extraerContextoUsuario(req);

    const sinEvidencia =
      body.sin_evidencia === true ||
      String(body.sin_evidencia ?? "").toLowerCase() === "true";

    const payloadEvidencia: Record<string, any> = {
      ...body,
      archivos,
      sin_evidencia: sinEvidencia,
      contextoUsuario: contexto,
    };

    const resultado = await vacacionesService.registrarEvidencia(
      id,
      payloadEvidencia as any
    );

    return res.json(resultado);
  } catch (error: any) {
    return res.status(400).json({
      mensaje: error?.message ?? "Error al registrar evidencia",
      message: error?.message ?? "Error al registrar evidencia",
    });
  }
};

const aprobarJefeHandler = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }
    const contexto = extraerContextoUsuario(req);
    const payload: Record<string, any> = {
      ...(req.body ?? {}),
      contextoUsuario: contexto,
    };
    const resultado = await vacacionesService.aprobarPorJefe(id, payload as any);
    return res.json(resultado);
  } catch (error: any) {
    return res.status(400).json({
      mensaje: error?.message ?? "Error al aprobar por Jefe Inmediato",
      message: error?.message ?? "Error al aprobar por Jefe Inmediato",
    });
  }
};

const aprobarGhHandler = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }
    const contexto = extraerContextoUsuario(req);
    const payload: Record<string, any> = {
      ...(req.body ?? {}),
      contextoUsuario: contexto,
    };
    const resultado = await vacacionesService.aprobarPorGestionHumana(
      id,
      payload as any
    );
    return res.json(resultado);
  } catch (error: any) {
    return res.status(400).json({
      mensaje: error?.message ?? "Error al aprobar por Gestión Humana",
      message: error?.message ?? "Error al aprobar por Gestión Humana",
    });
  }
};

const aprobarSegunEtapaHandler = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }

    const body = (req.body ?? {}) as Record<string, any>;
    const contexto = extraerContextoUsuario(req);
    const rolNorm = normalizarTexto(
      body.rol ?? body.aprobado_por ?? contexto.rol
    );
    const accionNorm = normalizarTexto(body.accion ?? body.tipo_aprobacion ?? "");

    const esGhExplicito =
      rolNorm.includes("gh") ||
      rolNorm.includes("gestion") ||
      rolNorm.includes("humana") ||
      accionNorm.includes("gh") ||
      accionNorm.includes("gestion") ||
      accionNorm.includes("finalizar");

    const payload: Record<string, any> = {
      ...body,
      contextoUsuario: contexto,
    };

    if (esGhExplicito) {
      const resultado = await vacacionesService.aprobarPorGestionHumana(
        id,
        payload as any
      );
      return res.json(resultado);
    }

    const actual = await vacacionesService.obtenerRegistro(id, contexto);
    const etapa = (actual as any)?.linea_proceso?.etapa_actual;
    if (etapa === "PENDIENTE_GH") {
      const resultado = await vacacionesService.aprobarPorGestionHumana(
        id,
        payload as any
      );
      return res.json(resultado);
    }

    const resultado = await vacacionesService.aprobarPorJefe(id, payload as any);
    return res.json(resultado);
  } catch (error: any) {
    return res.status(400).json({
      mensaje: error?.message ?? "Error al procesar la aprobación",
      message: error?.message ?? "Error al procesar la aprobación",
    });
  }
};

const actualizarParcialHandler = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }

    const body = (req.body ?? {}) as Record<string, any>;
    const contexto = extraerContextoUsuario(req);
    const estadoNorm = normalizarTexto(body.estado ?? "");
    const accionNorm = normalizarTexto(body.accion ?? body.tipo_aprobacion ?? "");
    const rolNorm = normalizarTexto(
      body.rol ?? body.aprobado_por ?? contexto.rol
    );

    const payload: Record<string, any> = {
      ...body,
      contextoUsuario: contexto,
    };

    const pideAprobacionGh =
      accionNorm.includes("gh") ||
      accionNorm.includes("gestion") ||
      accionNorm.includes("finalizar") ||
      rolNorm.includes("gh") ||
      rolNorm.includes("gestion") ||
      rolNorm.includes("humana") ||
      estadoNorm === "aprobada" ||
      estadoNorm === "aprobado";

    if (pideAprobacionGh) {
      const actual = await vacacionesService.obtenerRegistro(id, contexto);
      const etapa = (actual as any)?.linea_proceso?.etapa_actual;
      if (etapa === "PENDIENTE_GH") {
        const resultado = await vacacionesService.aprobarPorGestionHumana(
          id,
          payload as any
        );
        return res.json(resultado);
      }
      if (etapa === "PENDIENTE_JEFE") {
        const resultado = await vacacionesService.aprobarPorJefe(
          id,
          payload as any
        );
        return res.json(resultado);
      }
    }

    const actualizado = await vacacionesService.actualizarRegistro(
      id,
      payload as any
    );
    return res.json(actualizado);
  } catch (error: any) {
    return res.status(400).json({
      mensaje: error?.message ?? "Error al actualizar solicitud de vacaciones",
      message: error?.message ?? "Error al actualizar solicitud de vacaciones",
    });
  }
};

const eliminarHandler = async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }
    const contexto = extraerContextoUsuario(req);
    const eliminado = await (vacacionesService as any).eliminarRegistro(
      id,
      contexto
    );
    return res.json(eliminado);
  } catch (error: any) {
    return res.status(400).json({
      mensaje: error?.message ?? "Error al eliminar registro de vacaciones",
    });
  }
};

// Rutas estáticas primero para que no colisionen con /:id
router.get("/", listarHandler);
router.get("/solicitudes", listarHandler);

router.get("/control-mensual/excel", async (req: Request, res: Response) => {
  try {
    const mes = typeof req.query.mes === "string" ? req.query.mes : undefined;
    const { buffer, nombreArchivo } =
      await vacacionesService.generarControlMensualExcel(mes);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${nombreArchivo}"`
    );
    return res.send(buffer);
  } catch (error: any) {
    return res.status(500).json({
      mensaje: error?.message ?? "Error al generar reporte Excel",
    });
  }
});

// Creación de solicitudes
router.post("/", crearSolicitudHandler);
router.post("/solicitudes", crearSolicitudHandler);

// Evidencias (GET y POST)
router.get("/:id/evidencias", obtenerEvidenciasHandler);
router.get("/solicitudes/:id/evidencias", obtenerEvidenciasHandler);
router.post("/:id/evidencias", upload.any(), subirEvidenciaHandler);
router.post("/solicitudes/:id/evidencias", upload.any(), subirEvidenciaHandler);

// Consulta, edición y eliminación por ID
router.get("/:id", obtenerPorIdHandler);
router.get("/solicitudes/:id", obtenerPorIdHandler);

router.patch("/:id", actualizarParcialHandler);
router.patch("/solicitudes/:id", actualizarParcialHandler);

router.put("/:id", actualizarParcialHandler);
router.put("/solicitudes/:id", actualizarParcialHandler);

router.delete("/:id", eliminarHandler);
router.delete("/solicitudes/:id", eliminarHandler);

// Flujo de aprobación y rechazo (POST, PATCH y PUT)
router.post("/:id/aprobar", aprobarSegunEtapaHandler);
router.post("/solicitudes/:id/aprobar", aprobarSegunEtapaHandler);
router.patch("/:id/aprobar", aprobarSegunEtapaHandler);
router.put("/:id/aprobar", aprobarSegunEtapaHandler);

router.post("/:id/aprobar-jefe", aprobarJefeHandler);
router.post("/solicitudes/:id/aprobar-jefe", aprobarJefeHandler);
router.patch("/:id/aprobar-jefe", aprobarJefeHandler);
router.put("/:id/aprobar-jefe", aprobarJefeHandler);

router.post("/:id/aprobar-gh", aprobarGhHandler);
router.post("/solicitudes/:id/aprobar-gh", aprobarGhHandler);
router.patch("/:id/aprobar-gh", aprobarGhHandler);
router.put("/:id/aprobar-gh", aprobarGhHandler);

router.post("/:id/rechazar", async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ mensaje: "ID de solicitud inválido" });
    }
    const contexto = extraerContextoUsuario(req);
    const payload: Record<string, any> = {
      ...(req.body ?? {}),
      contextoUsuario: contexto,
    };
    const resultado = await vacacionesService.rechazarSolicitud(
      id,
      payload as any
    );
    return res.json(resultado);
  } catch (error: any) {
    return res.status(400).json({
      mensaje: error?.message ?? "Error al rechazar solicitud",
    });
  }
});

export const registroVacacionesRoutes = router;
export default router;