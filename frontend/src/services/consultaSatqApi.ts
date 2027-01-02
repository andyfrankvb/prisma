/**
 * API client: Consulta SATQ
 * File: frontend/src/services/consultaSatqApi.ts
 *
 * Contratos del backend en src/modules/consulta_satq/consulta-satq.types.ts.
 */

export type EstatusLinea = 'LIBRE' | 'PARCIAL' | 'BLOQUEADA' | 'QUEMADA';

export interface ConceptoLinea {
  id:              number;
  concepto:        string;
  fecha_pago:      string | null;
  precio_unitario: number;
  importe:         number;
  pagados:         number;
  disponibles:     number;
  bloqueados:      number;
  usados:          number;
  estatus:         EstatusLinea;
}

export interface LineaPago {
  referencia:   string;
  /** false no prueba que falte el pago: SATQ no devuelve algunas ya cobradas */
  encontrada:   boolean;
  estatus:      EstatusLinea | null;
  nombre:       string | null;
  rfc:          string | null;
  fecha_pago:   string | null;
  no_operacion: string | null;
  total:        number;
  conceptos:    ConceptoLinea[];
}

export interface MovimientoLinea {
  id:            number;
  fecha:         string;
  movimiento:    string;
  cantidad:      number;
  realizado_por: string | null;
  tramite:       string | null;
  folio:         string | null;
  cuenta:        string | null;
}

const BASE = (import.meta.env.VITE_API_URL ?? '/api/v1') + '/consulta-satq';

async function consultar<T>(ruta: string, datos: { referencia: string } | { concepto_id: number }): Promise<T> {
  const token = localStorage.getItem('token');
  const res = await fetch(`${BASE}${ruta}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(datos),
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
  return (await res.json() as { data: T }).data;
}

export const consultarLinea = (referencia: string): Promise<LineaPago> => consultar('/linea', { referencia });

export const consultarMovimientos = (conceptoId: number): Promise<MovimientoLinea[]> =>
  consultar('/movimientos', { concepto_id: conceptoId });
