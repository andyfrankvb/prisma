import { Knex } from 'knex';
import { AppError } from '../../utils/AppError';
import { AcervoFoliosRpp, COLUMNAS_LISTA_RPP } from './acervo.rpp';
import type { AcervoOrigen } from './acervo.origin';
import type { AcervoDelegacion } from './acervo.search.types';

export interface FuentesAcervo {
  coberturaRestringida?: boolean;
  documentosFiltrados?: (campos: Set<string> | undefined, numeros: boolean, frases?: boolean) =>
    { sql: string; cruce: string; rpp: boolean };
  prefijo: string;
  prefijoBusqueda?: string;
  prefijoAntecedentes?: string;
  folios: string;
  identidadBusqueda?: string;
  titulares: string;
  antecedentes: string;
  actos: string;
  delegaciones: string;
  vinculos: string;
  rpp?: AcervoFoliosRpp;
  titularesBusqueda?: string;
  nombresBusqueda?: string;
  titularesDeFolios?: (folios: string) => string;
}
interface PerfilStage extends AcervoDelegacion { esquema: string; columnas: ColumnasRow[]; coberturaRestringida: boolean; estatusTitular: boolean; motivo?: string; rpp_disponible: boolean; }
interface ColumnasRow { table_schema: string; table_name: string; column_name: string; data_type: string; }
interface SqlResult<T> { rows: T[]; }
const DELEGACIONES = [
  // `catalogo`: cómo aparece la oficina en el catálogo `oficinas` del origen
  // (por ciudad), para confirmar que el esquema es el de esa delegación.
  { id: 1, nombre: 'Othón P. Blanco', oficina: 1, catalogo: 'CHETUMAL' }, { id: 2, nombre: 'Benito Juárez', oficina: 2, catalogo: 'CANCUN' },
  { id: 3, nombre: 'Playa del Carmen', oficina: 3, catalogo: 'PLAYA' }, { id: 4, nombre: 'Cozumel', oficina: 4, catalogo: 'COZUMEL' },
];
const NECESARIAS: Record<string, string[]> = {
  oficinas: ['id_oficina', 'nom_oficina'],
  inmobiliario: ['nu_folio', 'nu_ofic', 'expcat', 'superficie_total', 'unidad_medida', 'calle', 'colonia', 'lote',
    'manzana', 'medcol', 'localidad', 'num_ext', 'num_int', 'supermanzana', 'fraccionamiento', 'condominio', 'predio_conocido'],
  propietarios: ['id_prop', 'nom_tit', 'patern', 'matern'],
  prop_inmob: ['nu_folio', 'nu_ofic', 'id_prop', 'nu_secuen'],
  mesa_control: ['id_mc', 'folio', 'id_ofi', 'seccion', 'tomo', 'volumen', 'doc_inicial', 'doc_final',
    'foja_inicial', 'foja_final', 'acto', 'consecutivo', 'fecha_insc'],
  mov_inmob: ['nu_folio', 'nu_ofic', 'nu_consec', 'nu_prelac', 'fe_prelac', 'hr_prelac', 'fe_regist',
    'acto', 'status', 'status_mov', 'id_mov'],
  tipo_acto: ['id_acto', 'desc_acto'], unidades_medida: ['id_unidad', 'desc_unidad'],
};
export function identificadorStage(valor: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(valor)) throw new Error('El nombre del esquema de Acervo no es válido.');
  return '"' + valor + '"';
}
export function numeroStage(expresion: string): string {
  return `CASE WHEN btrim(${expresion}::text) ~ '^[0-9]+([.,][0-9]+){0,1}$'
    THEN replace(btrim(${expresion}::text), ',', '.')::numeric END`;
}
/** Solo lee catálogos y tablas; no instala funciones, vistas ni extensiones. */
export class AcervoStage {
  private perfiles?: Promise<PerfilStage[]>;
  constructor(private readonly connection: Knex, private readonly origen: AcervoOrigen) {}

