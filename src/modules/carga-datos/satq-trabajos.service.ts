/**
 * Service: carga de reportes SATQ en segundo plano
 * File: src/modules/carga-datos/satq-trabajos.service.ts
 *
 * Por qué existe
 * ─────────────────────────────────────────────────────────────
 * La carga en una sola petición (`postSatqIngresos`) lee el Excel completo en
 * memoria y hace todo antes de responder. Con un reporte de 450 mil filas y la
 * base de producción, eso pasaba de los 60 s de nginx: el navegador recibía
 * 504 mientras la API seguía trabajando, y nadie sabía si se había guardado.
 *
 * Aquí la subida solo registra un trabajo (`carga_datos_trabajos`) y responde
 * de inmediato. El trabajo se procesa en segundo plano:
 *  1. lee el Excel por partes (satq-archivo.ts) y lo vuelca en una tabla
 *     temporal de ESTA transacción — dos cargas ya no se pisan la tabla
 *     compartida `stg_satq_ingresos_carga`;
 *  2. si el archivo repite un No_Operacion + id_Concepto, se queda con la
 *     última aparición (antes el UPSERT fallaba con "ON CONFLICT DO UPDATE
 *     command cannot affect row a second time");
 *  3. compara contra `satq_ingresos` y, si es confirmación, aplica el UPSERT
 *     y la bitácora en la MISMA transacción: o se guarda todo o nada.
 *
 * Una previsualización deja el archivo en el servidor; confirmarla crea otro
 * trabajo que reprocesa ese mismo archivo, sin volver a subirlo.
 *
 * Los trabajos corren de uno en uno (cola en memoria + candado de la base), y
 * si la API se reinicia a la mitad, el trabajo queda marcado como interrumpido.
 */

import { promises as fs } from 'fs';
import os   from 'os';
import path from 'path';
import { Knex } from 'knex';
import { db }     from '../../db';
import { logger } from '../../utils/logger';
import { leerSatqPorPartes } from './satq-archivo';
import {
  FaseTrabajoCarga,
  EstadoTrabajoCarga,
  ResumenCargaSatq,
  TipoTrabajoCarga,
  TrabajoCarga,
} from './carga-datos.types';

/** Carpeta del servidor donde esperan los archivos subidos. */
export const DIR_CARGAS = path.join(os.tmpdir(), 'prisma-cargas');

/** Un archivo previsualizado y nunca confirmado se borra pasado este tiempo. */
const VIGENCIA_ARCHIVO_MS = 24 * 60 * 60 * 1000;

/** Cada cuánto se escribe el avance (filas leídas) en la base. */
const INTERVALO_AVANCE_MS = 1000;

const TIPO_SATQ: TipoTrabajoCarga = 'satq_ingresos';

/** Fila completa de `carga_datos_trabajos` (incluye datos internos). */
interface FilaTrabajo {
  id:                string | number;   // BIGSERIAL: pg lo entrega como texto
  tipo:              TipoTrabajoCarga;
  estado:            EstadoTrabajoCarga;
  fase:              FaseTrabajoCarga | null;
  dry_run:           boolean;
  archivo_nombre:    string | null;
  archivo_ruta:      string | null;
  usuario_id:        number | null;
  origen_trabajo_id: string | number | null;
  filas_leidas:      number;
  resumen:           ResumenCargaSatq | null;
  error:             string | null;
  creado_en:         Date | string;
  actualizado_en:    Date | string;
  terminado_en:      Date | string | null;
}

/** Trabajo con los datos internos que el controlador necesita para autorizar. */
export interface TrabajoCargaInterno extends TrabajoCarga {
  usuario_id:   number | null;
  archivo_ruta: string | null;
}

function fechaIso(v: Date | string | null): string | null {
  if (v === null) return null;
  return v instanceof Date ? v.toISOString() : String(v);
}

function aTrabajo(f: FilaTrabajo): TrabajoCargaInterno {
  return {
    id:                Number(f.id),
    tipo:              f.tipo,
    estado:            f.estado,
    fase:              f.fase,
    dry_run:           f.dry_run,
    archivo_nombre:    f.archivo_nombre,
    origen_trabajo_id: f.origen_trabajo_id === null ? null : Number(f.origen_trabajo_id),
    filas_leidas:      Number(f.filas_leidas),
    resumen:           f.resumen,
    error:             f.error,
    creado_en:         fechaIso(f.creado_en) ?? '',
    actualizado_en:    fechaIso(f.actualizado_en) ?? '',
    terminado_en:      fechaIso(f.terminado_en),
    usuario_id:        f.usuario_id,
    archivo_ruta:      f.archivo_ruta,
  };
}

