import type { Knex } from 'knex';
import type { DatosFoliosRpp } from './acervo.search.types';

export const COLUMNAS_LISTA_RPP = ['nu_folio', 'nu_ofic', 'acto', 'nu_consec', 'tomo',
  'seccion', 'volumen', 'nu_prelac', 'foja_inicial', 'foja_final', 'fe_prelac'] as const;
const CLAVES = ['oficina', 'acto', 'consecutivo', 'tomo', 'seccion', 'volumen',
  'prelacion', 'foja_inicial', 'foja_final', 'fecha'] as const;

function esquemaSql(esquema: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(esquema)) throw new Error('El esquema de folios RPP no es válido.');
  return '"' + esquema + '"';
}
function seccion(alias: string): string {
  return `CASE WHEN btrim(${alias}.seccion::text) ~ '^[0-9]{1,2}$'
    THEN btrim(${alias}.seccion::text)::numeric END`;
}
function clave(alias: string): Record<typeof CLAVES[number], string> {
  return { oficina: `${alias}.nu_ofic`, acto: `upper(btrim(${alias}.acto::text))`,
    consecutivo: `${alias}.nu_consec`, tomo: `upper(btrim(${alias}.tomo::text))`, seccion: seccion(alias),
    volumen: `upper(btrim(${alias}.volumen::text))`, prelacion: `${alias}.nu_prelac`,
    foja_inicial: `${alias}.foja_inicial`, foja_final: `${alias}.foja_final`, fecha: `${alias}.fe_prelac` };
}
function claveSql(alias: string): string {
  // Un valor estructurado conserva las 10 partes sin colisiones por separadores.
  // Permite a PostgreSQL estimar y cruzar una sola clave en vez de 10 condiciones correlacionadas.
  const campos = clave(alias);
  return `jsonb_build_array(${CLAVES.map(k => campos[k]).join(', ')})`;
}
function claveCompleta(alias: string, oficina: number): string {
  return `${alias}.nu_ofic = ${oficina} AND ${alias}.nu_folio > 0
    AND ${alias}.nu_folio = trunc(${alias}.nu_folio)
    AND ${alias}.nu_consec > 0 AND ${alias}.nu_prelac > 0 AND ${alias}.fe_prelac IS NOT NULL
    AND ${alias}.foja_inicial >= 0 AND ${alias}.foja_final >= ${alias}.foja_inicial
    AND ${seccion(alias)} > 0
    AND nullif(btrim(${alias}.acto::text), '') IS NOT NULL
    AND nullif(btrim(${alias}.tomo::text), '') IS NOT NULL
    AND nullif(btrim(${alias}.volumen::text), '') IS NOT NULL`;
}

/** Lee las dos fuentes; cada antecedente debe identificar un único folio en cada lado. */
export class AcervoFoliosRpp {
  private readonly gisnet: string;
  private readonly rpp: string;
  constructor(private readonly connection: Knex, esquema: string, private readonly oficina: number) {
    if (!Number.isInteger(oficina) || oficina < 1 || oficina > 4) throw new Error('La oficina de folios RPP no es válida.');
    const schema = esquemaSql(esquema);
    this.gisnet = schema + '.lista_tomos_gisnet';
    this.rpp = schema + '.lista_tomos_rpp';
  }

