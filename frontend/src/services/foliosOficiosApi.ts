/**
 * API client: Folios de Oficios
 * File: frontend/src/services/foliosOficiosApi.ts
 *
 * Contratos del backend en src/modules/folios_oficios/folios-oficios.types.ts.
 */

export type AlcanceFolios = 'TODOS' | 'GENERALES' | 'PROPIOS' | 'NINGUNO';

export interface FolioOficio {
  folio_id:       number | null;
  num_folio:      number | null;
  folio_generado: string;
  fecha_hora:     string | null;
  destinatario:   string | null;
  dependencia:    string | null;
  generado_por:   string | null;
  area:           string | null;
  delegacion:     string | null;
  origen:         'actual' | 'historico';
}

export interface ContextoFolios {
  nombre_sid:     string | null;
  rol_sid:        string | null;
  oficina_sid:    string | null;
  ejemplo:        string | null;
  motivo_bloqueo: string | null;
  alcance:        AlcanceFolios;
  ve_historico:   boolean;
}

export interface FiltrosFolios {
  busqueda?: string;
  desde?:    string;
  hasta?:    string;
  soloMios?: boolean;
  page:      number;
  limit:     number;
}

const BASE = (import.meta.env.VITE_API_URL ?? '/api/v1') + '/folios-oficios';

async function pedir<T>(ruta: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('token');
  const res = await fetch(`${BASE}${ruta}`, {
    ...init,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  if (!res.ok) {
    const cuerpo = await res.json().catch(() => ({})) as { message?: string };
    if (res.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    throw new Error(cuerpo.message ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const getContextoFolios = (): Promise<{ data: ContextoFolios }> => pedir('/contexto');

export const getDependenciasFolios = (): Promise<{ data: string[] }> => pedir('/dependencias');

export function getFolios(f: FiltrosFolios): Promise<{ data: FolioOficio[]; total: number }> {
  const qs = new URLSearchParams({ page: String(f.page), limit: String(f.limit) });
  if (f.busqueda) qs.set('busqueda', f.busqueda);
  if (f.desde)    qs.set('desde', f.desde);
  if (f.hasta)    qs.set('hasta', f.hasta);
  if (f.soloMios) qs.set('solo_mios', 'true');
  return pedir(`?${qs}`);
}

export const generarFolio = (datos: { destinatario: string; dependencia: string }): Promise<{ message: string; data: FolioOficio }> =>
  pedir('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) });
