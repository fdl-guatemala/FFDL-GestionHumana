import { Router } from "express";
import { SolicitudController } from "../controllers/SolicitarController.ts";

const router = Router();
const solicitudController = new SolicitudController();

router.get("/", solicitudController.listar);
router.get("/reporte-general/zip", solicitudController.descargarReporteGeneral);
router.post("/", solicitudController.crear);
router.put("/:id/aprobar", solicitudController.aprobar);
router.put("/:id", solicitudController.aprobar);
router.patch("/:id", solicitudController.aprobar);

export const solicitudRoutes = router;
export default router;