  ctes(sentido: 'gisnet' | 'rpp', condicionSemilla: string, cruzarParametros = false): string {
    const source = sentido === 'gisnet' ? this.gisnet : this.rpp;
    const counterpart = sentido === 'gisnet' ? this.rpp : this.gisnet;
    const origen = sentido === 'gisnet' ? 'folio_gisnet' : 'folio_rpp';
    const destino = sentido === 'gisnet' ? 'folio_rpp' : 'folio_gisnet';
    // La clave completa incluye estos tres campos. Reducir por ellos es seguro:
    // se conservan todos los posibles duplicados y luego se verifican las diez partes.
    const recorte = (tabla: string) => `SELECT q.nu_folio, q.nu_ofic, q.acto, q.nu_consec, q.tomo,
        q.seccion, q.volumen, q.nu_prelac, q.foja_inicial, q.foja_final, q.fe_prelac
      FROM ${tabla} q
      WHERE q.nu_ofic=${this.oficina} AND (q.nu_prelac,q.nu_consec,q.fe_prelac)
        IN (SELECT nu_prelac,nu_consec,fe_prelac FROM rpp_anclas)`;
    return `rpp_semillas AS MATERIALIZED (
      SELECT DISTINCT q.nu_folio::bigint AS numero, ${claveSql('q')} AS clave, q.nu_prelac,q.nu_consec,q.fe_prelac
      FROM ${source} q ${cruzarParametros ? 'CROSS JOIN parametros p' : ''}
      WHERE ${claveCompleta('q', this.oficina)} AND (${condicionSemilla})
    ), rpp_anclas AS MATERIALIZED (
      SELECT DISTINCT nu_prelac,nu_consec,fe_prelac FROM rpp_semillas
    ), rpp_origen_reducido AS MATERIALIZED (
      ${recorte(source)}
    ), rpp_destino_reducido AS MATERIALIZED (
      ${recorte(counterpart)}
    ), rpp_claves AS MATERIALIZED (
      SELECT DISTINCT clave FROM rpp_semillas
    ), rpp_contraparte AS MATERIALIZED (
      SELECT DISTINCT q.nu_folio::bigint AS numero, k.clave
      FROM rpp_destino_reducido q JOIN rpp_claves k ON ${claveSql('q')} = k.clave
      WHERE ${claveCompleta('q', this.oficina)}
    ), rpp_cantidad_origen AS MATERIALIZED (
      SELECT k.clave, count(DISTINCT q.nu_folio::bigint) AS cantidad
      FROM rpp_origen_reducido q JOIN rpp_claves k ON ${claveSql('q')} = k.clave
      WHERE ${claveCompleta('q', this.oficina)}
      GROUP BY k.clave
    ), rpp_cantidad_destino AS MATERIALIZED (
      SELECT clave, count(*) AS cantidad FROM rpp_contraparte GROUP BY clave
    ), rpp_parejas AS MATERIALIZED (
      SELECT DISTINCT s.numero AS ${origen}, d.numero AS ${destino},
        (co.cantidad = 1 AND cd.cantidad = 1) AS verificada
      FROM rpp_semillas s JOIN rpp_contraparte d USING (clave)
      JOIN rpp_cantidad_origen co USING (clave) JOIN rpp_cantidad_destino cd USING (clave)
    ), rpp_confirmados AS MATERIALIZED (
      SELECT DISTINCT folio_gisnet, folio_rpp FROM rpp_parejas WHERE verificada
    ), `;
  }

  async datos(folioGisnet: string): Promise<DatosFoliosRpp> {
    if (/^-\d{1,19}$/.test(folioGisnet)) return { folios_rpp: [], rpp_estado: 'sin_coincidencia' };
    if (!/^\d{1,19}$/.test(folioGisnet)) throw new Error('El folio GISNET no es válido.');
    const result = await this.connection.raw<{ rows: { folios: string[]; ambiguos: number }[] }>(
      `WITH ${this.ctes('gisnet', 'q.nu_folio = ?::numeric')}resumen AS (
        SELECT DISTINCT folio_rpp FROM rpp_confirmados
      ) SELECT coalesce((SELECT jsonb_agg(folio_rpp::text ORDER BY folio_rpp) FROM resumen), '[]'::jsonb) AS folios,
        (SELECT count(*)::integer FROM rpp_parejas WHERE NOT verificada) AS ambiguos`, [folioGisnet]);
    const row = result.rows[0];
    const folios = row?.folios ?? [];
    return { folios_rpp: folios, rpp_estado: row?.ambiguos
      ? (folios.length ? 'parcial' : 'ambiguo') : (folios.length ? 'vinculado' : 'sin_coincidencia') };
  }

  /** Un solo cruce para todos los folios de la página; no consulta uno por fila. */
  resumenSql(condicionSemilla: string): string {
    return `WITH ${this.ctes('gisnet', condicionSemilla)}pares AS (
      SELECT folio_gisnet, folio_rpp, bool_or(verificada) AS verificada, bool_or(NOT verificada) AS ambigua
      FROM rpp_parejas GROUP BY folio_gisnet, folio_rpp
    ) SELECT folio_gisnet AS numero_folio,
        coalesce(jsonb_agg(folio_rpp::text ORDER BY folio_rpp) FILTER (WHERE verificada), '[]'::jsonb) AS folios_rpp,
        CASE WHEN bool_or(ambigua)
          THEN CASE WHEN bool_or(verificada) THEN 'parcial' ELSE 'ambiguo' END
          ELSE 'vinculado' END AS rpp_estado
      FROM pares GROUP BY folio_gisnet`;
  }
}
