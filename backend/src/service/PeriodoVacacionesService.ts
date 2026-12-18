import {
  PeriodoVacacionesRepository,
  type ActualizarPeriodoVacacionesInput,
  type CrearPeriodoVacacionesInput,
} from "../repositories/PeriodoVacacionesRepository.ts";

export class PeriodoVacacionesService {
  private readonly periodoRepo: PeriodoVacacionesRepository;

  constructor(periodoRepo = new PeriodoVacacionesRepository()) {
    this.periodoRepo = periodoRepo;
  }

  private normalizarFechaUtc(fechaInput: string | Date): Date {
    if (fechaInput instanceof Date) {
      return new Date(
        Date.UTC(
          fechaInput.getUTCFullYear(),
          fechaInput.getUTCMonth(),
          fechaInput.getUTCDate()
        )
      );
    }

    const str = String(fechaInput).trim();

    const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
      return new Date(
        Date.UTC(
          Number(isoMatch[1]),
          Number(isoMatch[2]) - 1,
          Number(isoMatch[3])
        )
      );
    }

    const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dmyMatch) {
      return new Date(
        Date.UTC(
          Number(dmyMatch[3]),
          Number(dmyMatch[2]) - 1,
          Number(dmyMatch[1])
        )
      );
    }

    const parsed = new Date(str);
    return new Date(
      Date.UTC(
        parsed.getUTCFullYear(),
        parsed.getUTCMonth(),
        parsed.getUTCDate()
      )
    );
  }

  private sumarUnAnioUtc(fecha: Date): Date {
    const anio = fecha.getUTCFullYear() + 1;
    const mes = fecha.getUTCMonth();
    const diaDeseado = fecha.getUTCDate();
    const ultimoDiaMes = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
    const diaFinal = Math.min(diaDeseado, ultimoDiaMes);
    return new Date(Date.UTC(anio, mes, diaFinal));
  }

  private toIsoDate(fecha: Date): string {
    const y = fecha.getUTCFullYear();
    const m = String(fecha.getUTCMonth() + 1).padStart(2, "0");
    const d = String(fecha.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  async sincronizarPeriodosEmpleado(
    empleadoId: number,
    fechaIngreso: string | Date,
    diasPorPeriodo = 15
  ) {
    if (!empleadoId || !fechaIngreso) {
      return this.periodoRepo.obtenerPorEmpleadoId(empleadoId);
    }

    const hoy = this.normalizarFechaUtc(new Date());
    const ingresoUtc = this.normalizarFechaUtc(fechaIngreso);

    if (Number.isNaN(ingresoUtc.getTime())) {
      return this.periodoRepo.obtenerPorEmpleadoId(empleadoId);
    }

    const existentes = await this.periodoRepo.obtenerPorEmpleadoId(empleadoId);
    const ordenados = [...(existentes ?? [])].sort(
      (a: any, b: any) =>
        this.normalizarFechaUtc(a.fecha_inicio_periodo).getTime() -
        this.normalizarFechaUtc(b.fecha_inicio_periodo).getTime()
    );

    let cursorInicio: Date =
      ordenados.length === 0
        ? ingresoUtc
        : this.normalizarFechaUtc(
            (ordenados[ordenados.length - 1] as any).fecha_fin_periodo
          );

    while (hoy >= cursorInicio) {
      const cursorFin = this.sumarUnAnioUtc(cursorInicio);
      const inicioStr = this.toIsoDate(cursorInicio);
      const finStr = this.toIsoDate(cursorFin);

      const yaExiste = ordenados.some(
        (p: any) =>
          this.toIsoDate(this.normalizarFechaUtc(p.fecha_inicio_periodo)) ===
            inicioStr &&
          this.toIsoDate(this.normalizarFechaUtc(p.fecha_fin_periodo)) === finStr
      );

      if (!yaExiste) {
        const nuevoId = await this.periodoRepo.crear({
          empleado_id: empleadoId,
          fecha_inicio_periodo: inicioStr,
          fecha_fin_periodo: finStr,
          dias_disponibles: diasPorPeriodo,
        } as CrearPeriodoVacacionesInput);

        const creado = await this.periodoRepo.obtenerPorId(nuevoId);
        if (creado) {
          ordenados.push(creado);
        }
      }

      cursorInicio = cursorFin;
    }

    return ordenados;
  }

  async crearSiguientePeriodo(
    empleadoId: number,
    fechaIngreso?: string | Date,
    diasPorPeriodo = 15
  ) {
    const existentes = await this.periodoRepo.obtenerPorEmpleadoId(empleadoId);
    const ordenados = [...(existentes ?? [])].sort(
      (a: any, b: any) =>
        this.normalizarFechaUtc(a.fecha_inicio_periodo).getTime() -
        this.normalizarFechaUtc(b.fecha_inicio_periodo).getTime()
    );

    let inicioSiguiente: Date;
    if (ordenados.length > 0) {
      const ultimo: any = ordenados[ordenados.length - 1];
      inicioSiguiente = this.normalizarFechaUtc(ultimo.fecha_fin_periodo);
    } else if (fechaIngreso) {
      inicioSiguiente = this.normalizarFechaUtc(fechaIngreso);
    } else {
      throw new Error(
        "No se puede determinar la fecha de inicio del siguiente período"
      );
    }

    const finSiguiente = this.sumarUnAnioUtc(inicioSiguiente);
    const inicioStr = this.toIsoDate(inicioSiguiente);
    const finStr = this.toIsoDate(finSiguiente);

    const yaExiste = ordenados.find(
      (p: any) =>
        this.toIsoDate(this.normalizarFechaUtc(p.fecha_inicio_periodo)) ===
          inicioStr &&
        this.toIsoDate(this.normalizarFechaUtc(p.fecha_fin_periodo)) === finStr
    );

    if (yaExiste) {
      return yaExiste;
    }

    const nuevoId = await this.periodoRepo.crear({
      empleado_id: empleadoId,
      fecha_inicio_periodo: inicioStr,
      fecha_fin_periodo: finStr,
      dias_disponibles: diasPorPeriodo,
    } as CrearPeriodoVacacionesInput);

    return this.periodoRepo.obtenerPorId(nuevoId);
  }

  async listarPeriodos() {
    return this.periodoRepo.obtenerTodos();
  }

  async obtenerPeriodo(id: number) {
    const periodo = await this.periodoRepo.obtenerPorId(id);
    if (!periodo) {
      throw new Error("Periodo de vacaciones no encontrado");
    }
    return periodo;
  }

  async listarPorEmpleado(
    empleadoId: number,
    fechaIngreso?: string | Date,
    diasPorPeriodo = 15
  ) {
    if (fechaIngreso) {
      return this.sincronizarPeriodosEmpleado(
        empleadoId,
        fechaIngreso,
        diasPorPeriodo
      );
    }
    return this.periodoRepo.obtenerPorEmpleadoId(empleadoId);
  }

  async crearPeriodo(input: CrearPeriodoVacacionesInput) {
    if (
      !input.empleado_id ||
      !input.fecha_inicio_periodo ||
      !input.fecha_fin_periodo
    ) {
      throw new Error(
        "Faltan campos obligatorios (empleado_id, fecha_inicio_periodo, fecha_fin_periodo)"
      );
    }

    if (input.fecha_fin_periodo < input.fecha_inicio_periodo) {
      throw new Error(
        "La fecha_fin_periodo no puede ser menor que fecha_inicio_periodo"
      );
    }

    const dias = input.dias_disponibles ?? 15;
    if (dias < 0) {
      throw new Error("dias_disponibles no puede ser negativo");
    }

    const nuevoId = await this.periodoRepo.crear({
      ...input,
      dias_disponibles: dias,
    });

    return this.periodoRepo.obtenerPorId(nuevoId);
  }

  async actualizarPeriodo(id: number, input: ActualizarPeriodoVacacionesInput) {
    const actual = await this.periodoRepo.obtenerPorId(id);
    if (!actual) {
      throw new Error("Periodo de vacaciones no encontrado");
    }

    const fechaInicio =
      input.fecha_inicio_periodo ?? actual.fecha_inicio_periodo;
    const fechaFin = input.fecha_fin_periodo ?? actual.fecha_fin_periodo;

    if (fechaFin < fechaInicio) {
      throw new Error(
        "La fecha_fin_periodo no puede ser menor que fecha_inicio_periodo"
      );
    }

    if (input.dias_disponibles !== undefined && input.dias_disponibles < 0) {
      throw new Error("dias_disponibles no puede ser negativo");
    }

    const actualizado = await this.periodoRepo.actualizar(id, input);
    if (!actualizado) {
      throw new Error("No se pudo actualizar el periodo de vacaciones");
    }

    return this.periodoRepo.obtenerPorId(id);
  }

  async eliminarPeriodo(id: number) {
    const eliminado = await this.periodoRepo.eliminar(id);
    if (!eliminado) {
      throw new Error("Periodo de vacaciones no encontrado");
    }
    return { eliminado: true };
  }
}