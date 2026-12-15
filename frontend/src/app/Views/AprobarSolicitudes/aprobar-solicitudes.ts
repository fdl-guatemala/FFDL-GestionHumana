import { Component, OnInit, computed, inject, signal } from "@angular/core";
import { CommonModule } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { HttpClient } from "@angular/common/http";
import { RouterLink } from "@angular/router";
import { catchError, of } from "rxjs";
import { AuthService } from "../../core/services/auth.services";

export interface EvidenciaAdjuntaSolicitud {
  id?: number;
  registro_vacacion_id?: number;
  empleado_id?: number;
  nombre_original: string;
  ruta_archivo: string;
  tipo_mime: string;
  tamano_bytes?: number;
  observacion?: string | null;
  creado_en?: string;
}

export interface SolicitudAprobacionItem {
  id: number | string;
  codigo_empleado?: string;
  empleado_id?: number | string;
  nombre_colaborador: string;
  cargo?: string;
  sucursal?: string;
  jefe_inmediato?: string;
  directo_a_rrhh?: boolean;
  fecha_solicitud: string;
  rango_o_fechas: string;
  dias_horas: string;
  motivo: string;
  evidencia_nombre?: string;
  evidencia_url?: string;
  evidencia_base64?: string;
  evidencias?: EvidenciaAdjuntaSolicitud[];
  estado_jefe: "Pendiente" | "Aprobado" | "Rechazado";
  estado_evidencia: "Pendiente" | "Enviada";
  estado_gh: "Pendiente" | "Aprobado" | "Rechazado";
  estado: "Pendiente" | "En revisión" | "Aprobada" | "Rechazada";
  observaciones?: string;
  motivo_rechazo?: string;
  linea_proceso?: any;
}

interface RegistroJerarquia {
  nombre: string;
  puesto: string;
  jefeInmediato: string;
  directoARrhh?: boolean;
}

