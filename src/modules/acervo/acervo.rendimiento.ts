import { AppError } from '../../utils/AppError';
import type { ControlConsultaAcervo } from './acervo.search.cancelacion';

/** Una instancia por repositorio, después de validar el acceso. Sin almacenamiento persistente. */
export class MemoriaAcervo {
  private readonly entradas = new Map<string, { fin: number; json: string; bytes: number }>();
  private bytes = 0;
  private retirar(clave: string) {
    this.bytes -= this.entradas.get(clave)?.bytes ?? 0;
    this.entradas.delete(clave);
  }
  leer<T>(clave: string): T | undefined {
    const entrada = this.entradas.get(clave);
    if (!entrada) return;
    if (entrada.fin <= Date.now()) { this.retirar(clave); return; }
    return JSON.parse(entrada.json) as T;
  }
  guardar<T>(clave: string, respuesta: T, vigencia: number) {
    const json = JSON.stringify(respuesta);
    const bytes = Buffer.byteLength(json) + Buffer.byteLength(clave);
    if (bytes > 1024 * 1024) return;
    this.retirar(clave);
    while (this.entradas.size >= 128 || this.bytes + bytes > 16 * 1024 * 1024) {
      this.retirar(this.entradas.keys().next().value);
    }
    this.entradas.set(clave, { fin: Date.now() + vigencia, bytes, json });
    this.bytes += bytes;
  }
}

/** Dos lecturas de listado como máximo. Queda una conexión para el detalle.
 * La espera sucede fuera de Knex y no consume una conexión. */
export class TurnosAcervo {
  private activos = 0;
  private pendientes: Array<() => void> = [];
  async ejecutar<T>(control: ControlConsultaAcervo | undefined, tarea: () => Promise<T>): Promise<T> {
    if (this.activos >= 2) {
      if (this.pendientes.length >= 32) throw new AppError('Hay demasiadas búsquedas en curso. Vuelve a intentar.', 429);
      await new Promise<void>(turno => this.pendientes.push(turno));
    } else this.activos++;
    try {
      if (control?.cancelada) throw new AppError('Búsqueda cancelada por el usuario.', 499);
      return await tarea();
    } finally {
      const turno = this.pendientes.shift();
      if (turno) turno(); else this.activos--;
    }
  }
}
