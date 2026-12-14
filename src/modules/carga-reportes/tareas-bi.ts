import { randomUUID } from 'crypto';
import { AppError } from '../../utils/AppError';
import { logger } from '../../utils/logger';
import { crearLectorBi } from '../reportes-estadisticos/motor-bi-crudo';
import { crearServicioOrigenBi } from '../reportes-estadisticos/origen-bi';
import type { ProgresoExtraccionBi } from '../reportes-estadisticos/motor-bi-crudo';
import type { ResultadoOrigenBi } from '../reportes-estadisticos/origen-bi';
import type { PeriodoReporte } from '../reportes-estadisticos/types';

export const MAX_TIEMPO_TAREA_BI = 15 * 60 * 1000;
type Estado = 'procesando' | 'completada' | 'fallida' | 'cancelada';
export interface VistaTareaBi { id: string; reporte: string; periodo: PeriodoReporte; estado: Estado; progreso: ProgresoExtraccionBi | null; resultado?: ResultadoOrigenBi; error?: string; }
interface TareaBi extends VistaTareaBi { usuario: number; controller: AbortController; ultimoAcceso: number; finalizada?: number; limite: NodeJS.Timeout; vigilar: NodeJS.Timeout; }
export interface GestorTareasBi {
  iniciar(usuario: number, reporte: string, periodo: PeriodoReporte): VistaTareaBi;
  consultar(usuario: number, reporte: string, id: string): VistaTareaBi;
  cancelar(usuario: number, reporte: string, id: string): VistaTareaBi;
}
type Ejecutar = (reporte: string, periodo: PeriodoReporte, signal: AbortSignal, progreso: (p: ProgresoExtraccionBi) => void) => Promise<ResultadoOrigenBi>;

/** Una extracción activa por proceso. Los resultados contienen sólo resúmenes y caducan. */
export function crearGestorTareasBi(opciones: { ejecutar?: Ejecutar; maxMs?: number; inactividadMs?: number; retencionMs?: number; ahora?: () => number } = {}): GestorTareasBi {
  const maxMs = opciones.maxMs ?? MAX_TIEMPO_TAREA_BI, inactividadMs = opciones.inactividadMs ?? 90000, retencionMs = opciones.retencionMs ?? 300000;
  if (![maxMs, inactividadMs, retencionMs].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error('Duraciones de tarea BI inválidas.');
  const ahora = opciones.ahora ?? Date.now;
  const ejecutar: Ejecutar = opciones.ejecutar ?? ((id, periodo, signal, progreso) => crearServicioOrigenBi(crearLectorBi(undefined, { esperaMs: maxMs, progreso })).consultar(id, periodo, signal));
  const tareas = new Map<string, TareaBi>();
  let activa: TareaBi | undefined;
  const vista = (t: TareaBi): VistaTareaBi => ({ id: t.id, reporte: t.reporte, periodo: { ...t.periodo }, estado: t.estado,
    progreso: t.progreso ? { ...t.progreso } : null, ...(t.resultado ? { resultado: t.resultado } : {}), ...(t.error ? { error: t.error } : {}) });
  const finalizar = (t: TareaBi) => { clearTimeout(t.limite); clearInterval(t.vigilar); t.finalizada = ahora(); };
  const detener = (t: TareaBi, estado: 'fallida' | 'cancelada', error: string) => {
    if (t.estado !== 'procesando') return;
    t.estado = estado; t.error = error; t.controller.abort(); finalizar(t);
    // El puesto se libera cuando la extracción realmente termina, no sólo al solicitar cancelación.
  };
  const buscar = (usuario: number, reporte: string, id: string) => {
    const t = tareas.get(id);
    if (!t || t.usuario !== usuario || t.reporte !== reporte || (t.finalizada !== undefined && ahora() - t.finalizada > retencionMs)) throw new AppError('La consulta ya no está disponible. Vuelve a iniciarla.', 404);
    t.ultimoAcceso = ahora(); return t;
  };
  return {
    iniciar(usuario, reporte, periodo) {
      for (const [id, t] of tareas) if (t.finalizada !== undefined && ahora() - t.finalizada > retencionMs) tareas.delete(id);
      if (activa) {
        if (activa.estado === 'procesando' && activa.usuario === usuario && activa.reporte === reporte && activa.periodo.desde === periodo.desde && activa.periodo.hasta === periodo.hasta) { activa.ultimoAcceso = ahora(); return vista(activa); }
        throw new AppError('Hay una extracción en curso. Espera a que termine o cancela tu consulta anterior.', 429);
      }
      while (tareas.size >= 20) { const anterior = [...tareas.values()].find(t => t.finalizada !== undefined); if (!anterior) break; tareas.delete(anterior.id); }
      const t: TareaBi = { id: randomUUID(), usuario, reporte, periodo: { ...periodo }, estado: 'procesando', progreso: null, controller: new AbortController(), ultimoAcceso: ahora(), limite: undefined!, vigilar: undefined! };
      t.limite = setTimeout(() => detener(t, 'fallida', 'La extracción no terminó en 15 minutos. No se publicaron resultados parciales. Contacta al administrador de la API.'), maxMs); t.limite.unref?.();
      t.vigilar = setInterval(() => { if (ahora() - t.ultimoAcceso > inactividadMs) detener(t, 'cancelada', 'La consulta se canceló por inactividad. Vuelve a iniciarla.'); }, Math.min(inactividadMs, 5000)); t.vigilar.unref?.();
      activa = t; tareas.set(t.id, t);
      setImmediate(() => {
        if (t.controller.signal.aborted) { if (activa === t) activa = undefined; return; }
        void Promise.resolve().then(() => ejecutar(reporte, t.periodo, t.controller.signal, p => { if (t.estado === 'procesando') t.progreso = { ...p }; })).then(resultado => {
          if (t.estado !== 'procesando' || t.controller.signal.aborted) return;
          if (resultado.reporte !== t.reporte || resultado.periodo.desde !== t.periodo.desde || resultado.periodo.hasta !== t.periodo.hasta) throw new AppError('La extracción devolvió otro reporte o corte.', 502);
          t.resultado = resultado; t.estado = 'completada'; finalizar(t);
        }).catch(e => {
          if (t.estado !== 'procesando') return;
          logger.warn({ err: e, reporte }, 'No se completó la extracción administrativa');
          t.estado = 'fallida'; t.error = e instanceof AppError ? e.message : 'No se pudo completar la extracción. No se publicaron resultados parciales.'; finalizar(t);
        }).finally(() => { if (activa === t) activa = undefined; });
      });
      return vista(t);
    },
    consultar(usuario, reporte, id) { return vista(buscar(usuario, reporte, id)); },
    cancelar(usuario, reporte, id) { const t = buscar(usuario, reporte, id); detener(t, 'cancelada', 'Consulta cancelada. No se guardaron ni publicaron resultados parciales.'); return vista(t); },
  };
}