const JERARQUIA_EMPLEADOS: RegistroJerarquia[] = [
  {
    nombre: "Gloria Esperanza del Carmen Zarazúa Sesam",
    puesto: "Gerente General",
    jefeInmediato: "Consejo",
    directoARrhh: true,
  },
  {
    nombre: "Joel Isaí Choy Camey",
    puesto: "Auditor Interno",
    jefeInmediato: "Gloria Esperanza del Carmen Zarazúa Sesam",
  },
  {
    nombre: "Luis Fernando García Díaz",
    puesto: "Jefe de Contabilidad",
    jefeInmediato: "Gerson Abel Cruz Ruche",
  },
  {
    nombre: "Iliana Siomara Salazar Galindo",
    puesto: "Gerente de Gestión Humana",
    jefeInmediato: "Gloria Esperanza del Carmen Zarazúa Sesam",
  },
  {
    nombre: "Gerson Abel Cruz Ruche",
    puesto: "Gerente de Administración y Finanzas",
    jefeInmediato: "Gloria Esperanza del Carmen Zarazúa Sesam",
  },
  {
    nombre: "Claudia Marivel Boror Ticún",
    puesto: "Oficial de Gestión Humana",
    jefeInmediato: "Iliana Siomara Salazar Galindo",
  },
  {
    nombre: "Rosa Andrea Pellecer",
    puesto: "Oficial de Egresos y Activos",
    jefeInmediato: "Gerson Abel Cruz Ruche",
  },
  {
    nombre: "Byron René de León Morales",
    puesto: "Oficial de Ingresos y Compras",
    jefeInmediato: "Gerson Abel Cruz Ruche",
  },
  {
    nombre: "José Eligio Xinico Upún",
    puesto: "Gerente de Negocios",
    jefeInmediato: "Gloria Esperanza del Carmen Zarazúa Sesam",
  },
  {
    nombre: "Mario Mixrain Revolorio Rodas",
    puesto: "Asesor Legal",
    jefeInmediato: "Gloria Esperanza del Carmen Zarazúa Sesam",
  },
  {
    nombre: "Eva Maritza Gómez Osorio de Aroche",
    puesto: "Jefe de Operaciones",
    jefeInmediato: "Gloria Esperanza del Carmen Zarazúa Sesam",
  },
  {
    nombre: "Mildred Marilú Salazar Leal",
    puesto: "Oficial de Operaciones",
    jefeInmediato: "Eva Maritza Gómez Osorio de Aroche",
  },
  {
    nombre: "Samy Josue Ruiz Monzón",
    puesto: "Oficial de Soporte Técnico",
    jefeInmediato: "Gloria Esperanza del Carmen Zarazúa Sesam",
  },
  {
    nombre: "María Fernanda Siquibache Hernandez",
    puesto: "Oficial de Atención al Cliente",
    jefeInmediato: "Iliana Siomara Salazar Galindo",
  },
  {
    nombre: "Carlos Xol Chub",
    puesto: "Conserje",
    jefeInmediato: "Gerson Abel Cruz Ruche",
  },
  {
    nombre: "Marco Tulio Perez Garcia",
    puesto: "Gerente de Sucursal",
    jefeInmediato: "José Eligio Xinico Upún",
  },
  {
    nombre: "Yolanda Yohana Gómez Valle",
    puesto: "Oficial de Atención al Cliente",
    jefeInmediato: "Marco Tulio Perez Garcia",
  },
  {
    nombre: "Edith Irlanda Rosales Vásquez de Carranza",
    puesto: "Conserje",
    jefeInmediato: "Marco Tulio Perez Garcia",
  },
  {
    nombre: "Melgin Carol Barrios Mendoza",
    puesto: "Gerente de Sucursal",
    jefeInmediato: "José Eligio Xinico Upún",
  },
  {
    nombre: "Rocío Raquel Reyes de León",
    puesto: "Oficial de Atención al Cliente",
    jefeInmediato: "Melgin Carol Barrios Mendoza",
  },
  {
    nombre: "Verónica De La Cruz Ramos de Pérez",
    puesto: "Conserje",
    jefeInmediato: "Melgin Carol Barrios Mendoza",
  },
  {
    nombre: "Helio Noelí Agustín González",
    puesto: "Supervisor",
    jefeInmediato: "José Eligio Xinico Upún",
  },
  {
    nombre: "Yulissa Magaly Hernández Bámac de de León",
    puesto: "Oficial de Operaciones",
    jefeInmediato: "Melgin Carol Barrios Mendoza",
  },
  {
    nombre: "Wilfredo Grande Enriquez",
    puesto: "Gerente de Sucursal",
    jefeInmediato: "José Eligio Xinico Upún",
  },
  {
    nombre: "Ada Yesenia Sánchez López",
    puesto: "Oficial de Atención al Cliente",
    jefeInmediato: "Wilfredo Grande Enriquez",
  },
  {
    nombre: "Daniela Alejandra Sapón Macario",
    puesto: "Conserje",
    jefeInmediato: "Wilfredo Grande Enriquez",
  },
  {
    nombre: "David Elel Morales",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Marco Tulio Perez Garcia",
  },
  {
    nombre: "Jennifer Lizbeth Patzán Ramirez",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Marco Tulio Perez Garcia",
  },
  {
    nombre: "Axel Adonías Tum Olcot",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Marco Tulio Perez Garcia",
  },
  {
    nombre: "Ervin Rossi Alemán Rivera",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Marco Tulio Perez Garcia",
  },
  {
    nombre: "Gamaliel Arístides Orozco García",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Melgin Carol Barrios Mendoza",
  },
  {
    nombre: "Carlos Miguel López Yax",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Melgin Carol Barrios Mendoza",
  },
  {
    nombre: "Romulo Geovanni Batz Xúm",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Melgin Carol Barrios Mendoza",
  },
  {
    nombre: "Brandon Gabriel Gutierrez Flores",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Melgin Carol Barrios Mendoza",
  },
  {
    nombre: "Osvin Evelio Galicia Sian",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Wilfredo Grande Enriquez",
  },
  {
    nombre: "Kevin Fernando Perez Mijangos",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Wilfredo Grande Enriquez",
  },
  {
    nombre: "Diego Manuel Castillo Soto",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Wilfredo Grande Enriquez",
  },
  {
    nombre: "Elmer Roberto Chay Manzano",
    puesto: "Oficial de Crédito",
    jefeInmediato: "Wilfredo Grande Enriquez",
  },
];

