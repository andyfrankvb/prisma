const BASE = `${import.meta.env.VITE_API_URL ?? '/api/v1'}/subsidios`;
export type TipoSubsidio = 'constancias' | 'cancelaciones';
export const DELEGACIONES = [
  { clave: 'chetumal', nombre: 'Chetumal', color: '#AB0A3D' },
  { clave: 'cancun', nombre: 'Cancún', color: '#B68400' },
  { clave: 'playa_del_carmen', nombre: 'Playa del Carmen', color: '#440412' },
  { clave: 'cozumel', nombre: 'Cozumel', color: '#77736A' },
];
export const ALERTAS: Record<string, string> = { sin_fre: 'Sin F.R.E.', sin_concepto: 'Sin concepto identificado',
  sin_resolucion: 'Sin fecha de resolución', resolucion_anterior: 'Resolución anterior al ingreso',
  dias_no_coinciden: 'Días reportados inconsistentes', longitud_identificador: 'Longitud de identificador por revisar', sin_referencia: 'Sin referencia',
  varias_referencias: 'Varias referencias para el mismo NCI: se cuenta un trámite',
  duplicado_sin_folio: 'Duplicado sin folio absorbido', varios_folios: 'Varios folios en el mismo NCI: revisar' };
export const numero = (n: number) => new Intl.NumberFormat('es-MX').format(n);
export const fecha = (s?: string) => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : 'Sin dato';
export const mesNombre = (s: string) => new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}-01T00:00:00Z`));
export async function solicitud(path: string, options: RequestInit = {}): Promise<any> {
  const response = await fetch(`${BASE}${path}`, { ...options,
    headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}`, ...options.headers } });
  if (response.status === 401) { localStorage.removeItem('token'); localStorage.removeItem('user'); window.location.assign('/login'); }
  if (!response.ok) { const err = await response.json().catch(() => ({})); throw new Error(err.message || `No se pudo completar la solicitud (${response.status}).`); }
  return response.json();
}
export async function descargar(path: string, nombre: string) {
  const response = await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${localStorage.getItem('token') || ''}` } });
  if (!response.ok) { const error = await response.json().catch(() => ({})); throw new Error(error.message || 'No se pudo descargar el archivo.'); }
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a'); a.href = url; a.download = nombre; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function query(filtros: Record<string, string>, extra: Record<string, string> = {}) {
  return new URLSearchParams(Object.entries({ ...filtros, ...extra }).filter(([, v]) => v !== '')).toString();
}