/** Quita los datos internos antes de mandarlo a la pantalla. */
export function trabajoPublico(t: TrabajoCargaInterno): TrabajoCarga {
  const { usuario_id: _u, archivo_ruta: _r, ...publico } = t;
  return publico;
}

export async function obtenerTrabajo(id: number): Promise<TrabajoCargaInterno | null> {
  const fila = await db<FilaTrabajo>('carga_datos_trabajos').where({ id }).first();
  return fila ? aTrabajo(fila) : null;
}

/** ¿Ya hay una confirmación (en curso o terminada) de esta previsualización? */
export async function confirmacionExistente(origenId: number): Promise<TrabajoCargaInterno | null> {
  const fila = await db<FilaTrabajo>('carga_datos_trabajos')
    .where({ origen_trabajo_id: origenId })
    .whereNot({ estado: 'error' })
    .orderBy('id', 'desc')
    .first();
  return fila ? aTrabajo(fila) : null;
}

// ── Cola ─────────────────────────────────────────────────────────

const cola: number[] = [];
let procesando = false;

function encolar(id: number): void {
  cola.push(id);
  void atenderCola();
}

async function atenderCola(): Promise<void> {
  if (procesando) return;
  procesando = true;
  try {
    for (let id = cola.shift(); id !== undefined; id = cola.shift()) {
      await procesarTrabajoSatq(id);
    }
  } finally {
    procesando = false;
  }
}

/**
 * Registra un trabajo de carga SATQ y lo manda a la cola.
 *
 * @param dryRun true = previsualizar; false = confirmar (guardar).
 * @param origenId para una confirmación, la previsualización de la que sale.
 */
export async function crearTrabajoSatq(params: {
  archivoRuta:   string;
  archivoNombre: string | null;
  usuarioId:     number | null;
  dryRun:        boolean;
  origenId?:     number | null;
}): Promise<TrabajoCargaInterno> {
  const [fila] = await db<FilaTrabajo>('carga_datos_trabajos')
    .insert({
      tipo:              TIPO_SATQ,
      estado:            'en_cola',
      dry_run:           params.dryRun,
      archivo_nombre:    params.archivoNombre,
      archivo_ruta:      params.archivoRuta,
      usuario_id:        params.usuarioId,
      origen_trabajo_id: params.origenId ?? null,
    })
    .returning('*');

  const trabajo = aTrabajo(fila);
  encolar(trabajo.id);
  return trabajo;
}

// ── Procesamiento ────────────────────────────────────────────────

async function actualizar(id: number, cambios: Partial<Omit<FilaTrabajo, 'id'>>): Promise<void> {
  await db('carga_datos_trabajos').where({ id }).update({ ...cambios, actualizado_en: db.fn.now() });
}

interface ConteosSatq {
  unicas:       string;
  nuevas:       string;
  actualizadas: string;
  fecha_desde:  string | null;
  fecha_hasta:  string | null;
}

