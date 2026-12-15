import { Router, type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import { RegistroVacacionesController } from "../controllers/RegistroVacacionesController.ts";
import { uploadEvidencias } from "../config/uploadEvidencias.ts";

const router = Router();
const registroController = new RegistroVacacionesController();

function validarIdNumerico(paramName: "id" | "empleadoId") {
  return (req: Request, res: Response, next: NextFunction): void => {
    const valor = Number(req.params[paramName]);
    if (!Number.isInteger(valor) || valor <= 0) {
      res.status(400).json({
        message: `El parámetro ${paramName} debe ser un número entero positivo.`,
      });
      return;
    }
    next();
  };
}

function manejarUploadEvidencias(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  uploadEvidencias.array("evidencias", 6)(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      res.status(400).json({
        message: `Error al procesar archivos: ${err.message}`,
      });
      return;
    }

    res.status(400).json({
      message:
        err instanceof Error
          ? err.message
          : "Archivo no válido para evidencia.",
    });
  });
}

function resolverAprobacionGeneral(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const marcador = String(
    body.accion ?? body.estado ?? body.estado_gh ?? body.rol ?? ""
  )
    .trim()
    .toLowerCase();

  if (marcador.includes("rechaz")) {
    void registroController.rechazar(req, res);
    return;
  }

  if (
    marcador.includes("gh") ||
    marcador.includes("gestion") ||
    marcador.includes("humana") ||
    marcador === "aprobada"
  ) {
    void registroController.aprobarPorGestionHumana(req, res);
    return;
  }

  void registroController.aprobarPorJefe(req, res);
  void next;
}

// Reporte mensual en Excel (solo Gestión Humana) - debe ir antes de /:id
router.get("/reporte-mensual", registroController.exportarControlMensual);

// Listado y consulta para abrir la solicitud al hacer clic en la notificación
router.get("/", registroController.listar);
router.get(
  "/empleado/:empleadoId",
  validarIdNumerico("empleadoId"),
  registroController.listarPorEmpleado
);
router.get(
  "/:id/evidencias",
  validarIdNumerico("id"),
  registroController.obtenerEvidencias
);
router.get(
  "/:id/carpeta",
  validarIdNumerico("id"),
  registroController.descargarCarpeta
);
router.get(
  "/:id",
  validarIdNumerico("id"),
  registroController.obtenerPorId
);

// Crear / actualizar / eliminar solicitud
router.post("/", registroController.crear);
router.put(
  "/:id",
  validarIdNumerico("id"),
  registroController.actualizar
);
router.delete(
  "/:id",
  validarIdNumerico("id"),
  registroController.eliminar
);

// Ruta unificada PUT/PATCH /:id/aprobar (Jefe Inmediato / Gestión Humana)
router.put(
  "/:id/aprobar",
  validarIdNumerico("id"),
  resolverAprobacionGeneral
);
router.patch(
  "/:id/aprobar",
  validarIdNumerico("id"),
  resolverAprobacionGeneral
);

// Paso 1: Aprobación por Jefe Inmediato -> pasa a pendiente de evidencia del colaborador
router.post(
  "/:id/aprobar-jefe",
  validarIdNumerico("id"),
  registroController.aprobarPorJefe
);
router.post(
  "/:id/aprobar-jefe-inmediato",
  validarIdNumerico("id"),
  registroController.aprobarPorJefe
);

// Paso 2: Registro de evidencia del colaborador -> pasa a pendiente de Gestión Humana
router.post(
  "/:id/evidencia",
  validarIdNumerico("id"),
  registroController.registrarEvidencia
);
router.post(
  "/:id/evidencias",
  validarIdNumerico("id"),
  manejarUploadEvidencias,
  registroController.subirEvidencias
);

// Paso 3: Aprobación final por Gestión Humana -> completa el flujo y notifica al empleado
router.post(
  "/:id/aprobar-gh",
  validarIdNumerico("id"),
  registroController.aprobarPorGestionHumana
);
router.post(
  "/:id/aprobar-gestion-humana",
  validarIdNumerico("id"),
  registroController.aprobarPorGestionHumana
);

// Rechazo con motivo por Jefe Inmediato o Gestión Humana
router.post(
  "/:id/rechazar",
  validarIdNumerico("id"),
  registroController.rechazar
);

export const registroVacacionesRoutes = router;
export default router;