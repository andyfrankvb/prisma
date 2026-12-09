/**
 * Filtro por número de tomo, compartido por "Libros" e "Inscripciones".
 * File: src/modules/visor_documentos/services/filtro-tomo.ts
 *
 * Coincidencia exacta del numeral, sin distinguir mayúsculas/minúsculas:
 *   "CXLVI"  → CXLVI (no CXLVII, CXLVIII ni CCXLVI)
 *   "xxvb"   → XXVb / XXVB
 * Antes era LIKE '%x%', que traía cualquier tomo que contuviera el texto.
 * Se ignoran espacios y guiones sueltos en los extremos, porque hay tomos
 * capturados como "I -" o "II -".
 */
import type { Knex } from 'knex';

const SQL_TOMO_EXACTO = "upper(btrim(t.numero_romano, ' -')) = upper(btrim(?, ' -'))";

/** Aplica el filtro de tomo exacto a una consulta que tenga `visor_tomos` con alias `t`. */
export function filtrarTomoExacto<T extends Knex.QueryBuilder>(query: T, tomo: string | undefined): T {
  const valor = tomo?.trim();
  if (!valor) return query;
  return query.andWhereRaw(SQL_TOMO_EXACTO, [valor]) as T;
}
