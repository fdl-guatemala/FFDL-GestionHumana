import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.services';

type PasoRecuperacion = 'login' | 'codigo' | 'nueva-clave';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class LoginComponent {
  private readonly authService = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);

  private readonly apiUrl = 'http://localhost:3000/api';

  codigo_empleado = '';
  contrasena = '';
  codigoVerificacion = '';
  nuevaContrasena = '';
  confirmarContrasena = '';

  readonly paso = signal<PasoRecuperacion>('login');
  readonly cargando = signal(false);
  readonly errorMsg = signal('');
  readonly infoMsg = signal('');

  private obtenerMensajeError(err: any, fallback: string): string {
    const rawMsg = String(
      err?.error?.mensaje ??
        err?.error?.message ??
        err?.error?.error ??
        err?.message ??
        ''
    ).trim();

    if (err?.status === 0 || rawMsg.toLowerCase().includes('failed to fetch')) {
      return 'No se pudo conectar con el servidor (http://localhost:3000). Verifica que el backend esté encendido.';
    }

    if (err?.status === 401 && !rawMsg) {
      return 'Contraseña incorrecta';
    }

    if (err?.status === 500 && !rawMsg) {
      return 'Error interno del servidor. Revisa la consola del backend.';
    }

    return rawMsg || fallback;
  }

  iniciarSesion(): void {
    this.errorMsg.set('');
    this.infoMsg.set('');

    const codigoLimpio = this.codigo_empleado.trim();
    const claveLimpia = this.contrasena;

    if (!codigoLimpio || !claveLimpia.trim()) {
      this.errorMsg.set('Debes ingresar tu usuario o código y contraseña.');
      return;
    }

    this.cargando.set(true);

    this.authService.login(codigoLimpio, claveLimpia).subscribe({
      next: (res: any) => {
        if (res && res.exito === false) {
          this.cargando.set(false);
          this.errorMsg.set(String(res.mensaje || 'Contraseña incorrecta'));
          return;
        }

        this.cargando.set(false);
        this.contrasena = '';
        void this.router.navigate(['/home']);
      },
      error: (err) => {
        this.cargando.set(false);
        this.errorMsg.set(
          this.obtenerMensajeError(err, 'Credenciales inválidas o usuario inactivo.')
        );
      },
    });
  }

  olvideContrasena(): void {
    this.errorMsg.set('');
    this.infoMsg.set('');

    const codigoLimpio = this.codigo_empleado.trim();
    if (!codigoLimpio) {
      this.errorMsg.set('Escribe primero tu usuario o código para enviar el código a tu correo.');
      return;
    }

    this.cargando.set(true);

    this.http
      .post<any>(`${this.apiUrl}/auth/recuperar/solicitar`, {
        codigo_empleado: codigoLimpio,
      })
      .subscribe({
        next: (res) => {
          this.cargando.set(false);
          if (res?.exito === false) {
            this.errorMsg.set(String(res.mensaje || 'No se pudo enviar el correo.'));
            return;
          }

          this.codigoVerificacion = '';
          this.paso.set('codigo');
          this.infoMsg.set(
            String(res?.mensaje || 'Se envió un código de verificación a tu correo registrado.')
          );
        },
        error: (err) => {
          this.cargando.set(false);
          this.errorMsg.set(
            this.obtenerMensajeError(err, 'No se pudo enviar el correo de recuperación.')
          );
        },
      });
  }

  verificarCodigo(): void {
    this.errorMsg.set('');
    this.infoMsg.set('');

    const codigoLimpio = this.codigo_empleado.trim();
    const token = this.codigoVerificacion.trim();

    if (!token) {
      this.errorMsg.set('Ingresa el código de verificación que llegó a tu correo.');
      return;
    }

    this.cargando.set(true);

    this.http
      .post<any>(`${this.apiUrl}/auth/recuperar/verificar`, {
        codigo_empleado: codigoLimpio,
        codigo: token,
      })
      .subscribe({
        next: (res) => {
          this.cargando.set(false);
          if (res?.exito === false) {
            this.errorMsg.set(String(res.mensaje || 'Código inválido.'));
            return;
          }

          this.nuevaContrasena = '';
          this.confirmarContrasena = '';
          this.paso.set('nueva-clave');
          this.infoMsg.set(
            String(res?.mensaje || 'Código verificado. Ahora ingresa tu nueva contraseña.')
          );
        },
        error: (err) => {
          this.cargando.set(false);
          this.errorMsg.set(
            this.obtenerMensajeError(err, 'No se pudo verificar el código.')
          );
        },
      });
  }

  guardarNuevaContrasena(): void {
    this.errorMsg.set('');
    this.infoMsg.set('');

    if (!this.nuevaContrasena.trim() || !this.confirmarContrasena.trim()) {
      this.errorMsg.set('Completa tu nueva contraseña y confírmala.');
      return;
    }

    if (this.nuevaContrasena !== this.confirmarContrasena) {
      this.errorMsg.set('Las contraseñas no coinciden.');
      return;
    }

    this.cargando.set(true);

    this.http
      .post<any>(`${this.apiUrl}/auth/recuperar/restablecer`, {
        codigo_empleado: this.codigo_empleado.trim(),
        codigo: this.codigoVerificacion.trim(),
        nueva_contrasena: this.nuevaContrasena,
      })
      .subscribe({
        next: (res) => {
          this.cargando.set(false);
          if (res?.exito === false) {
            this.errorMsg.set(String(res.mensaje || 'No se pudo actualizar la contraseña.'));
            return;
          }

          this.contrasena = '';
          this.codigoVerificacion = '';
          this.nuevaContrasena = '';
          this.confirmarContrasena = '';
          this.paso.set('login');
          this.infoMsg.set(
            String(res?.mensaje || 'Contraseña actualizada. Ya puedes iniciar sesión.')
          );
        },
        error: (err) => {
          this.cargando.set(false);
          this.errorMsg.set(
            this.obtenerMensajeError(err, 'No se pudo actualizar la contraseña.')
          );
        },
      });
  }

  volverAlLogin(): void {
    this.errorMsg.set('');
    this.infoMsg.set('');
    this.paso.set('login');
  }
}