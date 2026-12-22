/**
 * Oficina a la que pertenece un tomo.
 * File: src/modules/visor_documentos/services/oficina-tomo.ts
 *
 * Manda el código de oficina del nombre del archivo (`X-01-04-01_02-0016` →
 * 04 = Cozumel), que la carga guardó en `visor_tomos.oficina_codigo`. La
 * columna `delegacion_id` viene de la carpeta de SID, donde hay archivos de una
 * oficina guardados en la de otra: el tomo X de Cozumel salía en Playa del
 * Carmen y no aparecía en Cozumel.
 *
 * Sin código, o con uno que no es de oficina (los libros por página, `00`,
 * `02_02`), se conserva `delegacion_id`. Los datos cargados no se modifican.
 */
import type { Knex } from 'knex';

/** Código de oficina en el nombre del archivo → `visor_delegaciones.id`. */
const DELEGACION_POR_CODIGO: Readonly<Record<string, number>> = {
  '01': 4, // Othón P. Blanco
  '02': 3, // Benito Juárez
  '03': 5, // Playa del Carmen
  '04': 2, // Cozumel
};

type AliasTomo = 't' | 'tm';

/** Expresión SQL con la oficina del tomo; `alias` es el de `visor_tomos` en la consulta. */
export function sqlDelegacionDeTomo(alias: AliasTomo): string {
  const casos = Object.entries(DELEGACION_POR_CODIGO)
    .map(([codigo, delegacionId]) => `WHEN '${codigo}' THEN ${delegacionId}`)
    .join(' ');
  return `(CASE ${alias}.oficina_codigo ${casos} ELSE ${alias}.delegacion_id END)`;
}

/** Deja solo los tomos de esas oficinas. Una lista vacía no deja ninguno. */
export function filtrarDelegaciones<T extends Knex.QueryBuilder>(
  query: T, alias: AliasTomo, delegaciones: readonly number[],
): T {
  return query.andWhereRaw(`${sqlDelegacionDeTomo(alias)} = ANY(?::int[])`, [[...delegaciones]]) as T;
}
