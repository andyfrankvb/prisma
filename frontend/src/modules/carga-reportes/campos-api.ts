import type { CapturaReporte, FormularioCaptura } from './types';
export interface CambioApi { campo: string; valor: string; anterior: string; etiqueta: string; }
/** Traduce únicamente campos identificados por el servidor; no calcula indicadores. */
export function clasificarCamposApi(captura: CapturaReporte, formulario: FormularioCaptura, valores: { campo: string; valor: string }[]) {
  const vacios: CambioApi[] = [], conflictos: CambioApi[] = [];
  const vistos = new Set<string>();
  for (const v of valores) {
    const f = formulario.campos.find(c => c.clave === v.campo);
    if (!f || f.tipo === 'tabla' || f.tipo === 'lista' || typeof v.valor !== 'string' || !v.valor.trim() || vistos.has(v.campo)) continue;
    vistos.add(v.campo);
    const anterior = typeof captura[v.campo] === 'string' ? captura[v.campo] as string : '';
    if (anterior === v.valor) continue;
    const cambio = { campo: v.campo, valor: v.valor, anterior, etiqueta: f.etiqueta };
    if (!anterior.trim()) vacios.push(cambio); else conflictos.push(cambio);
  }
  return { vacios, conflictos };
}
