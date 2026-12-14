/// <reference types="vite/client" />
import type { CargaReportesApi, FormularioCaptura, GuardarCaptura, HistorialCaptura, PreviaCaptura, VersionCaptura, ProgresoConsultaBi } from '../modules/carga-reportes/types';
import type { ResultadoOrigenBi } from '../modules/carga-reportes/origen-bi.types';

interface ErrorApi { message?: string; }
interface TareaBi { id: string; estado: 'procesando' | 'completada' | 'fallida' | 'cancelada'; progreso: ProgresoConsultaBi | null; resultado?: ResultadoOrigenBi; error?: string; }
export class ErrorCargaReportes extends Error { constructor(message: string, public status: number) { super(message); } }
export function crearCargaReportesApi(pedir: typeof fetch = fetch): CargaReportesApi {
  const base = (import.meta.env.VITE_API_URL ?? '/api/v1').replace(/\/$/, '') + '/carga-reportes-estadisticos';
  async function solicitar<T>(ruta: string, datos?: unknown, signal?: AbortSignal, metodo?: 'POST' | 'DELETE'): Promise<T> {
    const token = localStorage.getItem('token');
    const r = await pedir(base + ruta, { method: metodo || (datos ? 'POST' : 'GET'), signal, cache: 'no-store',
      headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(datos ? { 'Content-Type': 'application/json' } : {}) },
      ...(datos ? { body: JSON.stringify(datos) } : {}),
    });
    if (!r.ok) {
      const error: ErrorApi | null = await r.json().catch(() => null);
      if (r.status === 401) {
        ['token', 'user', 'debe_cambiar_password'].forEach(k => localStorage.removeItem(k));
        window.location.href = '/login';
      }
      throw new ErrorCargaReportes(error?.message || `No se pudo consultar Carga de Datos de Reportes. HTTP ${r.status}`, r.status);
    }
    if (!r.headers.get('content-type')?.includes('application/json')) throw new ErrorCargaReportes('El servidor no devolvió una respuesta válida.', 502);
    return r.json();
  }
  const esperar = (signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    const cancelar = () => { clearTimeout(timer); signal?.removeEventListener('abort', cancelar); reject(signal?.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', cancelar); resolve(); }, 1500);
    signal?.addEventListener('abort', cancelar, { once: true });
  });
  return {
    responsable: signal => solicitar<{ id: number; nombre: string }>('/responsable', undefined, signal),
    formularios: signal => solicitar<FormularioCaptura[]>('/formularios', undefined, signal),
    historial: (id, periodo, signal) => solicitar<HistorialCaptura>(`/${encodeURIComponent(id)}?${new URLSearchParams({ ...periodo })}`, undefined, signal),
    previsualizar: (id, datos, signal) => solicitar<PreviaCaptura>(`/${encodeURIComponent(id)}/vista-previa`, datos, signal),
    guardar: (id, datos, signal) => solicitar<VersionCaptura>(`/${encodeURIComponent(id)}/versiones`, datos, signal),
    async origenBi(id, periodo, signal, progreso) {
      const ruta = `/${encodeURIComponent(id)}/origen-bi/tareas`;
      let tareaId = '', completada = false;
      try {
        let tarea = await solicitar<TareaBi>(ruta, periodo, signal, 'POST');
        if (!/^[a-f0-9-]{36}$/.test(tarea.id)) throw new ErrorCargaReportes('El servidor no devolvió una consulta válida.', 502);
        tareaId = tarea.id;
        while (true) {
          signal?.throwIfAborted();
          progreso?.(tarea.progreso);
          if (tarea.estado === 'completada' && tarea.resultado) { completada = true; return tarea.resultado; }
          if (tarea.estado === 'fallida' || tarea.estado === 'cancelada') { completada = true; throw new ErrorCargaReportes(tarea.error || 'No se pudo completar la consulta.', 502); }
          if (tarea.estado !== 'procesando') throw new ErrorCargaReportes('El servidor no devolvió un estado válido.', 502);
          await esperar(signal);
          tarea = await solicitar<TareaBi>(`${ruta}/${encodeURIComponent(tareaId)}`, undefined, signal);
          if (tarea.id !== tareaId) throw new ErrorCargaReportes('La consulta devolvió otro identificador.', 502);
        }
      } finally {
        if (tareaId && !completada) void solicitar(`${ruta}/${encodeURIComponent(tareaId)}`, undefined, undefined, 'DELETE').catch(() => {});
      }
    },
  };
}
export const cargaReportesApi = crearCargaReportesApi();
