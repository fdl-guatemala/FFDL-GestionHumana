import { Component } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { HttpClient } from "@angular/common/http";
import { Router, RouterModule } from "@angular/router";

@Component({
  selector: "app-recuperar-contrasena",
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
    <div class="d-flex justify-content-center align-items-center min-vh-100 bg-light p-3">
      <div class="card shadow-sm p-4" style="max-width: 420px; width: 100%; border-radius: 12px;">
        <h4 class="text-center fw-bold mb-1">¿Olvidaste tu contraseña?</h4>
        <p class="text-center text-muted small mb-3">Gestión Humana - FFDL</p>

        <div *ngIf="mensajeError" class="alert alert-danger py-2 small">{{ mensajeError }}</div>
        <div *ngIf="mensajeExito" class="alert alert-success py-2 small">{{ mensajeExito }}</div>

        <!-- Paso 1: Código de empleado -->
        <div *ngIf="paso === 1">
          <label class="form-label small fw-semibold">Código de empleado o correo</label>
          <input
            type="text"
            class="form-control mb-3"
            [(ngModel)]="codigoEmpleado"
            placeholder="Ej. 404 o gerenciagghh@ffdldeguatemala.org"
          />
          <button
            class="btn btn-primary w-100"
            [disabled]="cargando || !codigoEmpleado.trim()"
            (click)="solicitarCodigo()"
          >
            {{ cargando ? "Enviando código..." : "Siguiente" }}
          </button>
        </div>

        <!-- Paso 2: Verificar código enviado al correo -->
        <div *ngIf="paso === 2">
          <p class="small">
            Enviamos un código de 6 dígitos a <strong>{{ correoEnmascarado }}</strong>.
          </p>
          <label class="form-label small fw-semibold">Código de verificación</label>
          <input
            type="text"
            maxlength="6"
            class="form-control text-center fs-5 fw-bold mb-3"
            [(ngModel)]="codigo"
            placeholder="000000"
          />
          <button
            class="btn btn-primary w-100"
            [disabled]="cargando || codigo.trim().length < 6"
            (click)="verificarCodigo()"
          >
            {{ cargando ? "Verificando..." : "Verificar código" }}
          </button>
        </div>

        <!-- Paso 3: Nueva contraseña -->
        <div *ngIf="paso === 3">
          <label class="form-label small fw-semibold">Nueva contraseña</label>
          <input
            type="password"
            class="form-control mb-3"
            [(ngModel)]="nuevaContrasena"
            placeholder="Ingresa tu nueva contraseña"
          />
          <button
            class="btn btn-success w-100"
            [disabled]="cargando || nuevaContrasena.length < 4"
            (click)="guardarNuevaContrasena()"
          >
            {{ cargando ? "Guardando..." : "Guardar contraseña" }}
          </button>
        </div>

        <div class="text-center mt-3">
          <a routerLink="/login" class="small text-decoration-none">Volver a iniciar sesión</a>
        </div>
      </div>
    </div>
  `,
})
export class RecuperarContrasenaComponent {
  paso: 1 | 2 | 3 = 1;
  codigoEmpleado = "";
  correoEnmascarado = "";
  codigo = "";
  nuevaContrasena = "";
  cargando = false;
  mensajeError = "";
  mensajeExito = "";

  private apiUrl = "http://localhost:3000/api/auth";

  constructor(private http: HttpClient, private router: Router) {}

  solicitarCodigo() {
    this.cargando = true;
    this.mensajeError = "";
    this.http
      .post<any>(`${this.apiUrl}/solicitar-codigo-recuperacion`, {
        codigo_empleado: this.codigoEmpleado.trim(),
      })
      .subscribe({
        next: (res) => {
          this.cargando = false;
          if (res.exito) {
            this.correoEnmascarado = res.correoEnmascarado || "tu correo registrado";
            this.paso = 2;
          } else {
            this.mensajeError = res.mensaje || "No se pudo enviar el código.";
          }
        },
        error: (err) => {
          this.cargando = false;
          this.mensajeError = err.error?.mensaje || "Error al solicitar el código.";
        },
      });
  }

  verificarCodigo() {
    this.cargando = true;
    this.mensajeError = "";
    this.http
      .post<any>(`${this.apiUrl}/verificar-codigo-recuperacion`, {
        codigo_empleado: this.codigoEmpleado.trim(),
        codigo: this.codigo.trim(),
      })
      .subscribe({
        next: (res) => {
          this.cargando = false;
          if (res.exito) {
            this.paso = 3;
          } else {
            this.mensajeError = res.mensaje || "Código incorrecto.";
          }
        },
        error: (err) => {
          this.cargando = false;
          this.mensajeError = err.error?.mensaje || "Error al verificar el código.";
        },
      });
  }

  guardarNuevaContrasena() {
    this.cargando = true;
    this.mensajeError = "";
    this.http
      .post<any>(`${this.apiUrl}/restablecer-contrasena`, {
        codigo_empleado: this.codigoEmpleado.trim(),
        codigo: this.codigo.trim(),
        nueva_contrasena: this.nuevaContrasena,
      })
      .subscribe({
        next: (res) => {
          this.cargando = false;
          if (res.exito) {
            this.mensajeExito = res.mensaje || "Contraseña actualizada.";
            setTimeout(() => this.router.navigate(["/login"]), 1500);
          } else {
            this.mensajeError = res.mensaje || "No se pudo actualizar la contraseña.";
          }
        },
        error: (err) => {
          this.cargando = false;
          this.mensajeError = err.error?.mensaje || "Error al actualizar la contraseña.";
        },
      });
  }
}