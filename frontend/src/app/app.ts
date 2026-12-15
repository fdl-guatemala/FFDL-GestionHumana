import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly router = inject(Router);
  private readonly titleService = inject(Title);
  private readonly destroyRef = inject(DestroyRef);

  private readonly titulosPorRuta: Record<string, string> = {
    '/': 'Inicio - Gestión Humana',
    '/login': 'Login - Gestión Humana',
    '/home': 'Inicio - Gestión Humana',
    '/colaboradores': 'Colaboradores - Gestión Humana',
    '/aprobar-solicitud': 'Aprobar Solicitud - Gestión Humana',
    '/agregar-empleados': 'Agregar Empleados - Gestión Humana',
    '/solicitud-ausencia': 'Solicitud de Ausencia - Gestión Humana',
    '/registro': 'Registro - Gestión Humana',
    '/recuperar-contrasena': 'Recuperar Contraseña - Gestión Humana',
    '/proceso-ausencia': 'Proceso de Ausencia - Gestión Humana',
  };

  constructor() {
    this.actualizarTitulo(this.router.url);

    this.router.events
      .pipe(
        filter((event): event is NavigationEnd => event instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((event) => {
        this.actualizarTitulo(event.urlAfterRedirects || event.url);
      });
  }

  private actualizarTitulo(url: string): void {
    const rutaLimpia = url.split('?')[0].split('#')[0];
    this.titleService.setTitle(this.titulosPorRuta[rutaLimpia] ?? 'Gestión Humana');
  }
}