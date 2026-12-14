import { AppError } from '../../utils/AppError';
/** JSON tipado para el contrato de transporte; la traducción de columnas es independiente. */
export type JsonBi = null | boolean | number | string | JsonBi[] | { [clave: string]: JsonBi };
export const DATASETS_REPORTES = { ciudadano: 34, 'portal-notarios': 20, notarios: 16, foraneos: 57, alertas: 58, vivienda: 16 } as const;
const DATASETS_PERMITIDOS = new Set<number>([...Object.values(DATASETS_REPORTES), 28]);
export interface ConsultaBi {
  datasetId: number; dimensions: string[];
  metrics: { column: string; type: 'COUNT' | 'COUNT_DISTINCT' | 'SUM' | 'AVG'; alias?: string }[];
  limit: number; offset: number;
  timeFilter?: { column: string; grain: 'day' | 'month'; start: string; end: string };
  filters?: { column: string; value: string | number }[];
  sorts?: { column: string; direction: 'ASC' | 'DESC' }[];
}
export interface MotorBi { esquema(datasetId: number, signal?: AbortSignal): Promise<JsonBi>; ejecutar(consulta: ConsultaBi, signal?: AbortSignal): Promise<JsonBi>; }
export function crearMotorBi(pedir: typeof fetch = fetch, config = { url: process.env.REPORTES_BI_URL || 'http://10.1.100.135:30516', token: process.env.REPORTES_BI_TOKEN || '' }): MotorBi {
  async function solicitar(datasetId: number, consulta?: ConsultaBi, signal?: AbortSignal): Promise<JsonBi> {
    if (!DATASETS_PERMITIDOS.has(datasetId)) throw new AppError('Dataset no permitido para Generador Reportes.', 400);
    let destino: URL;
    try { destino = new URL(config.url); } catch { throw new AppError('Revisa REPORTES_BI_URL en el backend.', 503); }
    if (!['http:', 'https:'].includes(destino.protocol) || destino.username || destino.password || destino.search || destino.hash || destino.pathname !== '/') throw new AppError('Revisa REPORTES_BI_URL en el backend.', 503);
    const controller = new AbortController(), cancelar = () => controller.abort();
    signal?.throwIfAborted(); signal?.addEventListener('abort', cancelar, { once: true });
    const timeout = setTimeout(cancelar, 10000);
    try {
      const r = await pedir(`${destino.origin}/api/report/${consulta ? 'execute' : 'dataset/' + datasetId}`, {
        method: consulta ? 'POST' : 'GET', signal: controller.signal, redirect: 'error',
        headers: { Accept: 'application/json', ...(consulta ? { 'Content-Type': 'application/json' } : {}), ...(config.token ? { Authorization: 'Bearer ' + config.token } : {}) },
        ...(consulta ? { body: JSON.stringify(consulta) } : {}),
      });
      if (!r.ok) { await r.body?.cancel(); throw new AppError(`Motor BI respondió HTTP ${r.status}. Revisa su disponibilidad y acceso.`, 502); }
      if (!r.headers.get('content-type')?.includes('application/json')) { await r.body?.cancel(); throw new AppError('Motor BI no devolvió JSON.', 502); }
      const reader = r.body?.getReader();
      if (!reader) throw new AppError('Motor BI devolvió una respuesta vacía.', 502);
      const partes: Uint8Array[] = []; let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > 8 * 1024 * 1024) { await reader.cancel(); throw new AppError('La página del Motor BI excede el límite. Reduce el tamaño de página.', 502); }
        partes.push(value);
      }
      return JSON.parse(Buffer.concat(partes).toString('utf8')) as JsonBi;
    } catch (e) {
      if (signal?.aborted) { signal.throwIfAborted(); }
      if (e instanceof AppError) throw e;
      throw new AppError('No se pudo consultar el Motor BI. Verifica la red institucional y su configuración.', 502);
    } finally { clearTimeout(timeout); signal?.removeEventListener('abort', cancelar); }
  }
  return { esquema: (id, signal) => solicitar(id, undefined, signal), ejecutar: (consulta, signal) => solicitar(consulta.datasetId, consulta, signal) };
}