@Component({
  selector: "app-aprobar-solicitudes",
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: "./aprobar-solicitudes.html",
  styleUrl: "./aprobar-solicitudes.css",
})
export class AprobarSolicitudesComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly http = inject(HttpClient);

  private readonly apiBaseUrl = "http://localhost:3000/api";
  private readonly hostBaseUrl = "http://localhost:3000";
  readonly usuario = this.authService.usuarioActual;

  readonly solicitudes = signal<SolicitudAprobacionItem[]>([]);
  readonly evidenciasFicha = signal<EvidenciaAdjuntaSolicitud[]>([]);
  readonly cargandoEvidencias = signal<boolean>(false);
  readonly cargando = signal<boolean>(false);
  readonly procesando = signal<boolean>(false);
  readonly exportandoReporte = signal<boolean>(false);
  readonly exportandoZip = signal<boolean>(false);
  readonly solicitudEnFicha = signal<SolicitudAprobacionItem | null>(null);
  readonly mostrarCuadroRechazo = signal<boolean>(false);
  readonly mensajeExito = signal<string>("");
  readonly mensajeError = signal<string>("");

  firmaTexto = "";
  observacionesTexto = "";
  motivoRechazoTexto = "";

  private normalizarTexto(valor: unknown): string {
    return String(valor ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\b(lic\.?|licda\.?|ing\.?|dr\.?|dra\.?)\b/gi, " ")
      .replace(/[^a-zA-Z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  private limpiarNombreJefe(nombre?: string | null): string {
    if (!nombre) return "";
    return String(nombre)
      .replace(/\s+de\s+alb[ií]zures\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  private extraerCandidatosUsuario(): Record<string, unknown>[] {
    const raw = this.usuario() as unknown;
    if (!raw || typeof raw !== "object") return [];

    const fuente = raw as Record<string, unknown>;
    return [
      fuente,
      typeof fuente["usuario"] === "object" && fuente["usuario"] !== null
        ? (fuente["usuario"] as Record<string, unknown>)
        : null,
      typeof fuente["empleado"] === "object" && fuente["empleado"] !== null
        ? (fuente["empleado"] as Record<string, unknown>)
        : null,
    ].filter((obj): obj is Record<string, unknown> => obj !== null);
  }

  readonly nombreUsuario = computed(() => {
    for (const u of this.extraerCandidatosUsuario()) {
      const nombre =
        u["nombre_completo"] ??
        u["nombreCompleto"] ??
        u["nombre"] ??
        u["nombre_empleados"] ??
        u["usuario"] ??
        u["correo"];
      if (nombre !== undefined && nombre !== null && String(nombre).trim() !== "") {
        return String(nombre).trim();
      }
    }
    return "Aprobador";
  });

  readonly esRrhh = computed(() => {
    const candidatos = this.extraerCandidatosUsuario();
    for (const u of candidatos) {
      if (
        u["es_admin"] === true ||
        u["es_admin"] === 1 ||
        u["admin"] === true ||
        u["admin"] === 1
      ) {
        return true;
      }

      const rolYPuesto = this.normalizarTexto(
        [
          u["rol"],
          u["rol_tipo"],
          u["tipo_usuario"],
          u["rol_nombre"],
          u["puesto"],
          u["cargo"],
          u["departamento"],
          u["area"],
        ]
          .filter((v) => v !== undefined && v !== null)
          .map((v) => String(v))
          .join(" ")
      );

      if (
        rolYPuesto.includes("rrhh") ||
        rolYPuesto.includes("recursos humanos") ||
        rolYPuesto.includes("gestion humana") ||
        rolYPuesto.includes("talento humano") ||
        rolYPuesto === "gh" ||
        rolYPuesto.includes("admin")
      ) {
        return true;
      }
    }

    const nombres = this.obtenerNombresUsuarioNormalizados();
    return nombres.some(
      (n) =>
        n.includes("iliana siomara salazar") ||
        n.includes("claudia marivel boror") ||
        n.includes("gloria esperanza del carmen zarazua")
    );
  });

  readonly codigoUsuario = computed(() => {
    for (const u of this.extraerCandidatosUsuario()) {
      const codigo = u["codigo_empleado"] ?? u["codigoEmpleado"] ?? u["codigo"];
      if (codigo !== undefined && codigo !== null && String(codigo).trim() !== "") {
        return String(codigo).trim();
      }
    }
    return "";
  });

  readonly empleadoIdUsuario = computed(() => {
    for (const u of this.extraerCandidatosUsuario()) {
      const id = u["empleado_id"] ?? u["empleadoId"] ?? u["id"];
      if (id !== undefined && id !== null && String(id).trim() !== "") {
        return String(id).trim();
      }
    }
    return "";
  });

  private obtenerNombresUsuarioNormalizados(): string[] {
    const nombres: string[] = [];
    for (const u of this.extraerCandidatosUsuario()) {
      for (const campo of [
        u["nombre_completo"],
        u["nombreCompleto"],
        u["nombre"],
        u["nombre_empleados"],
        u["nombre_empleado"],
      ]) {
        const norm = this.normalizarTexto(campo);
        if (norm && !nombres.includes(norm)) {
          nombres.push(norm);
        }
      }
    }
    const principal = this.normalizarTexto(this.nombreUsuario());
    if (principal && !nombres.includes(principal)) {
      nombres.unshift(principal);
    }
    return nombres;
  }

  ngOnInit(): void {
    this.cargarSolicitudes();
  }

  formatearFechaDDMMAAAA(fecha?: string | Date | null): string {
    if (!fecha) return "—";

    if (fecha instanceof Date && !Number.isNaN(fecha.getTime())) {
      const dia = String(fecha.getUTCDate()).padStart(2, "0");
      const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
      const anio = fecha.getUTCFullYear();
      return `${dia}/${mes}/${anio}`;
    }

    const texto = String(fecha).trim();
    if (!texto) return "—";

    if (/^\d{2}\/\d{2}\/\d{4}$/.test(texto)) {
      return texto;
    }

    const matchISO = texto.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (matchISO) {
      const [, anio, mes, dia] = matchISO;
      return `${dia}/${mes}/${anio}`;
    }

    return texto;
  }

  formatearRangoOFechasDDMMAAAA(rango?: string | null): string {
    if (!rango) return "—";
    const texto = String(rango).trim();
    if (!texto) return "—";

    return texto.replace(
      /\b(\d{4})-(\d{2})-(\d{2})\b/g,
      (_match, anio: string, mes: string, dia: string) => `${dia}/${mes}/${anio}`
    );
  }

  generarReporteExcel(): void {
    if (!this.esRrhh() || this.exportandoReporte()) return;

    this.exportandoReporte.set(true);
    this.mensajeError.set("");
    this.mensajeExito.set("");

    const rolCandidato = String(
      this.extraerCandidatosUsuario()
        .map(
          (u) =>
            u["rol"] ??
            u["rol_tipo"] ??
            u["tipo_usuario"] ??
            u["puesto"] ??
            ""
        )
        .find((v) => String(v).trim() !== "") ?? "GESTION_HUMANA"
    ).trim();

    this.http
      .get(`${this.apiBaseUrl}/vacaciones/reporte-mensual`, {
        headers: {
          "x-user-rol": rolCandidato || "GESTION_HUMANA",
        },
        responseType: "blob",
        observe: "response",
      })
      .subscribe({
        next: (response) => {
          try {
            const blob = response.body;
            if (!blob || blob.size === 0) {
              throw new Error("El archivo recibido está vacío.");
            }

            const disposition = response.headers.get("content-disposition") || "";
            const matchNombre = disposition.match(/filename="?([^";]+)"?/i);
            const hoy = new Date();
            const fechaFallback = `${String(hoy.getDate()).padStart(2, "0")}-${String(
              hoy.getMonth() + 1
            ).padStart(2, "0")}-${hoy.getFullYear()}`;
            const nombreArchivo =
              matchNombre?.[1]?.trim() ||
              `Control_Vacaciones_${fechaFallback}.xlsx`;

            const url = URL.createObjectURL(blob);
            const enlace = document.createElement("a");
            enlace.href = url;
            enlace.download = nombreArchivo;
            document.body.appendChild(enlace);
            enlace.click();
            document.body.removeChild(enlace);

            setTimeout(() => URL.revokeObjectURL(url), 1500);
            this.mensajeExito.set(
              `Reporte "${nombreArchivo}" descargado correctamente.`
            );
          } catch {
            this.mensajeError.set(
              "Ocurrió un error al descargar el reporte de Excel."
            );
          } finally {
            this.exportandoReporte.set(false);
          }
        },
        error: () => {
          this.exportandoReporte.set(false);
          this.mensajeError.set(
            "No se pudo descargar el reporte mensual de vacaciones desde el servidor."
          );
        },
      });
  }

  descargarReporteGeneralZip(): void {
    if (!this.esRrhh() || this.exportandoZip()) return;

    this.exportandoZip.set(true);
    this.mensajeError.set("");
    this.mensajeExito.set("");

    const rolCandidato = String(
      this.extraerCandidatosUsuario()
        .map(
          (u) =>
            u["rol"] ??
            u["rol_tipo"] ??
            u["tipo_usuario"] ??
            u["puesto"] ??
            ""
        )
        .find((v) => String(v).trim() !== "") ?? "GESTION_HUMANA"
    ).trim();

    this.http
      .get(`${this.apiBaseUrl}/solicitudes/reporte-general/zip`, {
        headers: {
          "x-user-nombre": this.nombreUsuario(),
          "x-user-rol": rolCandidato || "GESTION_HUMANA",
        },
        responseType: "blob",
        observe: "response",
      })
      .subscribe({
        next: (response) => {
          try {
            const blob = response.body;
            if (!blob || blob.size === 0) {
              throw new Error("El archivo ZIP recibido está vacío.");
            }

            const disposition = response.headers.get("content-disposition") || "";
            const matchNombre = disposition.match(/filename="?([^";]+)"?/i);
            const hoy = new Date();
            const fechaFallback = `${String(hoy.getDate()).padStart(2, "0")}-${String(
              hoy.getMonth() + 1
            ).padStart(2, "0")}-${hoy.getFullYear()}`;
            const nombreArchivo =
              matchNombre?.[1]?.trim() ||
              `Reporte_General_Gestion_Humana_${fechaFallback}.zip`;

            const url = URL.createObjectURL(blob);
            const enlace = document.createElement("a");
            enlace.href = url;
            enlace.download = nombreArchivo;
            document.body.appendChild(enlace);
            enlace.click();
            document.body.removeChild(enlace);

            setTimeout(() => URL.revokeObjectURL(url), 1500);
            this.mensajeExito.set(
              `Archivo ZIP "${nombreArchivo}" descargado correctamente.`
            );
          } catch {
            this.mensajeError.set(
              "Ocurrió un error al descargar el reporte general (.zip)."
            );
          } finally {
            this.exportandoZip.set(false);
          }
        },
        error: () => {
          this.exportandoZip.set(false);
          this.mensajeError.set(
            "No se pudo descargar el reporte general (.zip) desde el servidor."
          );
        },
      });
  }

  private buscarRegistroJerarquia(nombreColabNorm: string): RegistroJerarquia | undefined {
    if (!nombreColabNorm) return undefined;

    const exacto = JERARQUIA_EMPLEADOS.find(
      (r) => this.normalizarTexto(r.nombre) === nombreColabNorm
    );
    if (exacto) return exacto;

    const porInclusion = JERARQUIA_EMPLEADOS.find((r) => {
      const rNorm = this.normalizarTexto(r.nombre);
      return (
        (rNorm.length >= 6 && nombreColabNorm.includes(rNorm)) ||
        (nombreColabNorm.length >= 6 && rNorm.includes(nombreColabNorm))
      );
    });
    if (porInclusion) return porInclusion;

    const palabrasColab = nombreColabNorm.split(" ").filter((p) => p.length >= 3);
    if (palabrasColab.length >= 2) {
      return JERARQUIA_EMPLEADOS.find((r) => {
        const rNorm = this.normalizarTexto(r.nombre);
        const coincidencias = palabrasColab.filter((p) => rNorm.includes(p)).length;
        return coincidencias >= 2;
      });
    }

    return undefined;
  }

  private resolverJefePorJerarquia(
    jefeBackend: string,
    codigoEmp: string,
    nombreColabNorm: string
  ): { jefe: string; puesto: string; directoARrhh: boolean } {
    const match = this.buscarRegistroJerarquia(nombreColabNorm);

    if (match) {
      if (match.directoARrhh) {
        return {
          jefe: this.limpiarNombreJefe(jefeBackend) || "Gloria Esperanza del Carmen Zarazúa Sesam",
          puesto: match.puesto,
          directoARrhh: true,
        };
      }
      return {
        jefe: this.limpiarNombreJefe(jefeBackend) || match.jefeInmediato,
        puesto: match.puesto,
        directoARrhh: false,
      };
    }

    if (
      codigoEmp === "410" ||
      (nombreColabNorm.includes("eva") && nombreColabNorm.includes("maritza"))
    ) {
      return {
        jefe: this.limpiarNombreJefe(jefeBackend) || "Gloria Esperanza del Carmen Zarazúa Sesam",
        puesto: "Jefe de Operaciones",
        directoARrhh: false,
      };
    }

    return {
      jefe: this.limpiarNombreJefe(jefeBackend),
      puesto: "",
      directoARrhh: false,
    };
  }

  private coincideConJefeAsignado(item: SolicitudAprobacionItem): boolean {
    const jefeItemNorm = this.normalizarTexto(item.jefe_inmediato ?? "");
    const nombreColabNorm = this.normalizarTexto(item.nombre_colaborador ?? "");
    const nombresUsuario = this.obtenerNombresUsuarioNormalizados();
    const codigoUsuarioNorm = this.normalizarTexto(this.codigoUsuario());
    const idUsuarioNorm = this.normalizarTexto(this.empleadoIdUsuario());

    const esPropiaSolicitud = nombresUsuario.some(
      (uNom) =>
        nombreColabNorm &&
        (nombreColabNorm === uNom ||
          (uNom.length >= 6 && nombreColabNorm.includes(uNom)) ||
          (nombreColabNorm.length >= 6 && uNom.includes(nombreColabNorm)))
    );

    if (esPropiaSolicitud) {
      return false;
    }

    const matchColab = this.buscarRegistroJerarquia(nombreColabNorm);
    const jefeEfectivoNorm = this.normalizarTexto(
      matchColab?.jefeInmediato || item.jefe_inmediato || ""
    );

    if (!jefeEfectivoNorm && !jefeItemNorm) return false;

    const candidatosUsuario = [
      ...nombresUsuario,
      codigoUsuarioNorm,
      idUsuarioNorm,
    ].filter((v) => v.length > 0);

    return candidatosUsuario.some((cand) => {
      for (const objetivo of [jefeEfectivoNorm, jefeItemNorm].filter(Boolean)) {
        if (objetivo === cand) return true;
        if (cand.length >= 4 && objetivo.includes(cand)) return true;
        if (objetivo.length >= 4 && cand.includes(objetivo)) return true;

        const palabrasUsuario = cand.split(" ").filter((p) => p.length >= 3);
        const coincidencias = palabrasUsuario.filter((p) =>
          objetivo.includes(p)
        );
        if (coincidencias.length >= 2) return true;
      }
      return false;
    });
  }

  private correspondeAlAprobadorActual(item: SolicitudAprobacionItem): boolean {
    if (item.estado === "Aprobada" || item.estado === "Rechazada") {
      return false;
    }

    const jefeYaAprobo = item.estado_jefe === "Aprobado";

    if (!jefeYaAprobo && this.coincideConJefeAsignado(item)) {
      return true;
    }

    const nombresUsuario = this.obtenerNombresUsuarioNormalizados();
    const nombreColabNorm = this.normalizarTexto(item.nombre_colaborador ?? "");
    const esPropiaSolicitud = nombresUsuario.some(
      (uNom) =>
        nombreColabNorm &&
        (nombreColabNorm === uNom ||
          (uNom.length >= 6 && nombreColabNorm.includes(uNom)) ||
          (nombreColabNorm.length >= 6 && uNom.includes(nombreColabNorm)))
    );

    if (
      this.esRrhh() &&
      !esPropiaSolicitud &&
      jefeYaAprobo &&
      item.estado_evidencia === "Enviada" &&
      item.estado_gh !== "Aprobado"
    ) {
      return true;
    }

    return false;
  }

  private extraerDataUrlDesdeTexto(texto: string): string {
    const match = texto.match(
      /data:[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/
    );
    return match ? match[0] : "";
  }

  private extraerNombreEvidenciaDesdeTexto(texto: string): string {
    const match = texto.match(/Evidencia:\s*([^\n|]+)/i);
    return match ? match[1].trim() : "";
  }

  private normalizarSolicitud(raw: any): SolicitudAprobacionItem {
    const lineaEtapa = String(
      raw?.linea_proceso?.etapa_actual ?? raw?.etapa_flujo ?? ""
    ).toUpperCase();
    const estadoRaw = String(raw?.estado ?? raw?.estado_constancia ?? "").trim();
    const estadoJefeRaw = String(raw?.estado_jefe ?? "").trim();
    const estadoGhRaw = String(raw?.estado_gh ?? "").trim();

    const idResuelto = raw?.id ?? raw?.solicitud_id;

    const jefeBackend = this.limpiarNombreJefe(
      String(
        raw?.jefe_inmediato ??
          raw?.nombre_jefe_inmediato ??
          raw?.jefe ??
          raw?.nombre_jefe ??
          raw?.jefeInmediato ??
          raw?.nombreJefe ??
          raw?.encargado ??
          raw?.supervisor ??
          ""
      ).trim()
    );

    const codigoEmp = String(raw?.codigo_empleado ?? raw?.empleado_id ?? "").trim();
    const nombreColaboradorResuelto =
      raw?.nombre_colaborador ??
      raw?.nombre_completo ??
      raw?.nombre_solicitante ??
      raw?.empleado_nombre ??
      `Empleado #${raw?.empleado_id ?? ""}`;
    const nombreEmpNorm = this.normalizarTexto(nombreColaboradorResuelto);

    const jerarquia = this.resolverJefePorJerarquia(
      jefeBackend,
      codigoEmp,
      nombreEmpNorm
    );

    const ghAprobado =
      lineaEtapa === "APROBADA" ||
      estadoRaw === "Aprobada" ||
      estadoRaw === "Aprobado" ||
      estadoGhRaw === "Aprobado";

    const jefeAprobado =
      ghAprobado ||
      estadoJefeRaw === "Aprobado" ||
      lineaEtapa === "PENDIENTE_EVIDENCIA" ||
      lineaEtapa === "PENDIENTE_GH" ||
      lineaEtapa === "GESTION_HUMANA";

    const evidenciaEnviada =
      ghAprobado ||
      Boolean(raw?.evidencia_enviada) ||
      estadoRaw.toLowerCase() === "cargada" ||
      lineaEtapa === "PENDIENTE_GH" ||
      lineaEtapa === "GESTION_HUMANA";

    let estado: SolicitudAprobacionItem["estado"] = "Pendiente";
    let estadoJefe: SolicitudAprobacionItem["estado_jefe"] =
      estadoJefeRaw === "Rechazado"
        ? "Rechazado"
        : jefeAprobado
          ? "Aprobado"
          : "Pendiente";
    let estadoEvidencia: SolicitudAprobacionItem["estado_evidencia"] =
      evidenciaEnviada ? "Enviada" : "Pendiente";
    let estadoGh: SolicitudAprobacionItem["estado_gh"] =
      estadoGhRaw === "Rechazado"
        ? "Rechazado"
        : ghAprobado
          ? "Aprobado"
          : "Pendiente";

    if (
      lineaEtapa === "RECHAZADA" ||
      estadoRaw === "Rechazada" ||
      estadoRaw === "Rechazado" ||
      estadoJefe === "Rechazado" ||
      estadoGh === "Rechazado"
    ) {
      estado = "Rechazada";
    } else if (ghAprobado) {
      estado = "Aprobada";
      estadoJefe = "Aprobado";
      estadoEvidencia = "Enviada";
      estadoGh = "Aprobado";
    } else if (jefeAprobado) {
      estado = "En revisión";
    }

    const obsRaw = String(raw?.observaciones ?? "");
    const motivoRaw = String(raw?.motivo ?? "");
    const lineaStr = JSON.stringify(raw?.linea_proceso ?? {});

    const evidenciaBase64 = String(
      raw?.evidencia_base64 ??
        raw?.evidenciaBase64 ??
        raw?.archivo_base64 ??
        raw?.linea_proceso?.evidencia_base64 ??
        this.extraerDataUrlDesdeTexto(`${obsRaw} ${motivoRaw} ${lineaStr}`) ??
        ""
    ).trim();

    const evidenciaUrl = String(
      raw?.evidencia_url ??
        raw?.evidenciaUrl ??
        raw?.linea_proceso?.evidencia_url ??
        ""
    ).trim();

    const evidenciaNombre = String(
      raw?.evidencia_nombre ??
        raw?.evidenciaNombre ??
        raw?.archivo_nombre ??
        raw?.linea_proceso?.evidencia_nombre ??
        this.extraerNombreEvidenciaDesdeTexto(`${obsRaw} ${motivoRaw}`) ??
        ""
    ).trim();

    const fechaSolicitudLimpia = this.formatearFechaDDMMAAAA(
      raw?.fecha_solicitud ?? raw?.fecha_disfrute ?? ""
    );

    const rangoRaw =
      raw?.rango_o_fechas ??
      (raw?.fecha_disfrute ? String(raw.fecha_disfrute).slice(0, 10) : "");

    return {
      id: idResuelto,
      codigo_empleado: codigoEmp,
      empleado_id: raw?.empleado_id,
      nombre_colaborador: nombreColaboradorResuelto,
      cargo: raw?.cargo ?? raw?.puesto ?? jerarquia.puesto,
      sucursal: raw?.sucursal ?? raw?.lugar ?? "",
      jefe_inmediato: this.limpiarNombreJefe(jerarquia.jefe),
      directo_a_rrhh: jerarquia.directoARrhh,
      fecha_solicitud: fechaSolicitudLimpia,
      rango_o_fechas: this.formatearRangoOFechasDDMMAAAA(rangoRaw),
      dias_horas:
        raw?.dias_horas ??
        (raw?.dias_tomados !== undefined ? `${raw.dias_tomados} día(s)` : ""),
      motivo: raw?.motivo ?? raw?.observaciones ?? "Solicitud de permiso / vacaciones",
      evidencia_nombre: evidenciaNombre,
      evidencia_url: evidenciaUrl,
      evidencia_base64: evidenciaBase64,
      evidencias: Array.isArray(raw?.evidencias) ? raw.evidencias : [],
      estado_jefe: estadoJefe,
      estado_evidencia: estadoEvidencia,
      estado_gh: estadoGh,
      estado,
      observaciones: raw?.observaciones ?? "",
      motivo_rechazo: raw?.motivo_rechazo ?? "",
      linea_proceso: raw?.linea_proceso,
    };
  }

  construirUrlEvidencia(rutaArchivo: string): string {
    if (!rutaArchivo) return "";
    if (
      rutaArchivo.startsWith("http://") ||
      rutaArchivo.startsWith("https://") ||
      rutaArchivo.startsWith("data:")
    ) {
      return rutaArchivo;
    }
    const normalizada = rutaArchivo.startsWith("/")
      ? rutaArchivo
      : `/${rutaArchivo}`;
    return `${this.hostBaseUrl}${normalizada}`;
  }

  esImagenEvidencia(tipoMime: string | undefined, nombre: string | undefined): boolean {
    const mime = (tipoMime || "").toLowerCase();
    if (mime.startsWith("image/")) return true;
    return /\.(png|jpe?g|webp|gif)$/i.test(nombre || "");
  }

  tieneEvidenciaDescargable(ficha: SolicitudAprobacionItem): boolean {
    return Boolean(ficha.evidencia_url || ficha.evidencia_base64);
  }

  descargarEvidencia(ficha: SolicitudAprobacionItem): void {
    const origen =
      ficha.evidencia_base64 || this.construirUrlEvidencia(ficha.evidencia_url || "");
    if (!origen) return;

    const enlace = document.createElement("a");
    enlace.href = origen;
    enlace.download = ficha.evidencia_nombre || `evidencia_solicitud_${ficha.id}`;
    enlace.target = "_blank";
    enlace.rel = "noopener noreferrer";
    document.body.appendChild(enlace);
    enlace.click();
    document.body.removeChild(enlace);
  }

  cargarEvidenciasDeSolicitud(idNum: number): void {
    this.cargandoEvidencias.set(true);
    this.http
      .get<any>(`${this.apiBaseUrl}/vacaciones/${idNum}/evidencias`)
      .pipe(catchError(() => of({ evidencias: [] })))
      .subscribe((res) => {
        const lista = Array.isArray(res?.evidencias)
          ? res.evidencias
          : Array.isArray(res?.data)
            ? res.data
            : Array.isArray(res)
              ? res
              : [];
        this.evidenciasFicha.set(lista);
        this.cargandoEvidencias.set(false);
      });
  }

  abrirFicha(sol: SolicitudAprobacionItem): void {
    this.mensajeError.set("");
    this.mensajeExito.set("");
    this.solicitudEnFicha.set(sol);
    this.mostrarCuadroRechazo.set(false);
    this.motivoRechazoTexto = "";
    this.observacionesTexto = sol.observaciones || "";
    if (!this.firmaTexto.trim()) {
      this.firmaTexto = this.nombreUsuario();
    }
    this.evidenciasFicha.set(Array.isArray(sol.evidencias) ? sol.evidencias : []);

    const idNum = Number(sol.id);
    if (Number.isFinite(idNum) && idNum > 0) {
      this.cargarEvidenciasDeSolicitud(idNum);
    }
  }

  cerrarFicha(): void {
    this.solicitudEnFicha.set(null);
    this.evidenciasFicha.set([]);
    this.mostrarCuadroRechazo.set(false);
    this.motivoRechazoTexto = "";
  }

  alternarCuadroRechazo(): void {
    this.mensajeError.set("");
    const siguienteEstado = !this.mostrarCuadroRechazo();
    this.mostrarCuadroRechazo.set(siguienteEstado);
    if (!siguienteEstado) {
      this.motivoRechazoTexto = "";
    }
  }

  esEtapaGestionHumana(ficha: SolicitudAprobacionItem): boolean {
    return (
      Boolean(ficha.directo_a_rrhh) ||
      (ficha.estado_jefe === "Aprobado" && ficha.estado_evidencia === "Enviada") ||
      ficha.estado === "En revisión"
    );
  }

  aprobarYEnviarAGestionHumana(): void {
    const ficha = this.solicitudEnFicha();
    if (!ficha || this.procesando()) return;

    this.mensajeError.set("");
    this.mensajeExito.set("");

    const firmaFinal = this.firmaTexto.trim() || this.nombreUsuario();
    const obsFinal = this.observacionesTexto.trim();
    const etapaGh = this.esEtapaGestionHumana(ficha);

    const payload = etapaGh
      ? {
          accion: "aprobar_gh",
          estado: "Aprobada",
          estado_gh: "Aprobado",
          estado_jefe: "Aprobado",
          firma_gh: firmaFinal,
          aprobado_por_gh: firmaFinal,
          observaciones: obsFinal,
        }
      : {
          accion: "aprobar_jefe",
          estado: "En revisión",
          estado_jefe: "Aprobado",
          firma_jefe: firmaFinal,
          aprobado_por_jefe: firmaFinal,
          observaciones: obsFinal,
        };

    this.procesando.set(true);
    this.http
      .put<any>(`${this.apiBaseUrl}/vacaciones/${ficha.id}/aprobar`, payload)
      .pipe(
        catchError(() =>
          this.http.patch<any>(`${this.apiBaseUrl}/vacaciones/${ficha.id}`, payload)
        )
      )
      .subscribe({
        next: () => {
          this.procesando.set(false);
          this.mensajeExito.set(
            etapaGh
              ? `Solicitud #${ficha.id} aprobada y finalizada en Gestión Humana.`
              : `Solicitud #${ficha.id} firmada, aprobada y enviada a Gestión Humana.`
          );
          this.cerrarFicha();
          this.cargarSolicitudes();
        },
        error: (err) => {
          this.procesando.set(false);
          this.mensajeError.set(
            err?.error?.message ||
              err?.error?.error ||
              "No se pudo procesar la aprobación de la solicitud."
          );
        },
      });
  }

  confirmarRechazo(): void {
    const ficha = this.solicitudEnFicha();
    if (!ficha || this.procesando()) return;

    const motivoRechazo = this.motivoRechazoTexto.trim();
    if (!motivoRechazo) {
      this.mensajeError.set("Escribe el motivo del rechazo antes de confirmar.");
      return;
    }

    this.mensajeError.set("");
    this.mensajeExito.set("");

    const firmaFinal = this.firmaTexto.trim() || this.nombreUsuario();
    const obsFinal = this.observacionesTexto.trim();
    const etapaGh = this.esEtapaGestionHumana(ficha);

    const payload = {
      accion: etapaGh ? "rechazar_gh" : "rechazar_jefe",
      estado: "Rechazada",
      estado_jefe: etapaGh ? ficha.estado_jefe : "Rechazado",
      estado_gh: etapaGh ? "Rechazado" : ficha.estado_gh,
      motivo_rechazo: motivoRechazo,
      rechazado_por: firmaFinal,
      firma_rechazo: firmaFinal,
      observaciones: obsFinal || motivoRechazo,
    };

    this.procesando.set(true);
    this.http
      .put<any>(`${this.apiBaseUrl}/vacaciones/${ficha.id}/rechazar`, payload)
      .pipe(
        catchError(() =>
          this.http.patch<any>(`${this.apiBaseUrl}/vacaciones/${ficha.id}`, payload)
        )
      )
      .subscribe({
        next: () => {
          this.procesando.set(false);
          this.mensajeExito.set(`Solicitud #${ficha.id} rechazada correctamente.`);
          this.cerrarFicha();
          this.cargarSolicitudes();
        },
        error: (err) => {
          this.procesando.set(false);
          this.mensajeError.set(
            err?.error?.message ||
              err?.error?.error ||
              "No se pudo registrar el rechazo de la solicitud."
          );
        },
      });
  }

  cargarSolicitudes(): void {
    this.cargando.set(true);
    this.mensajeError.set("");

    this.http
      .get<any>(`${this.apiBaseUrl}/vacaciones`)
      .pipe(catchError(() => of([])))
      .subscribe((res) => {
        const lista = Array.isArray(res)
          ? res
          : Array.isArray(res?.data)
            ? res.data
            : Array.isArray(res?.registros)
              ? res.registros
              : Array.isArray(res?.solicitudes)
                ? res.solicitudes
                : [];

        const filtradas = lista
          .map((item: any) => this.normalizarSolicitud(item))
          .filter((item: SolicitudAprobacionItem) =>
            this.correspondeAlAprobadorActual(item)
          );

        this.solicitudes.set(filtradas);
        this.cargando.set(false);
      });
  }
}