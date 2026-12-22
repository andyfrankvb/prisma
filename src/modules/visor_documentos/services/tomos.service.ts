/**
 * Service: Tomos del Visor de Documentos
 * File: src/modules/visor_documentos/services/tomos.service.ts
 *
 * Puerto de las consultas de TomosService (VISAR) a Knex.
 */
import { filtrarTomoExacto } from './filtro-tomo';
import { filtrarDelegaciones } from './oficina-tomo';
import { db }       from '../../../db';
import { AppError } from '../../../utils/AppError';
import type { VisorTomo, VisorFoja, VisorLibroResumen } from '../visor.types';

export async function listarTomos(delegacionId: number, seccionId: number): Promise<VisorTomo[]> {
  return filtrarDelegaciones(db('visor_tomos as t'), 't', [delegacionId])
    .where('t.seccion_id', seccionId)
    .select('t.*')
    .orderBy('t.indice_orden', 'asc');
}

/**
 * Listado tipo "Libros Disponibles" de SID (LibrosService.obtenerLibrosConParametros):
 * un renglón por tomo con sus fojas/inscripciones ya contadas, filtrable por
 * oficina (obligatoria) + sección/tomo (opcionales, tomo por coincidencia exacta sin distinguir mayúsculas).
 */
export async function listarLibros(
  delegacionId: number,
  seccionId?: number,
  tomoQuery?: string,
  /**
   * Claves de campaña a las que acotar la búsqueda. Vacío o sin definir = todas.
   * Acotar NO oculta el desglose: el tomo sigue mostrando de qué campañas tiene
   * documentos, y lo que cambia es qué tomos entran en el resultado.
   */
  campanias?: string[],
): Promise<VisorLibroResumen[]> {
  let query = db('visor_tomos as t')
    .join('visor_secciones as s', 's.id', 't.seccion_id')
    .select(
      't.id',
      's.numero as seccion_numero', 's.nombre as seccion_nombre',
      't.numero_romano', 't.volumen', 't.cajon', 't.id_libro',
      db.raw('(SELECT count(*)::int FROM visor_fojas f WHERE f.tomo_id = t.id) as total_fojas'),
      // Primera y última por ORDEN, no por texto: con min/max de varchar un
      // libro de 798 páginas salía como "1 – 99".
      db.raw('(SELECT f.numero_foja FROM visor_fojas f WHERE f.tomo_id = t.id ORDER BY f.orden_secuencial ASC  LIMIT 1) as foja_inicial'),
      db.raw('(SELECT f.numero_foja FROM visor_fojas f WHERE f.tomo_id = t.id ORDER BY f.orden_secuencial DESC LIMIT 1) as foja_final'),
      db.raw('(SELECT count(*)::int FROM visor_inscripciones i WHERE i.tomo_id = t.id) as total_inscripciones'),
      // Qué digitalizaciones aportaron documentos a este tomo, y cuántos cada
      // una. Va aquí, en el listado, porque es justo lo que el usuario necesita
      // ANTES de abrir: un tomo puede tener documentos de varias campañas y
      // ninguna contiene a la otra.
      // Se listan TODAS las campañas activas, con su conteo, aunque sea cero.
      // Un cero no es lo mismo que una ausencia: dice "de esta campaña no hay
      // nada para este tomo", y junto con `estado` distingue el caso de "esa
      // campaña todavía no se carga".
      // Las páginas se cuentan UNA vez por tomo, agrupadas por campaña: contarlas
      // campaña por campaña repetía el recorrido cinco veces y, con los libros I
      // y II del SID cargados, una delegación entera tardaba 10 segundos.
      db.raw(`(
        SELECT coalesce(json_agg(x ORDER BY x.orden), '[]'::json) FROM (
          SELECT c.clave, c.nombre, c.anio, c.orden, c.estado,
                 coalesce(v.documentos, 0) AS documentos
            FROM visor_campanias c
            LEFT JOIN (
              SELECT i.version, count(*)::int AS documentos
                FROM visor_fojas f
                JOIN visor_imagenes_foja i ON i.foja_id = f.id
               WHERE f.tomo_id = t.id
               GROUP BY i.version
            ) v ON v.version = c.clave
           WHERE c.activo
        ) x
      ) as campanias`),
      // Lo que el proveedor dictaminó sobre el tomo sin entregar páginas
      // ("FÍSICAMENTE NO SE ENCONTRÓ EL TOMO"): sin esto el renglón saldría
      // vacío y nadie sabría por qué.
      db.raw(`(
        SELECT coalesce(json_agg(x ORDER BY x.orden), '[]'::json) FROM (
          SELECT c.clave, c.nombre, c.orden, n.estatus, n.observaciones
            FROM visor_notas_sin_archivo n
            JOIN visor_campanias         c ON c.clave = n.campania
           WHERE n.tomo_id = t.id
        ) x
      ) as notas_sin_archivo`),
    )
    // Solo LIBROS: los tomos con páginas. El esquema heredado del SID guarda
    // cada tomo dos veces —el de inscripciones (`01_02`), donde cada "foja" es
    // una inscripción, y el libro (`1_2`), una foja por página— y aquí solo
    // corresponde el segundo. Se reconoce porque sus fojas no son de ninguna
    // inscripción. Los tomos sin fojas ni inscripciones se conservan: son los
    // que el proveedor dictaminó sin entregar páginas ("NO SE ENCONTRÓ").
    .where(function () {
      this.whereExists(function () {
        this.select(db.raw('1'))
          .from('visor_fojas as fp')
          .whereRaw('fp.tomo_id = t.id')
          .whereNotExists(function () {
            this.select(db.raw('1')).from('visor_inscripciones as ip').whereRaw('ip.foja_id = fp.id');
          });
      }).orWhereNotExists(function () {
        this.select(db.raw('1')).from('visor_inscripciones as it').whereRaw('it.tomo_id = t.id');
      });
    })
    .orderBy(['s.numero', 't.indice_orden', 't.volumen']);

  query = filtrarDelegaciones(query, 't', [delegacionId]);
  if (seccionId) query = query.andWhere('t.seccion_id', seccionId);
  query = filtrarTomoExacto(query, tomoQuery);

  if (campanias?.length) {
    query = query.where(function () {
      this.whereExists(function () {
        this.select(db.raw('1'))
          .from('visor_fojas as ff')
          .join('visor_imagenes_foja as ii', 'ii.foja_id', 'ff.id')
          .whereRaw('ff.tomo_id = t.id')
          .whereIn('ii.version', campanias);
      }).orWhereExists(function () {
        this.select(db.raw('1'))
          .from('visor_notas_sin_archivo as nn')
          .whereRaw('nn.tomo_id = t.id')
          .whereIn('nn.campania', campanias);
      });
    });
  }

  return query;
}

export async function buscarTomo(
  delegacionId: number,
  seccionId: number,
  numeroRomano: string,
): Promise<VisorTomo> {
  const tomo = await filtrarDelegaciones(db('visor_tomos as t'), 't', [delegacionId])
    .where('t.seccion_id', seccionId)
    .andWhereRaw('UPPER(t.numero_romano) = UPPER(?)', [numeroRomano])
    .first('t.*');
  if (!tomo) throw new AppError('Tomo no encontrado', 404);
  return tomo;
}

export async function listarFojasDeTomo(tomoId: number): Promise<VisorFoja[]> {
  const tomo = await db('visor_tomos').where({ id: tomoId }).first();
  if (!tomo) throw new AppError('Tomo no encontrado', 404);
  return db('visor_fojas').where({ tomo_id: tomoId }).orderBy('orden_secuencial', 'asc');
}