  private async comprobar(): Promise<PerfilStage[]> {
    const esquemas = DELEGACIONES.map(d => this.origen.esquemas?.[d.id] ?? '');
    esquemas.forEach(identificadorStage);
    const tablas = [...Object.keys(NECESARIAS), 'lista_tomos_gisnet', 'lista_tomos_rpp'];
    const columnas = await this.connection.raw<SqlResult<ColumnasRow>>(`SELECT table_schema, table_name, column_name, data_type
      FROM information_schema.columns WHERE table_schema IN (${esquemas.map(() => '?').join(',')})
      AND table_name IN (${tablas.map(() => '?').join(',')})
      AND has_column_privilege(quote_ident(table_schema)||'.'||quote_ident(table_name),column_name,'SELECT')`,
      [...esquemas, ...tablas]);
    const restringidas = await this.connection.raw<SqlResult<{ esquema: string }>>(`SELECT DISTINCT n.nspname AS esquema
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid
      WHERE n.nspname IN (${esquemas.map(()=>'?').join(',')})
      AND c.relname IN (${tablas.map(()=>'?').join(',')}) AND a.attnum>0 AND NOT a.attisdropped
      AND NOT has_column_privilege(c.oid,a.attnum,'SELECT')`, [...esquemas,...tablas]);
    const perfiles: PerfilStage[] = [];
    for (const d of DELEGACIONES) {
      const esquema = this.origen.esquemas![d.id];
      const campos = new Set(columnas.rows.filter(c => c.table_schema === esquema).map(c => c.table_name + '.' + c.column_name));
      const faltan = Object.entries(NECESARIAS).flatMap(([t, cols]) => cols.filter(c => !campos.has(t + '.' + c)).map(c => t + '.' + c));
      let motivo = faltan.length ? 'Faltan columnas: ' + faltan.join(', ') : undefined;
      if (!motivo) {
        const oficina = await this.connection.raw<SqlResult<{ nombre: string }>>(
          `SELECT nom_oficina::text AS nombre FROM ${identificadorStage(esquema)}.oficinas WHERE id_oficina = ?`, [d.oficina]);
        const nombre = oficina.rows[0]?.nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase() ?? '';
        if (oficina.rows.length !== 1 || !nombre.includes(d.catalogo)) motivo = 'El catálogo oficinas no confirma la delegación ' + d.oficina + '.';
      }
      const tipos = new Map(columnas.rows.filter(c => c.table_schema === esquema).map(c => [c.table_name + '.' + c.column_name, c.data_type]));
      const numericos = new Set(['numeric', 'smallint', 'integer', 'bigint']);
      const columnasNumericas = ['nu_folio', 'nu_ofic', 'nu_consec', 'nu_prelac', 'foja_inicial', 'foja_final'];
      const rpp_disponible = ['lista_tomos_gisnet', 'lista_tomos_rpp'].every(t =>
        COLUMNAS_LISTA_RPP.every(c => campos.has(t + '.' + c))
        && columnasNumericas.every(c => numericos.has(tipos.get(t + '.' + c) ?? '')))
        && ['date', 'timestamp without time zone', 'timestamp with time zone'].includes(tipos.get('lista_tomos_gisnet.fe_prelac') ?? '')
        && tipos.get('lista_tomos_gisnet.fe_prelac') === tipos.get('lista_tomos_rpp.fe_prelac');
  perfiles.push({
        id: d.id,
        nombre: d.nombre,
        oficina: d.oficina,
        esquema,
        columnas: columnas.rows.filter(c => c.table_schema === esquema),
        coberturaRestringida: restringidas.rows.some(r => r.esquema === esquema),
        estatusTitular: campos.has('prop_inmob.status'),
        rpp_disponible,
        disponible: !motivo,
        ...(motivo ? { motivo } : {}),
      });
    }
    return perfiles;
  }
  async catalogo(): Promise<PerfilStage[]> {
    if (!this.perfiles) this.perfiles = this.comprobar().catch(error => { this.perfiles = undefined; throw error; });
    return this.perfiles;
  }
  async fuentes(delegacionId: number, folioId?: string): Promise<FuentesAcervo> {
    const perfil = (await this.catalogo()).find(d => d.id === delegacionId);
    if (!perfil) throw new AppError('La delegación de Acervo no es válida.', 400);
    if (!perfil.disponible) throw new AppError(perfil.nombre + ': ' + perfil.motivo, 503);
    const s = identificadorStage(perfil.esquema), oficina = perfil.oficina;
    const enlaces = perfil.rpp_disponible ? new AcervoFoliosRpp(this.connection, perfil.esquema, oficina) : undefined;
    const fuentesDocumentales: [string, string, string, string?][] = [
      ['inmobiliario', 'x.nu_folio', `x.nu_ofic=${oficina}`],
      ['prop_inmob', 'x.nu_folio', `x.nu_ofic=${oficina}`],
      ['propietarios', 'r.nu_folio', `r.nu_ofic=${oficina}`, `JOIN ${s}.prop_inmob r ON r.id_prop=x.id_prop`],
      ['mesa_control', 'x.folio', `x.id_ofi=${oficina}`],
      ['mov_inmob', 'x.nu_folio', `x.nu_ofic=${oficina}`],
      ['tipo_acto', 'r.nu_folio', `r.nu_ofic=${oficina}`, `JOIN ${s}.mov_inmob r ON r.acto=x.id_acto`],
      ['unidades_medida', 'r.nu_folio', `r.nu_ofic=${oficina}`, `JOIN ${s}.inmobiliario r ON r.unidad_medida=x.id_unidad`],
      ['oficinas', 'r.nu_folio', `r.nu_ofic=${oficina}`, `JOIN ${s}.inmobiliario r ON r.nu_ofic=x.id_oficina`],
      ['lista_tomos_gisnet', 'x.nu_folio', `x.nu_ofic=${oficina}`],
    ];
    const documentosFiltrados = (campos: Set<string> | undefined, numeros: boolean, frases = false) => {
      const columnas = (tabla: string) => perfil.columnas.filter(c => c.table_name === tabla &&
        (!campos || campos.has(c.column_name)));
      // Una frase de al menos dos palabras alfabéticas no cabe en un valor
      // numérico o booleano. No descarta texto, JSON, arreglos ni otros tipos.
      const buscables = (tabla: string) => columnas(tabla).filter(c => !frases ||
        !/^(smallint|integer|bigint|numeric|real|double precision|boolean)$/.test(c.data_type));
      const ref = (alias: string, columna: string) => alias + '."' + columna.replace(/"/g, '""') + '"';
      const registro = (tabla: string) => `to_jsonb((SELECT d FROM (SELECT ${columnas(tabla)
        .map(c => ref('x', c.column_name)).join(', ')}) d))`;
      const contiene = (tabla: string, alias: string) => {
        const valores = buscables(tabla).map(c => {
          const valor = ref(alias, c.column_name);
          return /^(text|character|character varying|integer|smallint|bigint|numeric)$/.test(c.data_type)
            ? valor + '::text' : 'to_jsonb(' + valor + ')::text';
        });
        const texto = valores.length === 1 ? valores[0] : "concat_ws(chr(31)," + valores.join(',') + ")";
        const coincide = numeros ? 'strpos(' + texto + ',c.criterio)>0' : texto + ' ~* c.patron';
        return 'EXISTS (SELECT 1 FROM criterios c WHERE ' + coincide + ')';
      };
      let cruce = '';
      const fuentes = fuentesDocumentales.filter(([tabla]) => buscables(tabla).length)
        .map(([tabla, numero, where, union]) => {
          let desde = `${s}.${tabla}`, condicion = contiene(tabla, 'x');
          if (union) {
            // Evalúa texto en el catálogo, no una vez por cada inmueble o acto que lo referencia.
            const clave = { propietarios: 'id_prop', tipo_acto: 'id_acto',
              unidades_medida: 'id_unidad', oficinas: 'id_oficina' }[tabla]!;
            desde = 'documentos_' + tabla;
            const proyeccion = [...new Set([...columnas(tabla).map(c => c.column_name), clave])];
            cruce += `${desde} AS MATERIALIZED (SELECT ${proyeccion.map(c => ref('x',c)).join(', ')}
              FROM ${s}.${tabla} x WHERE ${condicion}), `;
            condicion = 'TRUE';
          }
          return `SELECT (${numero}*100+${oficina})::bigint AS folio_id, '${tabla}'::text AS origen,
            ${registro(tabla)} AS datos FROM ${desde} x ${union ?? ''} WHERE ${where} AND ${condicion}`;
        });
      const rpp = Boolean(enlaces && buscables('lista_tomos_rpp').length);
      if (rpp && enlaces) {
        cruce += enlaces.ctes('rpp', contiene('lista_tomos_rpp', 'q'));
        fuentes.push(`SELECT (v.folio_gisnet*100+${oficina})::bigint, 'lista_tomos_rpp', ${registro('lista_tomos_rpp')}
          FROM ${s}.lista_tomos_rpp x JOIN rpp_confirmados v ON v.folio_rpp=x.nu_folio
          WHERE x.nu_ofic=${oficina} AND ${contiene('lista_tomos_rpp','x')}`);
      }
      return { cruce, rpp, sql: fuentes.join(' UNION ALL ') || 'SELECT NULL::bigint folio_id,NULL::text origen,NULL::jsonb datos WHERE false' };
    };
    if (folioId !== undefined && !/^-?\d{1,19}$/.test(folioId)) throw new AppError('El folio no es válido.', 400);
    const numeroFolio = folioId === undefined ? '' : ((BigInt(folioId) - BigInt(oficina)) / 100n).toString();
    const filtro = (alias: string, campo = 'nu_folio') => numeroFolio ? `AND ${alias}.${campo} = ${numeroFolio}::numeric` : '';
    const nombre = `btrim(concat_ws(' ', nullif(btrim(p.nom_tit), ''), nullif(btrim(p.patern), ''), nullif(btrim(p.matern), '')))`;
    const vigente = perfil.estatusTitular ? 'CASE WHEN r.status = 1 THEN TRUE WHEN r.status = 0 THEN FALSE ELSE NULL END' : 'NULL::boolean';
    const delegacionesSql = `acervo_delegaciones AS (SELECT ${oficina}::integer AS id, '${perfil.nombre}'::text AS nombre, ${oficina}::integer AS oficina), `;
    const foliosSql = `acervo_folios AS NOT MATERIALIZED (
      SELECT (f.nu_folio * 100 + f.nu_ofic)::bigint AS id, ${oficina}::smallint AS delegacion_id,
        f.nu_folio AS numero_folio, f.nu_folio::bigint::text AS folio, nullif(btrim(f.expcat), '') AS clave_catastral,
        nullif(btrim(f.superficie_total), '') AS superficie_total,
        CASE f.unidad_medida WHEN 1 THEN 'm²' WHEN 2 THEN 'ha' WHEN 3 THEN 'dm²' WHEN 4 THEN 'cm²'
          WHEN 5 THEN 'm' ELSE nullif(btrim(u.desc_unidad), '') END AS unidad_superficie,
        nullif(btrim(f.calle), '') AS calle, nullif(btrim(f.colonia), '') AS colonia,
        nullif(btrim(f.lote), '') AS lote, nullif(btrim(f.manzana), '') AS manzana,
        nullif(btrim(f.medcol), '') AS colindancias, nullif(btrim(f.localidad), '') AS localidad,
        nullif(btrim(f.num_ext), '') AS no_exterior, nullif(btrim(f.num_int), '') AS no_interior,
        nullif(btrim(f.supermanzana), '') AS super_manzana, nullif(btrim(f.fraccionamiento), '') AS fraccionamiento,
        nullif(btrim(f.condominio), '') AS condominio, nullif(btrim(f.predio_conocido), '') AS predio_conocido
      FROM ${s}.inmobiliario f LEFT JOIN ${s}.unidades_medida u ON u.id_unidad = f.unidad_medida
      WHERE f.nu_ofic = ${oficina} ${filtro('f')}
    ), `;
    const titularesSql = `acervo_titulares AS NOT MATERIALIZED (
      SELECT row_number() OVER (PARTITION BY r.nu_folio, r.nu_ofic ORDER BY r.id_prop, r.nu_secuen, ${nombre})::bigint AS id,
        (r.nu_folio * 100 + r.nu_ofic)::bigint AS folio_id, ${nombre} AS nombre, ${vigente} AS vigente
      FROM ${s}.prop_inmob r JOIN ${s}.propietarios p ON p.id_prop = r.id_prop
      WHERE r.nu_ofic = ${oficina} ${filtro('r')}
    ), `;
    const antecedentesSql = `acervo_antecedentes AS ${folioId === undefined ? 'NOT MATERIALIZED' : 'MATERIALIZED'} (
      SELECT m.id_mc::bigint AS id, m.folio AS numero_folio, (m.folio * 100 + m.id_ofi)::bigint AS folio_id,
        CASE WHEN btrim(m.seccion) ~ '^[0-9]{1,2}$' THEN btrim(m.seccion)::integer END AS seccion,
        nullif(btrim(m.tomo), '') AS tomo, nullif(btrim(m.volumen), '') AS volumen,
        nullif(btrim(m.doc_inicial), '') AS inscripcion, nullif(btrim(m.doc_final), '') AS inscripcion_final,
        m.foja_inicial::integer AS foja_inicial, m.foja_final::integer AS foja_final,
        nullif(btrim(m.acto), '') AS acto, m.consecutivo::integer AS consecutivo, m.fecha_insc::date AS fecha_insc
      FROM ${s}.mesa_control m WHERE m.id_ofi = ${oficina} ${filtro('m', 'folio')}
    ), `;
    const prefijoBusqueda = delegacionesSql + foliosSql + titularesSql + antecedentesSql;
    const prefijo = prefijoBusqueda + `acervo_actos AS MATERIALIZED (
      SELECT row_number() OVER (PARTITION BY m.nu_folio, m.nu_ofic
        ORDER BY m.nu_prelac, m.nu_consec, m.fe_prelac, m.hr_prelac, m.fe_regist, m.acto, m.id_mov, m.status, m.status_mov)::bigint AS id,
        (m.nu_folio * 100 + m.nu_ofic)::bigint AS folio_id,
        m.acto, nullif(btrim(t.desc_acto), '') AS descripcion_acto,
        m.fe_prelac::date AS fecha_prelacion, m.fe_regist::date AS fecha_registro,
        m.nu_prelac::text AS numero_prelacion, m.nu_consec::integer AS numero_consecutivo,
        m.status AS estatus, m.status_mov AS estatus_movimiento, m.id_mov::text AS id_movimiento
      FROM ${s}.mov_inmob m LEFT JOIN ${s}.tipo_acto t ON t.id_acto = m.acto
      WHERE m.nu_ofic = ${oficina} ${filtro('m')}
    ), acervo_vinculos AS (
      SELECT acto_id, antecedente_id, folio_id FROM (
        SELECT a.id AS acto_id, n.id AS antecedente_id, n.folio_id,
          count(*) OVER (PARTITION BY n.folio_id, n.id) AS coincidencias
        FROM acervo_actos a JOIN acervo_antecedentes n ON n.folio_id = a.folio_id
          AND upper(btrim(n.acto)) = upper(btrim(a.acto))
        WHERE n.consecutivo = a.numero_consecutivo AND n.fecha_insc = a.fecha_registro
          AND CASE WHEN btrim(n.inscripcion) ~ '^[0-9]+$' THEN n.inscripcion::numeric END = ${numeroStage('a.numero_prelacion')}
      ) candidatos WHERE coincidencias = 1
    ), `;
    const titularesBusqueda = `SELECT (r.nu_folio * 100 + r.nu_ofic)::bigint AS folio_id,
        'titulares'::text AS origen, jsonb_build_object('nombre', p.nombre) AS datos
      FROM nombres_acervo p JOIN ${s}.prop_inmob r ON r.id_prop=p.id_prop
      WHERE r.nu_ofic=${oficina}`;
    const nombresBusqueda = `nombres_acervo AS MATERIALIZED (
      SELECT p.id_prop, ${nombre} AS nombre FROM ${s}.propietarios p
      WHERE EXISTS (SELECT 1 FROM criterios c WHERE ${nombre} ~* c.patron)
    ), `;
    // Obtiene los titulares de los folios mostrados en un conjunto, en lugar de
    // ejecutar una subconsulta independiente por cada fila de la página.
    const titularesDeFolios = (folios: string) => `(SELECT
      (r.nu_folio * 100 + r.nu_ofic)::bigint AS folio_id, ${nombre} AS nombre, ${vigente} AS vigente
      FROM ${s}.prop_inmob r JOIN ${folios} seleccion ON seleccion.numero_folio = r.nu_folio
      JOIN ${s}.propietarios p ON p.id_prop = r.id_prop
      WHERE r.nu_ofic = ${oficina})`;
    return { documentosFiltrados,
      identidadBusqueda: `SELECT (i.nu_folio * 100 + i.nu_ofic)::bigint AS id, i.nu_folio AS numero_folio,
        i.nu_folio::bigint::text AS folio FROM ${s}.inmobiliario i WHERE i.nu_ofic=${oficina}`,
      coberturaRestringida: perfil.coberturaRestringida,
      rpp: enlaces,
      titularesBusqueda, nombresBusqueda, titularesDeFolios, prefijo, prefijoBusqueda, prefijoAntecedentes: delegacionesSql + antecedentesSql, folios: 'acervo_folios', titulares: 'acervo_titulares', antecedentes: 'acervo_antecedentes',
      actos: 'acervo_actos', delegaciones: 'acervo_delegaciones', vinculos: 'acervo_vinculos' };
  }
}
