import { AppError } from '../../utils/AppError';
import { ordenAntecedentesSql } from './acervo.search.orden';
import type { AcervoOrden, AntecedenteFiltros } from './acervo.search.types';
import type { FuentesAcervo } from './acervo.stage';

const campos = {
  seccion: 'seccion', tomo: 'tomo', volumen: 'volumen',
  inscripcion: 'inscripcion', foja: 'foja_inicial',
} as const;
type Campo = keyof typeof campos;

function texto(valor: string): string {
  return valor.trim().toUpperCase().normalize('NFC')
    .normalize('NFD').replace(/([AEIOU])[\u0300-\u0308]/g, '$1').normalize('NFC');
}
function textoSql(columna: string): string {
  return `translate(upper(btrim(${columna}::text)), 'ÁÀÂÄÉÈÊËÍÌÎÏÓÒÔÖÚÙÛÜ', 'AAAAEEEEIIIIOOOOUUUU')`;
}

export function consultaAntecedentes(f: AntecedenteFiltros, fuentes: FuentesAcervo) {
  const orden: AcervoOrden = { campo: f.orden_por ?? 'folio', direccion: f.orden_direccion ?? 'asc' };
  const ordenar = ordenAntecedentesSql('e', orden);
  const aproximada = f.tipo_busqueda === 'aproximada';
  const params: Array<string | number> = [f.delegacion_id];
  const declaraciones = ['?::integer AS delegacion'];
  const agregar = (nombre: string, valor: string | number, tipo: 'text' | 'integer' | 'bigint') => {
    params.push(valor);
    declaraciones.push(`?::${tipo} AS ${nombre}`);
    return 'p.' + nombre;
  };
  const criterios = (Object.keys(campos) as Campo[]).flatMap(campo => {
    const entrada = f[campo];
    if (entrada === undefined) return [];
    const valor = texto(String(entrada));
    if (!valor) return [];
    const ref = 'a.' + campos[campo];
    const numerico = /^\d+$/.test(valor);
    const canon = numerico && (campo === 'seccion' || campo === 'foja' || campo === 'inscripcion');
    const dato = agregar(campo, canon ? valor.replace(/^0+(?=\d)/, '') : valor, 'text');
    const normal = textoSql(ref);
    // Sección y fojas provienen de la proyección numérica. Los números de
    // inscripción conservan los ceros en pantalla, pero no al compararse.
    const exacto = canon
      ? campo === 'inscripcion'
        ? `(${normal} ~ '^[0-9]+$' AND coalesce(nullif(ltrim(${normal}, '0'), ''), '0') = ${dato})`
        : `${ref}::text = ${dato}`
      : `${normal} = ${dato}`;
    const contiene = campo === 'seccion' || campo === 'foja' ? exacto
      : `(${exacto} OR strpos(${normal}, ${dato}) > 0)`;
    return [{ campo, exacto, contiene, ref, dato }];
  });
  if (!criterios.length) throw new AppError('Ingresa al menos un dato del antecedente.', 400);
  const todos = criterios.map(c => c.exacto).join(' AND ');
  const criterio = criterios.map(c => aproximada ? c.contiene : c.exacto).join(' AND ');
  const limite = agregar('limite', f.tamano_pagina, 'integer');
  const salto = agregar('salto', (f.pagina - 1) * f.tamano_pagina, 'bigint');
  const buscarFreParaOrden = orden.campo === 'fre' && !!fuentes.rpp;
  const identidad = fuentes.identidadBusqueda ??
    `SELECT f.id, f.folio FROM ${fuentes.folios} f CROSS JOIN parametros p WHERE f.delegacion_id=p.delegacion`;
  const idFila = fuentes.identidadBusqueda ? 'a.numero_folio' : 'a.folio_id';
  const idInmueble = fuentes.identidadBusqueda ? 'i.numero_folio' : 'i.id';
  const proyectaNumero = fuentes.identidadBusqueda ? 'i.numero_folio' : 'NULL::numeric';
  const valores = criterios.map(c => `('${campos[c.campo]}', ${c.dato}, ${c.ref}::text, coalesce(${c.exacto},false))`);
  const motivos = `(SELECT jsonb_agg(jsonb_build_object('campo', 'antecedentes.' || m.campo, 'criterio', m.criterio,
    'fragmento', left(m.fragmento,160), 'completa', m.completa)) FROM (VALUES ${valores.join(',')})
    m(campo, criterio, fragmento, completa))`;
  // Una fila del libro debe cumplir todos los criterios. Deduplica el folio,
  // conservando el registro que sí coincidió y no un antecedente ajeno.
  const sql = `WITH ${fuentes.prefijoAntecedentes ?? fuentes.prefijoBusqueda ?? fuentes.prefijo}parametros AS (SELECT ${declaraciones.join(', ')}),
  filtrados AS MATERIALIZED (
    SELECT a.id, ${idFila} AS enlace_folio, a.seccion, a.tomo, a.volumen, a.inscripcion,
      a.inscripcion_final, a.foja_inicial, a.foja_final, a.acto, ${aproximada ? `CASE WHEN ${todos} THEN 0 ELSE 2 END` : '0'} AS prioridad
    FROM ${fuentes.antecedentes} a CROSS JOIN parametros p WHERE ${criterio}
  ), identidad AS NOT MATERIALIZED (${identidad}),
  folios_encontrados AS MATERIALIZED (
    SELECT DISTINCT ON (i.id) i.id::text AS folio_id, i.folio, ${proyectaNumero} AS numero_fuente,
      a.id::text AS antecedente_id, a.seccion, a.tomo, a.volumen, a.inscripcion AS registro,
      a.inscripcion_final AS registro_final, a.foja_inicial, a.foja_final, a.acto, a.prioridad
    FROM filtrados a JOIN identidad i ON a.enlace_folio=${idInmueble}
    ORDER BY i.id,a.prioridad,a.id
  ), ${buscarFreParaOrden ? `fre AS MATERIALIZED (
    ${fuentes.rpp!.resumenSql('q.nu_folio IN (SELECT numero_fuente FROM folios_encontrados)')}
  ), ` : ''}ordenables AS NOT MATERIALIZED (
    SELECT f.*, ${buscarFreParaOrden
      ? `(rf.folios_rpp->>0)::numeric AS fre_orden, coalesce(rf.folios_rpp, '[]'::jsonb) AS folios_rpp,
         coalesce(rf.rpp_estado,'sin_coincidencia') AS rpp_estado`
      : `NULL::numeric AS fre_orden, '[]'::jsonb AS folios_rpp,
         '${fuentes.rpp ? 'pendiente' : 'no_disponible'}'::text AS rpp_estado`}
    FROM folios_encontrados f
    ${buscarFreParaOrden ? 'LEFT JOIN fre rf ON rf.numero_folio=f.numero_fuente' : ''}
  ), visibles AS MATERIALIZED (
    SELECT v.* FROM (VALUES ${aproximada ? '(0),(2)' : '(0)'}) grupo(prioridad) CROSS JOIN LATERAL (
      SELECT e.* FROM ordenables e WHERE e.prioridad=grupo.prioridad
      ORDER BY ${ordenar}
      LIMIT (SELECT ${limite} FROM parametros p) OFFSET (SELECT ${salto} FROM parametros p)
    ) v
  ), filas AS (
    SELECT e.*, to_jsonb(e)-ARRAY['fre_orden','numero_fuente']
      || jsonb_build_object('coincidencias',${motivos}) AS dato
    FROM visibles e CROSS JOIN parametros p
    CROSS JOIN LATERAL (SELECT e.seccion,e.tomo,e.volumen,e.registro AS inscripcion,e.foja_inicial) a
  ) SELECT
    (SELECT to_jsonb(d) FROM (SELECT id,nombre,oficina FROM ${fuentes.delegaciones} d WHERE d.id=p.delegacion) d) AS delegacion,
    (SELECT count(*)::integer FROM folios_encontrados WHERE prioridad=0) AS total_resultados,
    ${aproximada ? '(SELECT count(*)::integer FROM folios_encontrados WHERE prioridad=2)' : '0'} AS total_aproximados,
    (SELECT coalesce(jsonb_agg(dato ORDER BY ${ordenar}),'[]'::jsonb) FROM filas e WHERE prioridad=0) AS resultados,
    (SELECT coalesce(jsonb_agg(dato ORDER BY ${ordenar}),'[]'::jsonb) FROM filas e WHERE prioridad=2) AS sugeridos,
    (SELECT coalesce(jsonb_agg(DISTINCT numero_fuente::text) FILTER (WHERE numero_fuente IS NOT NULL),'[]'::jsonb)
      FROM visibles) AS numeros
  FROM parametros p`;
  return { sql, bindings: params, orden, enriquecer: !!fuentes.rpp && !buscarFreParaOrden };
}