async function procesarTrabajoSatq(id: number): Promise<void> {
  const trabajo = await obtenerTrabajo(id);
  if (!trabajo || trabajo.estado !== 'en_cola') return;
  if (!trabajo.archivo_ruta) {
    await actualizar(id, { estado: 'error', fase: null, error: 'El trabajo no tiene archivo.', terminado_en: new Date() });
    return;
  }

  await actualizar(id, { estado: 'procesando', fase: 'leyendo', filas_leidas: 0 });
  const inicio = Date.now();
  let trx: Knex.Transaction | null = null;

  try {
    trx = await db.transaction();
    const t = trx;

    // Una carga de SATQ a la vez, aunque hubiera más de una API.
    await t.raw(`SELECT pg_advisory_xact_lock(hashtext('carga_datos:satq_ingresos'))`);

    await t.raw(`
      CREATE TEMP TABLE tmp_satq_trabajo (
        orden            BIGINT GENERATED ALWAYS AS IDENTITY,
        referencia       VARCHAR(30)   NOT NULL,
        no_operacion     VARCHAR(30)   NOT NULL,
        fecha_contable   DATE          NOT NULL,
        municipio        VARCHAR(60)   NOT NULL,
        id_concepto      INTEGER       NOT NULL,
        concepto         TEXT          NOT NULL,
        importe          NUMERIC(14,2) NOT NULL,
        total_referencia NUMERIC(14,2) NOT NULL
      ) ON COMMIT DROP`);

    // 1. Leer por partes y volcar a la tabla temporal.
    let filasLeidas = 0;
    let ultimoAviso = 0;
    const lectura = await leerSatqPorPartes(trabajo.archivo_ruta, {
      onLote: async (filas) => {
        await t('tmp_satq_trabajo').insert(filas);
        filasLeidas += filas.length;
        if (Date.now() - ultimoAviso >= INTERVALO_AVANCE_MS) {
          ultimoAviso = Date.now();
          await actualizar(id, { filas_leidas: filasLeidas });
        }
      },
    });

    if (lectura.filas_leidas === 0) {
      throw new Error('No se encontraron filas válidas en el archivo (revisa que las hojas traigan las columnas esperadas: Referencia, No_Operacion, Fecha_Contable, Municipio, id_Concepto, Concepto, Importe, Total_Referencia)');
    }

    // 2. Una fila por No_Operacion + id_Concepto (la última del archivo) y comparar.
    await actualizar(id, { fase: 'comparando', filas_leidas: lectura.filas_leidas });
    await t.raw(`
      CREATE TEMP TABLE tmp_satq_unicas ON COMMIT DROP AS
      SELECT DISTINCT ON (no_operacion, id_concepto)
             referencia, no_operacion, fecha_contable, municipio, id_concepto, concepto, importe, total_referencia
        FROM tmp_satq_trabajo
       ORDER BY no_operacion, id_concepto, orden DESC`);
    await t.raw(`ANALYZE tmp_satq_unicas`);

    const conteos = await t.raw<{ rows: ConteosSatq[] }>(`
      SELECT
        (SELECT count(*) FROM tmp_satq_unicas) AS unicas,
        (SELECT count(*) FROM tmp_satq_unicas s
          WHERE NOT EXISTS (SELECT 1 FROM satq_ingresos i
                             WHERE i.no_operacion = s.no_operacion AND i.id_concepto = s.id_concepto)) AS nuevas,
        (SELECT count(*) FROM tmp_satq_unicas s
           JOIN satq_ingresos i ON i.no_operacion = s.no_operacion AND i.id_concepto = s.id_concepto
          WHERE i.importe          IS DISTINCT FROM s.importe
             OR i.total_referencia IS DISTINCT FROM s.total_referencia
             OR i.fecha_contable   IS DISTINCT FROM s.fecha_contable
             OR i.municipio        IS DISTINCT FROM s.municipio
             OR i.concepto         IS DISTINCT FROM s.concepto
             OR i.referencia       IS DISTINCT FROM s.referencia) AS actualizadas,
        (SELECT to_char(min(fecha_contable), 'YYYY-MM-DD') FROM tmp_satq_unicas) AS fecha_desde,
        (SELECT to_char(max(fecha_contable), 'YYYY-MM-DD') FROM tmp_satq_unicas) AS fecha_hasta`);
    const c = conteos.rows[0];

    const unicas       = Number(c.unicas);
    const nuevas       = Number(c.nuevas);
    const actualizadas = Number(c.actualizadas);
    const resumen: ResumenCargaSatq = {
      dry_run:                    trabajo.dry_run,
      filas_total:                lectura.filas_leidas,
      filas_nuevas:               nuevas,
      filas_actualizadas:         actualizadas,
      filas_sin_cambio:           unicas - nuevas - actualizadas,
      fecha_desde:                c.fecha_desde,
      fecha_hasta:                c.fecha_hasta,
      hojas_procesadas:           lectura.hojas_procesadas,
      hojas_omitidas:             lectura.hojas_omitidas,
      filas_repetidas_en_archivo: lectura.filas_leidas - unicas,
    };

    // 3. Guardar (solo si es confirmación y hay algo que guardar).
    if (!trabajo.dry_run && nuevas + actualizadas > 0) {
      await actualizar(id, { fase: 'guardando' });
      await t.raw(`
        INSERT INTO satq_ingresos (referencia, no_operacion, fecha_contable, municipio, id_concepto, concepto, importe, total_referencia)
        SELECT referencia, no_operacion, fecha_contable, municipio, id_concepto, concepto, importe, total_referencia
          FROM tmp_satq_unicas
        ON CONFLICT (no_operacion, id_concepto) DO UPDATE SET
          referencia       = EXCLUDED.referencia,
          fecha_contable   = EXCLUDED.fecha_contable,
          municipio        = EXCLUDED.municipio,
          concepto         = EXCLUDED.concepto,
          importe          = EXCLUDED.importe,
          total_referencia = EXCLUDED.total_referencia`);

      const repetidas = resumen.filas_repetidas_en_archivo ?? 0;
      await t('carga_datos_log').insert({
        tipo:               TIPO_SATQ,
        usuario_id:         trabajo.usuario_id,
        archivo_nombre:     trabajo.archivo_nombre,
        filas_nuevas:       nuevas,
        filas_actualizadas: actualizadas,
        filas_total:        lectura.filas_leidas,
        fecha_desde:        c.fecha_desde,
        fecha_hasta:        c.fecha_hasta,
        estado:             'exitoso',
        detalle:            `Hojas procesadas: ${lectura.hojas_procesadas.join(', ')}`
                          + (lectura.hojas_omitidas.length ? ` · omitidas: ${lectura.hojas_omitidas.join(', ')}` : '')
                          + (repetidas ? ` · ${repetidas} fila(s) repetidas dentro del archivo` : '')
                          + ` · trabajo #${id}`,
      });
      await t.commit();
    } else {
      await t.rollback();
    }
    trx = null;

    await actualizar(id, {
      estado: 'terminado', fase: null, resumen, filas_leidas: lectura.filas_leidas, terminado_en: new Date(),
    });
    logger.info(`Carga SATQ #${id} terminada (${trabajo.dry_run ? 'previsualización' : 'confirmación'}): `
      + `${lectura.filas_leidas} filas, ${nuevas} nuevas, ${actualizadas} con cambios, ${((Date.now() - inicio) / 1000).toFixed(1)} s`);

    // Confirmado: el archivo ya no hace falta.
    if (!trabajo.dry_run) await borrarArchivo(trabajo.archivo_ruta);
  } catch (err) {
    if (trx) await trx.rollback().catch(() => undefined);
    const mensaje = err instanceof Error ? err.message : 'Error desconocido al procesar el archivo';
    logger.error(`Carga SATQ #${id} falló: ${mensaje}`);
    await actualizar(id, { estado: 'error', fase: null, error: mensaje, terminado_en: new Date() }).catch(() => undefined);
    await db('carga_datos_log').insert({
      tipo:           TIPO_SATQ,
      usuario_id:     trabajo.usuario_id,
      archivo_nombre: trabajo.archivo_nombre,
      estado:         'error',
      detalle:        `${mensaje} · trabajo #${id}`,
    }).catch(() => undefined);
  }
}

