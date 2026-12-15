import type { Request, Response } from "express";
import { AuthService } from "../service/AuthService.ts";

export class AuthController {
    private authService = new AuthService();

    login = async (req: Request, res: Response) => {
        try {
            const { codigo_empleado, contrasena } = req.body;

            if (!codigo_empleado || !contrasena) {
                return res.status(400).json({
                    exito: false,
                    mensaje: "Código y contraseña son requeridos",
                });
            }

            const resultado = await this.authService.login(codigo_empleado, contrasena);

            if (!resultado.exito) {
                return res.status(401).json({
                    exito: false,
                    mensaje: resultado.mensaje || "Contraseña incorrecta",
                });
            }

            return res.status(200).json(resultado);
        } catch (error) {
            console.error("Error en login:", error);
            return res.status(500).json({
                exito: false,
                mensaje: "Error interno del servidor",
            });
        }
    };

    registro = async (req: Request, res: Response) => {
        try {
            const resultado = await this.authService.registro(req.body);

            if (!resultado.exito) {
                return res.status(400).json(resultado);
            }

            return res.status(201).json(resultado);
        } catch (error) {
            console.error("Error en registro:", error);
            return res.status(500).json({
                exito: false,
                mensaje: "Error interno del servidor al registrar",
            });
        }
    };

    obtenerCorreoRecuperacion = async (req: Request, res: Response) => {
        try {
            const codigo = String(
                req.body?.codigo_empleado ?? req.query?.codigo_empleado ?? ""
            ).trim();

            if (!codigo) {
                return res.status(400).json({
                    exito: false,
                    mensaje: "Ingresa tu usuario o código para buscar tu correo registrado.",
                });
            }

            const datoCorreo = await this.authService.buscarCorreoPorCodigo(codigo);

            if (!datoCorreo?.correo) {
                return res.status(404).json({
                    exito: false,
                    mensaje: "No se encontró un correo registrado para ese código.",
                });
            }

            return res.status(200).json({
                exito: true,
                correo: datoCorreo.correo,
            });
        } catch (error) {
            console.error("Error al consultar correo de recuperación:", error);
            return res.status(500).json({
                exito: false,
                mensaje: "Error interno del servidor al buscar el correo.",
            });
        }
    };

    solicitarCodigoRecuperacion = async (req: Request, res: Response) => {
        try {
            const codigo = String(req.body?.codigo_empleado ?? "").trim();

            if (!codigo) {
                return res.status(400).json({
                    exito: false,
                    mensaje: "Ingresa tu usuario o código para enviar el código a tu correo.",
                });
            }

            const resultado = await this.authService.iniciarRecuperacionPorCodigo(codigo);
            return res.status(resultado.status ?? (resultado.exito ? 200 : 400)).json(resultado);
        } catch (error) {
            console.error("Error al enviar correo de recuperación:", error);
            return res.status(500).json({
                exito: false,
                mensaje:
                    error instanceof Error
                        ? error.message
                        : "No se pudo enviar el correo de recuperación.",
            });
        }
    };

    verificarCodigoRecuperacion = async (req: Request, res: Response) => {
        try {
            const codigoEmpleado = String(req.body?.codigo_empleado ?? "").trim();
            const codigoVerificacion = String(req.body?.codigo ?? "").trim();

            if (!codigoEmpleado || !codigoVerificacion) {
                return res.status(400).json({
                    exito: false,
                    mensaje: "Ingresa el código de verificación enviado a tu correo.",
                });
            }

            const resultado = await this.authService.verificarCodigoRecuperacion(
                codigoEmpleado,
                codigoVerificacion
            );
            return res.status(resultado.status ?? (resultado.exito ? 200 : 400)).json(resultado);
        } catch (error) {
            console.error("Error al verificar código de recuperación:", error);
            return res.status(500).json({
                exito: false,
                mensaje: "Error interno al verificar el código.",
            });
        }
    };

    restablecerContrasena = async (req: Request, res: Response) => {
        try {
            const codigoEmpleado = String(req.body?.codigo_empleado ?? "").trim();
            const codigoVerificacion = String(req.body?.codigo ?? "").trim();
            const nuevaContrasena = String(req.body?.nueva_contrasena ?? "");

            if (!codigoEmpleado || !codigoVerificacion || !nuevaContrasena) {
                return res.status(400).json({
                    exito: false,
                    mensaje: "Completa el código de verificación y tu nueva contraseña.",
                });
            }

            const resultado = await this.authService.restablecerContrasena(
                codigoEmpleado,
                codigoVerificacion,
                nuevaContrasena
            );
            return res.status(resultado.status ?? (resultado.exito ? 200 : 400)).json(resultado);
        } catch (error) {
            console.error("Error al restablecer contraseña:", error);
            return res.status(500).json({
                exito: false,
                mensaje: "Error interno al actualizar la contraseña.",
            });
        }
    };
}