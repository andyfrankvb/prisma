import type { FuentesAcervo } from './acervo.stage';
import type { AcervoOrigen } from './acervo.origin';
import { ordenAntecedentesSql, ordenInmueblesSql } from './acervo.search.orden';
import { AcervoOrden, CAMPOS_INMUEBLE, InmuebleFiltros } from './acervo.search.types';

export const CAMPOS_ANTECEDENTE = ['seccion', 'tomo', 'volumen', 'inscripcion', 'foja'] as const;
export type CriterioRegistral = { campo: string; valor: string };
const vocales: Record<string, string> = { a: '[aáàâä]', e: '[eéèêë]', i: '[iíìîï]', o: '[oóòôö]', u: '[uúùûü]' };
// Alias de presentación y de las fuentes. Se usan para ordenar, sin limitar cobertura.
const camposPrioritarios: Record<string, string[]> = {
  folio: ['folio','nu_folio','folios_rpp'],
  propietario: ['nombre','nom_tit','patern','matern','propietarios'],
  clave_catastral: ['clave_catastral','expcat'], superficie_total: ['superficie_total'],
  calle: ['calle'], colonia: ['colonia'], lote: ['lote'], manzana: ['manzana'],
  colindancias: ['colindancias','medcol'], localidad: ['localidad'],
  no_exterior: ['no_exterior','num_ext'], no_interior: ['no_interior','num_int'],
  super_manzana: ['super_manzana','supermanzana'], fraccionamiento: ['fraccionamiento'],
  condominio: ['condominio'], predio_conocido: ['predio_conocido'],
  seccion: ['seccion'], tomo: ['tomo'], volumen: ['volumen'],
  inscripcion: ['inscripcion','doc_inicial','registro'], foja: ['foja_inicial'],
};
function literal(valor: string): string {
  return Array.from(valor.normalize('NFC').toLowerCase(), c =>
    vocales[c.normalize('NFD')[0]] ?? c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
}
/** Nunca se reduce a un único nombre ni se elimina el apellido si ya sólo quedan dos palabras. */
function sinUltimoApellido(valor: string): string {
  const partes = valor.split(' ');
  if (partes.length < 3 || !partes.every(p => /^[\p{L}'’-]+$/u.test(p))) return '';
  partes.pop();
  while (partes.length && /^(de|del|la|las|los|y)$/i.test(partes[partes.length - 1])) partes.pop();
  return new Set(partes.filter(p => !/^(de|del|la|las|los|y)$/i.test(p)).map(p => p.toLowerCase())).size >= 2
    ? partes.join(' ') : '';
}
export function consultaInmuebles(f: InmuebleFiltros, origen: AcervoOrigen, fuentes: FuentesAcervo,
  proyeccion: string, propietarios: (id: string) => string, criterios?: CriterioRegistral[], ordenarPor?: AcervoOrden['campo'], principales = false) {
  const bindings: (string | number)[] = [];
  const parametros: string[] = [];
  const agregar = (nombre: string, valor: string | number) => {
    bindings.push(valor); parametros.push('?::text AS ' + nombre); return 'p.' + nombre;
  };
  const oficina = agregar('oficina', f.delegacion_id);
  const entradas = criterios ?? CAMPOS_INMUEBLE.flatMap(campo => f[campo] ? [{ campo, valor: f[campo]! }] : []);
  const destinosPrincipales = principales ? new Set(entradas.flatMap(c => camposPrioritarios[c.campo] ?? [])) : undefined;
  const numeros = entradas.every(c => /^\d+$/.test(c.valor));
  const frases = entradas.every(c => /^\p{L}+(?:\s+\p{L}+)+$/u.test(c.valor.trim()));
  const filasCriterios = entradas.map((c, i) => {
    const valor = c.valor.normalize('NFC').trim().replace(/\s+/g, ' ');
    const palabra = literal(valor).replace(/ +/g, '[[:space:]]+');
    const corto = c.campo === 'propietario' && !principales ? sinUltimoApellido(valor) : '';
    const reducido = corto ? literal(corto).replace(/ +/g, '[[:space:]]+') : '';
    const inicio = '(?<![[:alnum:]])', fin = '(?![[:alnum:]])';
    const alternativa = reducido ? inicio + reducido + (f.tipo_busqueda === 'aproximada' ? '' : fin) : '';
    const buscar = alternativa ? '(?:' + palabra + '|' + alternativa + ')' : palabra;
    const v = agregar('criterio' + i, valor), patron = agregar('patron' + i, buscar);
    const original = agregar('original' + i, palabra), parcial = agregar('parcial' + i, corto);
    const exacto = agregar('completo' + i, inicio + palabra + fin);
    const extracto = agregar('fragmento' + i, '(?is).{0,32}(?:' + buscar + ').{0,80}');
    const destinos = agregar('destinos'+i, JSON.stringify(camposPrioritarios[c.campo] ?? []));
    return `SELECT ${i} AS id, ${v} AS criterio, ${original} AS patron_original, ${parcial} AS parcial, ${patron} AS patron, ${exacto} AS completo, ${extracto} AS extracto,
      ARRAY(SELECT jsonb_array_elements_text(${destinos}::jsonb)) AS destinos FROM parametros p`;
  });
  const seleccion = fuentes.documentosFiltrados?.(destinosPrincipales, numeros, frases);
  const indiceFolio = entradas.findIndex(c => c.campo === 'folio');
  const ambiguos = !principales && indiceFolio >= 0 && seleccion?.rpp ? `(SELECT count(*)::int FROM rpp_parejas rp
    JOIN criterios c ON c.id=${indiceFolio} WHERE NOT rp.verificada AND ${f.tipo_busqueda === 'aproximada'
      ? 'strpos(rp.folio_rpp::text,c.criterio)>0' : 'right(rp.folio_rpp::text,length(c.criterio))=c.criterio'})` : '0';
  const documentos = seleccion?.sql ?? [
    [fuentes.folios, 'id', 'inmueble'], [fuentes.titulares, 'folio_id', 'titulares'],
    [fuentes.antecedentes, 'folio_id', 'antecedentes'], [fuentes.actos, 'folio_id', 'actos'],
    ...(origen.modo === 'copia_local' ? [[fuentes.vinculos, 'folio_id', 'vinculos']] : [])
  ].map(([tabla, id, nombre]) => `SELECT r.${id}::bigint AS folio_id, '${nombre}'::text AS origen, to_jsonb(r) AS datos FROM ${tabla} r`).join(' UNION ALL ');
  const buscaNombres = !principales || destinosPrincipales?.has('nombre');
  const documentosSql = `criterios AS MATERIALIZED (${filasCriterios.join(' UNION ALL ')}),
  ${seleccion?.cruce ?? ''}${buscaNombres ? fuentes.nombresBusqueda ?? '' : ''}documentos AS NOT MATERIALIZED (
    ${documentos}
    ${!principales || destinosPrincipales?.has('folio') ? `
    UNION ALL SELECT f.id, 'folio',jsonb_build_object('folio',f.folio) FROM ${fuentes.folios} f
      WHERE EXISTS (SELECT 1 FROM criterios c WHERE f.folio ~* c.patron)` : ''}
    ${buscaNombres ? 'UNION ALL ' + (fuentes.titularesBusqueda ?? `
      SELECT t.folio_id, 'titulares',jsonb_build_object('nombre',t.nombre) FROM ${fuentes.titulares} t
      WHERE EXISTS (SELECT 1 FROM criterios c WHERE t.nombre ~* c.patron)`) : ''}
  ), valores AS NOT MATERIALIZED (
    SELECT d.folio_id,d.origen||'.'||v.key AS campo,v.value AS valor,
      c.*
    FROM documentos d CROSS JOIN LATERAL jsonb_each_text(d.datos) v CROSS JOIN criterios c WHERE v.value IS NOT NULL
  ),
  hallazgos AS MATERIALIZED (
    SELECT v.folio_id,v.id,
      CASE WHEN v.parcial <> '' AND NOT (v.valor ~* v.patron_original) THEN v.parcial ELSE v.criterio END AS criterio,v.campo,
      v.valor AS original,v.extracto,
      split_part(v.campo,'.',2)=ANY(v.destinos) AS campo_prioritario,
      (v.valor ~* v.completo OR
        (split_part(v.campo,'.',2) IN ('seccion','doc_inicial','inscripcion','registro','foja_inicial')
          AND btrim(v.valor) ~ '^[0-9]+$' AND v.criterio ~ '^[0-9]+$'
          AND ltrim(btrim(v.valor),'0')=ltrim(v.criterio,'0')) OR
        (${f.tipo_busqueda === 'aproximada' ? "v.campo IN ('folio.folio','lista_tomos_rpp.nu_folio')" : 'false'}) OR
        (v.campo IN ('folio.folio','lista_tomos_rpp.nu_folio')
        AND right(upper(v.valor),length(v.criterio))=upper(v.criterio))) AS completa
    FROM valores v WHERE v.valor ~* v.patron AND
      (v.parcial='' OR v.campo IN ('titulares.nombre','inmobiliario.medcol','inmueble.colindancias','inmueble.propietarios')
       OR v.valor ~* v.patron_original)
  ), criterios_por_folio AS (
    SELECT folio_id,id,bool_or(completa) AS completa,
      bool_or(completa AND campo_prioritario) AS principal FROM hallazgos GROUP BY folio_id,id
  ), folios_cubiertos AS MATERIALIZED (
    SELECT folio_id, CASE WHEN bool_and(principal) THEN 0 WHEN bool_and(completa) THEN 1 ELSE 2 END AS prioridad
    FROM criterios_por_folio GROUP BY folio_id
    HAVING count(*)=(SELECT count(*) FROM criterios) ${principales ? 'AND bool_and(principal)' : ''}
  ), `;
  const condiciones = [`f.delegacion_id=${oficina}::integer`];
  const joinTitular = 'JOIN folios_cubiertos cubiertos ON cubiertos.folio_id=f.id';
  const orden: AcervoOrden = { campo: ordenarPor ?? f.orden_por ?? 'folio', direccion: f.orden_direccion ?? 'asc' };
  const columna = ['inscripcion', 'inscripcion_final', 'foja_inicial', 'foja_final'].includes(orden.campo);
  const ordenSql = columna ? ordenAntecedentesSql('e', orden)
    : ordenInmueblesSql('e', orden, 'e.nombres_orden');
  const ordenarTitular = orden.campo === 'propietario', ordenarFre = orden.campo === 'fre';
  // El F.R.E. se completa al final. Si ordena por F.R.E. sí se necesita antes de paginar.
  const buscarFre = Boolean(fuentes.rpp && (!principales || ordenarFre));
  const resumenAntecedentes = (base: 'visibles' | 'inmuebles_candidatos') => `resumen_antecedentes AS MATERIALIZED (
    SELECT DISTINCT ON (folio_id) folio_id,id,seccion,tomo,volumen,inscripcion,inscripcion_final,foja_inicial,foja_final,acto
    FROM ${fuentes.antecedentes}
    WHERE ${origen.modo === 'servidor'
      ? 'numero_folio IN (SELECT ' + (base === 'visibles' ? 'numero_fuente' : 'numero_folio') + ' FROM ' + base + ')'
      : 'folio_id IN (SELECT ' + (base === 'visibles' ? 'folio_id::bigint' : 'id') + ' FROM ' + base + ')'}
    ORDER BY folio_id,id
  ), `;
  const resumirRpp = (tabla: string) => fuentes.rpp!.resumenSql(`q.nu_folio IN (SELECT numero_fuente FROM ${tabla})`);
  const titularesSql = (tabla: string) => fuentes.titularesDeFolios
    ? `SELECT t.folio_id, jsonb_agg(DISTINCT t.nombre ORDER BY t.nombre) AS nombres
       FROM ${fuentes.titularesDeFolios(`(SELECT numero_fuente AS numero_folio FROM ${tabla})`)} t
       WHERE t.nombre <> '' GROUP BY t.folio_id`
    : `SELECT e.folio_id::bigint, ${propietarios('e.folio_id::bigint')} AS nombres FROM ${tabla} e`;
  const tamano = agregar('tamano', f.tamano_pagina), offset = agregar('salto', (f.pagina - 1) * f.tamano_pagina);
  const limite = `(SELECT ${tamano}::integer FROM parametros p)`;
  const salto = `(SELECT ${offset}::bigint FROM parametros p)`;
  const sql = `WITH ${fuentes.prefijoBusqueda ?? fuentes.prefijo}parametros AS MATERIALIZED (SELECT ${parametros.join(', ')}),
    ${documentosSql} inmuebles_candidatos AS MATERIALIZED (
      SELECT f.*, cubiertos.prioridad FROM ${fuentes.folios} f CROSS JOIN parametros p ${joinTitular}
      WHERE ${condiciones.join(' AND ')}
    ), ${columna ? resumenAntecedentes('inmuebles_candidatos') : ''}coincidencias AS MATERIALIZED (
      SELECT ${proyeccion}, f.id::text AS antecedente_id,
        ${columna ? 'a.seccion,a.tomo,a.volumen,a.inscripcion AS registro,a.inscripcion_final AS registro_final,a.foja_inicial,a.foja_final,a.acto,' : ''}
        f.prioridad, f.prioridad>0 AS sugerida,
        ${origen.modo === 'servidor' ? 'f.numero_folio' : 'NULL::numeric'} AS numero_fuente
      FROM inmuebles_candidatos f
      ${columna ? 'LEFT JOIN resumen_antecedentes a ON a.folio_id=f.id' : ''}
    ), ${ordenarTitular ? 'titulares_orden AS MATERIALIZED (' + titularesSql('coincidencias') + '), ' : ''}
    ${ordenarFre && fuentes.rpp ? 'fre_ordenados AS MATERIALIZED (' + resumirRpp('coincidencias') + '), ' : ''}
    ordenables AS NOT MATERIALIZED (
      SELECT c.*, ${ordenarTitular ? 't.nombres' : "NULL::jsonb"} AS nombres_orden,
        ${ordenarFre && fuentes.rpp ? "(rf.folios_rpp->>0)::numeric" : 'NULL::numeric'} AS fre_orden
      FROM coincidencias c ${ordenarTitular ? 'LEFT JOIN titulares_orden t ON t.folio_id=c.folio_id::bigint' : ''}
      ${ordenarFre && fuentes.rpp ? 'LEFT JOIN fre_ordenados rf ON rf.numero_folio=c.numero_fuente' : ''}
    ), ${principales ? `pagina_con_testigo AS MATERIALIZED (
      SELECT e.* FROM ordenables e WHERE NOT e.sugerida ORDER BY ${ordenSql}
      LIMIT (${limite}+1) OFFSET ${salto}
    ), visibles AS MATERIALIZED (
      SELECT e.* FROM pagina_con_testigo e ORDER BY ${ordenSql} LIMIT ${limite}
    ), ` : `contadores AS (
      SELECT count(*) FILTER (WHERE NOT sugerida)::int AS principales,
        count(*) FILTER (WHERE sugerida)::int AS sugeridos,
        count(*) FILTER (WHERE prioridad=1)::int AS sugeridos_completos,
        count(*) FILTER (WHERE prioridad=2)::int AS sugeridos_parciales
      FROM coincidencias
    ), visibles AS MATERIALIZED (
      SELECT v.* FROM (VALUES (false),(true)) g(sugerida) CROSS JOIN LATERAL (
        SELECT e.* FROM ordenables e WHERE e.sugerida=g.sugerida
        ORDER BY e.prioridad, ${ordenSql}
        LIMIT ${limite} OFFSET ${salto}
      ) v
    ), `}${!columna ? resumenAntecedentes('visibles') : ''}
    ${!ordenarTitular ? 'titulares_visibles AS MATERIALIZED (' + titularesSql('visibles') + '), ' : ''}
    ${buscarFre && !ordenarFre ? 'fre_visibles AS MATERIALIZED (' + resumirRpp('visibles') + '), ' : ''}
    evidencias_visibles AS (
      SELECT DISTINCT ON (h.folio_id,h.id,h.campo) h.* FROM hallazgos h
      JOIN visibles v ON v.folio_id::bigint=h.folio_id
      ORDER BY h.folio_id,h.id,h.campo,h.completa DESC,h.original
    ), motivos_visibles AS (
      SELECT h.folio_id,jsonb_agg(jsonb_build_object('criterio',h.criterio,'campo',h.campo,
        'fragmento',coalesce(substring(h.original FROM h.extracto),right(h.original,160)),
        'completa',h.completa) ORDER BY h.id,h.campo,h.original) AS motivos
      FROM evidencias_visibles h GROUP BY h.folio_id
    ), filas AS (SELECT f.*, (to_jsonb(f)-ARRAY['sugerida','nombres_orden','fre_orden','numero_fuente'])
      || jsonb_build_object(${!columna ? `'seccion',a.seccion,'tomo',a.tomo,'volumen',a.volumen,
        'registro',a.inscripcion,'registro_final',a.inscripcion_final,'foja_inicial',a.foja_inicial,'foja_final',a.foja_final,'acto',a.acto,` : ''}
        'propietarios',coalesce(${ordenarTitular ? 'f.nombres_orden' : 't.nombres'},'[]'::jsonb),
        'folios_rpp',${buscarFre ? "coalesce(rf.folios_rpp,'[]'::jsonb)" : "'[]'::jsonb"},
        'rpp_estado',${buscarFre ? "coalesce(rf.rpp_estado,'sin_coincidencia')" : fuentes.rpp ? "'pendiente'" : "'no_disponible'"},
        'coincidencias',coalesce(mv.motivos,'[]'::jsonb)) AS dato
      FROM visibles f CROSS JOIN parametros p
      LEFT JOIN motivos_visibles mv ON mv.folio_id=f.folio_id::bigint
      ${!columna ? 'LEFT JOIN resumen_antecedentes a ON a.folio_id=f.folio_id::bigint' : ''}
      ${!ordenarTitular ? 'LEFT JOIN titulares_visibles t ON t.folio_id=f.folio_id::bigint' : ''}
      ${buscarFre ? 'LEFT JOIN ' + (ordenarFre ? 'fre_ordenados' : 'fre_visibles') + ' rf ON rf.numero_folio=f.numero_fuente' : ''}
    ) SELECT (SELECT jsonb_build_object('id',id,'nombre',nombre,'oficina',oficina) FROM ${fuentes.delegaciones} WHERE id=${oficina}::integer) AS delegacion,
      ${principales ? '(SELECT count(*)::int FROM visibles)' : 't.principales'} AS total_resultados,
      ${principales ? '0' : 't.sugeridos'} AS total_aproximados,
      ${principales ? '0' : 't.sugeridos_completos'} AS total_sugeridos_completos,
      ${principales ? '0' : 't.sugeridos_parciales'} AS total_sugeridos_parciales,
      ${principales ? `EXISTS (SELECT 1 FROM pagina_con_testigo OFFSET ${limite}) AS hay_mas_principales,` : ''}
      ${ambiguos} AS rpp_ambiguos,
      (SELECT coalesce(jsonb_agg(dato ORDER BY ${ordenSql}),'[]') FROM filas e WHERE NOT sugerida) AS resultados,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('resultado',dato,'campos_coincidentes',ARRAY(SELECT m->>'campo' FROM jsonb_array_elements(dato->'coincidencias') m),'campos_diferentes',ARRAY[]::text[])
        ORDER BY e.prioridad, ${ordenSql}),'[]') FROM filas e WHERE sugerida) AS aproximados
    FROM parametros p ${principales ? '' : 'CROSS JOIN contadores t'}`;
  return { sql, bindings, orden };
}