// ── Archivos y arranque ──────────────────────────────────────────

async function borrarArchivo(ruta: string): Promise<void> {
  await fs.rm(ruta, { force: true }).catch(() => undefined);
}

/** Borra los archivos subidos hace más de 24 h (previsualizaciones nunca confirmadas). */
export async function limpiarArchivosViejos(): Promise<void> {
  const nombres = await fs.readdir(DIR_CARGAS).catch(() => [] as string[]);
  const limite = Date.now() - VIGENCIA_ARCHIVO_MS;
  for (const nombre of nombres) {
    const ruta = path.join(DIR_CARGAS, nombre);
    const info = await fs.stat(ruta).catch(() => null);
    if (info && info.mtimeMs < limite) await borrarArchivo(ruta);
  }
}

/**
 * Al arrancar la API: un trabajo que estaba en cola o procesándose se perdió
 * con el reinicio (su transacción se deshizo sola). Se marca como interrumpido
 * para que la pantalla no espere para siempre.
 */
export async function marcarTrabajosInterrumpidos(): Promise<void> {
  const n = await db('carga_datos_trabajos')
    .whereIn('estado', ['en_cola', 'procesando'])
    .update({
      estado:         'error',
      fase:           null,
      error:          'Se interrumpió porque el servidor se reinició. No se guardó nada; vuelve a subir el archivo.',
      terminado_en:   db.fn.now(),
      actualizado_en: db.fn.now(),
    });
  if (n > 0) logger.warn(`Cargas de datos interrumpidas por reinicio: ${n}`);
}
