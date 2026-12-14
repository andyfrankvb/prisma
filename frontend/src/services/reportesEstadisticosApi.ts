/// <reference types="vite/client" />
import type { PeriodoReporte, ReporteId, ReportesApi, VistaPreviaCompleta, VistaPreviaReporte } from '../modules/reportes-estadisticos/types';
import { DATOS_CAMBIARON_REPORTES, SIN_DATOS_REPORTES } from '../modules/reportes-estadisticos/mensajes';

interface ErrorApi { message?: string; }
export class ErrorReportes extends Error { constructor(message: string, public status: number) { super(message); } }
export function crearReportesEstadisticosApi(pedir: typeof fetch = fetch): ReportesApi {
  const base = (import.meta.env.VITE_API_URL ?? '/api/v1').replace(/\/$/, '') + '/reportes-estadisticos';
  async function get(id: ReporteId | 'todos', periodo: PeriodoReporte, pdf: boolean, huella: string, signal?: AbortSignal): Promise<Response> {
    const query = new URLSearchParams({ desde: periodo.desde, hasta: periodo.hasta });
    if (pdf) query.set('huella', huella);
    const token = localStorage.getItem('token');
    const respuesta = await pedir(`${base}/${id === 'todos' ? 'todos' : 'reportes/' + encodeURIComponent(id)}${pdf ? '/pdf' : ''}?${query}`, {
      signal, headers: token ? { Authorization: 'Bearer ' + token } : {}, cache: 'no-store',
    });
    if (!respuesta.ok) {
      const error: ErrorApi | null = await respuesta.json().catch(() => null);
      if (respuesta.status === 401) {
        ['token', 'user', 'debe_cambiar_password'].forEach(k => localStorage.removeItem(k));
        window.location.href = '/login';
      }
      const cambio = respuesta.status === 409 && pdf && /Los datos cambiaron|Actualiza la vista previa/i.test(error?.message || '');
      const mensaje = respuesta.status >= 500 || respuesta.status === 409 ? (cambio ? DATOS_CAMBIARON_REPORTES : SIN_DATOS_REPORTES)
        : error?.message || SIN_DATOS_REPORTES;
      throw new ErrorReportes(mensaje, respuesta.status);
    }
    return respuesta;
  }
  async function documento(respuesta: Response): Promise<Blob> {
    if (!respuesta.headers.get('content-type')?.includes('application/pdf')) throw new Error('El servidor no devolvió un PDF válido.');
    return respuesta.blob();
  }
  return {
    generarTodos: async (periodo, signal): Promise<VistaPreviaCompleta> => (await get('todos', periodo, false, '', signal)).json(),
    exportarTodos: async (vista, signal) => documento(await get('todos', vista.periodo, true, vista.huella, signal)),
    generar: async (id, periodo, signal): Promise<VistaPreviaReporte> => (await get(id, periodo, false, '', signal)).json(),
    exportar: async (reporte, signal) => {
      const respuesta = await get(reporte.id, reporte.periodo, true, reporte.huella, signal);
      return documento(respuesta);
    },
  };
}
export const reportesEstadisticosApi = crearReportesEstadisticosApi();
