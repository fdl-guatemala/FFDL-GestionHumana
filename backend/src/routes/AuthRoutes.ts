import { Router } from "express";
import { AuthController } from "../controllers/AuthController.ts";

class AuthRoutes {
    public router: Router = Router();
    private controller: AuthController = new AuthController();

    constructor() {
        this.config();
    }

    private config(): void {
        this.router.post("/login", this.controller.login);
        this.router.post("/registro", this.controller.registro);
        this.router.post("/recuperar/solicitar", this.controller.solicitarCodigoRecuperacion);
        this.router.post("/recuperar/verificar", this.controller.verificarCodigoRecuperacion);
        this.router.post("/recuperar/restablecer", this.controller.restablecerContrasena);
    }
}

const authRoutes = new AuthRoutes();
export default authRoutes.router;