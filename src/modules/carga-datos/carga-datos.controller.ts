/**
 * Controller: Carga de Datos (Reportes)
 * File: src/modules/carga-datos/carga-datos.controller.ts
 *
 * Las 3 fuentes que alimentan "Conciliación de Ingresos":
 *  1. Reportes SATQ (Excel, un archivo por ejercicio, una hoja por mes) →
 *     se sube aquí, se hace UPSERT en satq_ingresos por (no_operacion,
 *     id_concepto) — nunca duplica si se vuelve a subir el mismo periodo.
 *  2. Estimación mensual de SEFIPLAN + lo reportado por RPP en su propio
 *     Excel → formulario simple (12 meses), no vale la pena un parser de
 *     archivo para 12 números.
 *  3. Líneas de captura de SIQROO → mientras SIQROO no entregue su API, se
 *     sube el extracto en Excel que ellos mandan (POST /siqroo-lineas). La
 *     meta sigue siendo que la sincronización automática de
 *     src/integraciones/siqroo.sync.ts lo reemplace; aquí también se
 *     administra su configuración (URL + API key) y el botón "sincronizar ahora".
 *
 * Endpoints
 * ─────────────────────────────────────────────────────────────
 *  POST /carga-datos/satq-ingresos              → subir un reporte SATQ (dry_run o confirmar)
 *  POST /carga-datos/siqroo-lineas              → subir el extracto de SIQROO (dry_run o confirmar)
 *  GET  /carga-datos/estimacion                 → estimación SEFIPLAN de un año
 *  PUT  /carga-datos/estimacion                  → guardar la estimación de un año
 *  GET  /carga-datos/integracion-siqroo          → configuración actual (sin exponer la key)
 *  PUT  /carga-datos/integracion-siqroo          → guardar URL / API key / activo
 *  POST /carga-datos/integracion-siqroo/sincronizar → disparar una sincronización manual
 *  GET  /carga-datos/log                         → bitácora de cargas/ediciones/sincronizaciones
 */

import { Request, Response, NextFunction } from 'express';
import { db }        from '../../db';
import { AppError }  from '../../utils/AppError';
import { cifrar }    from '../../utils/crypto';
import { runSiqrooSync } from '../../integraciones/siqroo.sync';
import { ubicarColumnasSatq, filaSatqDesdeExcel } from './satq-archivo';
import { ResumenCargaSatq, ResumenCargaSiqroo, MesEstimacion, IntegracionSiqrooConfig, FilaSatqParseada } from './carga-datos.types';
import { leerWorkbookSiqroo, delegacionPorNci, COLUMNAS_SIQROO } from './siqroo-archivo';

export async function requireModuloCarga(req: Request): Promise<void> {
  const user = req.user as any;
  if (user?.rol === 'SUPERADMIN') return;

  const row = await db('usuario_modulos as um')
    .join('modulos as m', 'm.id', 'um.modulo_id')
    .where('um.usuario_id', user?.id)
    .andWhere('m.clave', 'carga_datos_reportes')
    .andWhere('m.activo', true)
    .first();

  if (!row) throw new AppError('Acceso restringido: "Carga de Datos (Reportes)" no habilitado', 403);
}

// ── POST /carga-datos/satq-ingresos ────────────────────────────

async function parsearWorkbookSatq(buffer: Buffer): Promise<{ filas: FilaSatqParseada[]; hojasProcesadas: string[]; hojasOmitidas: string[] }> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as any);

  const filas: FilaSatqParseada[] = [];
  const hojasProcesadas: string[] = [];
  const hojasOmitidas: string[] = [];

  for (const ws of wb.worksheets) {
    // Mismas reglas de columnas y de limpieza que la carga en segundo plano
    // (satq-archivo.ts): un solo lugar para cambiarlas.
    const columnas = ubicarColumnasSatq(ws.getRow(1).values as unknown[]);
    if (!columnas) {
      hojasOmitidas.push(ws.name);
      continue;
    }
    hojasProcesadas.push(ws.name);

    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const fila = filaSatqDesdeExcel(row, columnas);
      if (fila) filas.push(fila); // null = fila vacía / de relleno
    });
  }

  return { filas, hojasProcesadas, hojasOmitidas };
}

export async function postSatqIngresos(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await requireModuloCarga(req);

    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) throw new AppError('Falta el archivo (campo "archivo")', 400);

    const dryRun = String(req.body?.dry_run ?? 'true') !== 'false';

    const { filas, hojasProcesadas, hojasOmitidas } = await parsearWorkbookSatq(file.buffer);
    if (filas.length === 0) {
      throw new AppError('No se encontraron filas válidas en el archivo (revisa que las hojas traigan las columnas esperadas: Referencia, No_Operacion, Fecha_Contable, Municipio, id_Concepto, Concepto, Importe, Total_Referencia)', 400);
    }

    await db('stg_satq_ingresos_carga').truncate();
    const CHUNK = 2000;
    for (let i = 0; i < filas.length; i += CHUNK) {
      await db('stg_satq_ingresos_carga').insert(filas.slice(i, i + CHUNK));
    }

    const [{ filas_nuevas }] = await db('stg_satq_ingresos_carga as s')
      .whereNotExists(
        db('satq_ingresos as i')
          .whereRaw('i.no_operacion = s.no_operacion')
          .andWhereRaw('i.id_concepto = s.id_concepto'),
      )
      .select(db.raw('COUNT(*) as filas_nuevas')) as any[];

    const [{ filas_actualizadas }] = await db('stg_satq_ingresos_carga as s')
      .join('satq_ingresos as i', function () {
        this.on('i.no_operacion', '=', 's.no_operacion').andOn('i.id_concepto', '=', 's.id_concepto');
      })
      .whereRaw(`
        i.importe IS DISTINCT FROM s.importe OR
        i.total_referencia IS DISTINCT FROM s.total_referencia OR
        i.fecha_contable IS DISTINCT FROM s.fecha_contable OR
        i.municipio IS DISTINCT FROM s.municipio OR
        i.concepto IS DISTINCT FROM s.concepto OR
        i.referencia IS DISTINCT FROM s.referencia
      `)
      .select(db.raw('COUNT(*) as filas_actualizadas')) as any[];

    const [{ fecha_desde, fecha_hasta }] = await db('stg_satq_ingresos_carga')
      .select(db.raw('MIN(fecha_contable) as fecha_desde'), db.raw('MAX(fecha_contable) as fecha_hasta')) as any[];

    const filasNuevasNum = Number(filas_nuevas);
    const filasActualizadasNum = Number(filas_actualizadas);

    if (!dryRun) {
      await db.raw(`
        INSERT INTO satq_ingresos (referencia, no_operacion, fecha_contable, municipio, id_concepto, concepto, importe, total_referencia)
        SELECT referencia, no_operacion, fecha_contable, municipio, id_concepto, concepto, importe, total_referencia
          FROM stg_satq_ingresos_carga
        ON CONFLICT (no_operacion, id_concepto) DO UPDATE SET
          referencia        = EXCLUDED.referencia,
          fecha_contable    = EXCLUDED.fecha_contable,
          municipio         = EXCLUDED.municipio,
          concepto          = EXCLUDED.concepto,
          importe           = EXCLUDED.importe,
          total_referencia  = EXCLUDED.total_referencia
      `);

      await db('carga_datos_log').insert({
        tipo: 'satq_ingresos',
        usuario_id: (req.user as any)?.id,
        archivo_nombre: file.originalname,
        filas_nuevas: filasNuevasNum,
        filas_actualizadas: filasActualizadasNum,
        filas_total: filas.length,
        fecha_desde,
        fecha_hasta,
        estado: 'exitoso',
        detalle: `Hojas procesadas: ${hojasProcesadas.join(', ')}${hojasOmitidas.length ? ` · omitidas: ${hojasOmitidas.join(', ')}` : ''}`,
      });

      await db('stg_satq_ingresos_carga').truncate();
    }

    const resumen: ResumenCargaSatq = {
      dry_run: dryRun,
      filas_total: filas.length,
      filas_nuevas: filasNuevasNum,
      filas_actualizadas: filasActualizadasNum,
      filas_sin_cambio: filas.length - filasNuevasNum - filasActualizadasNum,
      fecha_desde,
      fecha_hasta,
      hojas_procesadas: hojasProcesadas,
      hojas_omitidas: hojasOmitidas,
    };

    res.json({ data: resumen });
  } catch (err) {
    if (err instanceof AppError) { next(err); return; }
    try {
      await db('carga_datos_log').insert({
        tipo: 'satq_ingresos',
        usuario_id: (req.user as any)?.id,
        archivo_nombre: (req as any).file?.originalname ?? null,
        estado: 'error',
        detalle: (err as any)?.message ?? 'Error desconocido al procesar el archivo',
      });
    } catch { /* no bloquear el error original por un fallo al loguear */ }
    next(err);
  }
}

// ── POST /carga-datos/siqroo-lineas ────────────────────────────
//
// Extracto de SIQROO en Excel → satq_lineas_captura, mientras no exista la
// API (ver src/integraciones/siqroo.sync.ts). Todo pasa en una transacción con
// tablas temporales: con dry_run se aplica igual, se mide el resultado y se
// deshace; al confirmar se aplica, se registra en la bitácora y se guarda.
//
// Reglas (acordadas con el usuario el 2026-11-24, la base se respeta):
//  - Nada se borra. Una fila del archivo se empareja con una de la base por
//    (dsnci, línea de captura sin espacios, importe, precio unitario,
//    cantidad comprada); si hay varias iguales, una a una por orden.
//  - Fila emparejada sin fecha de firma → se completa con la del archivo
//    (y sus cantidades quemada/bloqueada). Si ya tenía fecha, no se toca.
//  - Fila sin pareja → se agrega.
//  - El extracto es de trámites firmados, así que su estatus es 'Entrega'.
//    El estatus es por trámite (dsnci): todas sus filas en la base pasan a
//    'Entrega', como en el volcado original (nunca hay estatus mezclados).
//  - Delegación de las filas nuevas: la que ya tenga el trámite en la base;
//    si es nuevo, la de su número (dígitos 5-6 del NCI).
//  - satq_lineas_captura_resumen se recalcula solo para las líneas tocadas.
//  - programa_nci recibe los vínculos trámite → programa social de los
//    trámites del archivo (solo agrega, como el resto).

const CHUNK_SIQROO = 2000;

export async function postSiqrooLineas(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await requireModuloCarga(req);

    const file = (req as any).file as Express.Multer.File | undefined;
    if (!file) throw new AppError('Falta el archivo (campo "archivo")', 400);

    const dryRun = String(req.body?.dry_run ?? 'true') !== 'false';

    const lectura = await leerWorkbookSiqroo(file.buffer);
    if (lectura.filas.length === 0) {
      throw new AppError(
        `No se encontraron filas válidas en el archivo (revisa que la hoja traiga las columnas ${COLUMNAS_SIQROO.join(', ')} y fecha de firma)`,
        400,
      );
    }

    const trx = await db.transaction();
    try {
      await trx.raw(`
        CREATE TEMP TABLE tmp_siqroo_carga (
          dsnci                        varchar(30),
          fcfirma                      timestamp,
          nolineacaptura               varchar(30),
          importe_total                numeric(14,4),
          cantidadquemada              integer,
          cantidadbloqueda             integer,
          preciounitario               numeric(14,4),
          cantidad_comprada_sin_quemar integer,
          delegacion_nci               varchar(60)
        ) ON COMMIT DROP`);

      for (let i = 0; i < lectura.filas.length; i += CHUNK_SIQROO) {
        await trx('tmp_siqroo_carga').insert(
          lectura.filas.slice(i, i + CHUNK_SIQROO).map((f) => ({ ...f, delegacion_nci: delegacionPorNci(f.dsnci) })),
        );
      }

      // Emparejar cada fila del archivo con, a lo más, una fila de la base.
      await trx.raw(`
        CREATE TEMP TABLE tmp_siqroo_match ON COMMIT DROP AS
        WITH a AS (
          SELECT t.*,
                 row_number() OVER (PARTITION BY t.dsnci, t.nolineacaptura, t.importe_total, t.preciounitario, t.cantidad_comprada_sin_quemar
                                    ORDER BY t.fcfirma, t.cantidadquemada) AS rn
            FROM tmp_siqroo_carga t
        ), b AS (
          SELECT l.id, l.dsnci, btrim(l.nolineacaptura) AS nl, l.importe_total, l.preciounitario,
                 l.cantidad_comprada_sin_quemar, l.fcfirma AS fcfirma_actual, l.estatus_actual,
                 row_number() OVER (PARTITION BY l.dsnci, btrim(l.nolineacaptura), l.importe_total, l.preciounitario, l.cantidad_comprada_sin_quemar
                                    ORDER BY l.id) AS rn
            FROM satq_lineas_captura l
           WHERE l.dsnci IN (SELECT DISTINCT dsnci FROM tmp_siqroo_carga)
        )
        SELECT a.*, b.id AS id_existente, b.fcfirma_actual, b.estatus_actual
          FROM a
          LEFT JOIN b ON b.dsnci = a.dsnci
                     AND b.nl = a.nolineacaptura
                     AND b.importe_total = a.importe_total
                     AND b.preciounitario IS NOT DISTINCT FROM a.preciounitario
                     AND b.cantidad_comprada_sin_quemar IS NOT DISTINCT FROM a.cantidad_comprada_sin_quemar
                     AND b.rn = a.rn`);

      const conteo = (await trx.raw(`
        SELECT COUNT(*) FILTER (WHERE id_existente IS NULL) AS nuevas,
               COUNT(*) FILTER (WHERE id_existente IS NOT NULL
                                  AND (fcfirma_actual IS NULL OR estatus_actual IS DISTINCT FROM 'Entrega')) AS actualizadas,
               to_char(MIN(fcfirma), 'YYYY-MM-DD') AS fecha_desde,
               to_char(MAX(fcfirma), 'YYYY-MM-DD') AS fecha_hasta
          FROM tmp_siqroo_match`)).rows[0];

      const tramites = (await trx.raw(`
        SELECT COUNT(DISTINCT dsnci) AS n
          FROM satq_lineas_captura
         WHERE dsnci IN (SELECT DISTINCT dsnci FROM tmp_siqroo_carga)
           AND estatus_actual IS DISTINCT FROM 'Entrega'`)).rows[0];

      // Referencias de SATQ que hoy no concilian; al final se cuenta cuántas
      // de ellas quedaron conciliadas. Se mide antes y después de aplicar (no
      // se estima), porque una línea también concilia cuando OTRA línea de su
      // trámite viene en el archivo, y no concilia si en la base está guardada
      // con espacios.
      await trx.raw(`
        CREATE TEMP TABLE tmp_siqroo_ref_pendientes ON COMMIT DROP AS
        SELECT DISTINCT i.referencia
          FROM satq_ingresos i
          LEFT JOIN satq_lineas_captura_resumen r ON r.nolineacaptura = i.referencia
         WHERE NOT COALESCE(r.tiene_entrega, false)`);

      const filasNuevas = Number(conteo.nuevas);
      const filasActualizadas = Number(conteo.actualizadas);

      // La vista previa aplica exactamente lo mismo y al final lo deshace: así
      // lo que se muestra es lo que pasaría, no un cálculo aparte.
      let programasNuevos = 0;
      {
        await trx.raw(`
          UPDATE satq_lineas_captura l
             SET fcfirma = m.fcfirma, cantidadquemada = m.cantidadquemada, cantidadbloqueda = m.cantidadbloqueda
            FROM tmp_siqroo_match m
           WHERE m.id_existente = l.id AND l.fcfirma IS NULL`);

        await trx.raw(`
          UPDATE satq_lineas_captura SET estatus_actual = 'Entrega'
           WHERE dsnci IN (SELECT DISTINCT dsnci FROM tmp_siqroo_carga)
             AND estatus_actual IS DISTINCT FROM 'Entrega'`);

        await trx.raw(`
          INSERT INTO satq_lineas_captura
                 (dsnci, fcfirma, nolineacaptura, importe_total, cantidadquemada, cantidadbloqueda,
                  preciounitario, cantidad_comprada_sin_quemar, estatus_actual, delegacion, creado_en)
          SELECT m.dsnci, m.fcfirma, m.nolineacaptura, m.importe_total, m.cantidadquemada, m.cantidadbloqueda,
                 m.preciounitario, m.cantidad_comprada_sin_quemar, 'Entrega', COALESCE(d.delegacion, m.delegacion_nci), now()
            FROM tmp_siqroo_match m
            LEFT JOIN (SELECT dsnci, MIN(delegacion) AS delegacion
                         FROM satq_lineas_captura
                        WHERE dsnci IN (SELECT DISTINCT dsnci FROM tmp_siqroo_carga)
                        GROUP BY dsnci) d ON d.dsnci = m.dsnci
           WHERE m.id_existente IS NULL`);

        // Mismas reglas que el resumen original: por línea de captura, sobre
        // TODOS sus usos (cualquier trámite), no solo los del archivo.
        await trx.raw(`
          INSERT INTO satq_lineas_captura_resumen
                 (nolineacaptura, tiene_entrega, tiene_cancelada, tiene_en_tramite, delegacion, actualizado_en)
          SELECT nolineacaptura,
                 COALESCE(bool_or(estatus_actual = 'Entrega'), false),
                 COALESCE(bool_or(estatus_actual = 'Cancelada por notario'), false),
                 COALESCE(bool_or(estatus_actual = 'En trámite'), false),
                 MIN(delegacion),
                 now()
            FROM satq_lineas_captura
           WHERE nolineacaptura IN (SELECT nolineacaptura FROM satq_lineas_captura
                                     WHERE dsnci IN (SELECT DISTINCT dsnci FROM tmp_siqroo_carga))
           GROUP BY nolineacaptura
          ON CONFLICT (nolineacaptura) DO UPDATE SET
            tiene_entrega    = EXCLUDED.tiene_entrega,
            tiene_cancelada  = EXCLUDED.tiene_cancelada,
            tiene_en_tramite = EXCLUDED.tiene_en_tramite,
            delegacion       = EXCLUDED.delegacion,
            actualizado_en   = EXCLUDED.actualizado_en`);

        // programa_nci (puente trámite → programa social del reporte de
        // Programas Sociales) se llenó una sola vez en la migración
        // 2026-09-16_programas_sociales.sql. Se le agregan los vínculos de los
        // trámites del archivo con la misma regla de esa migración; solo se
        // agrega (ON CONFLICT DO NOTHING), nunca se quita un vínculo existente.
        programasNuevos = (await trx.raw(`
          INSERT INTO programa_nci (programa, nci_rpp)
          SELECT DISTINCT c.programa, l.dsnci
            FROM satq_lineas_captura l
            JOIN satq_ingresos i ON i.referencia = l.nolineacaptura
            JOIN satq_catalogo_conceptos c ON c.id_concepto = i.id_concepto
           WHERE c.programa <> 'Regular'
             AND l.dsnci IN (SELECT DISTINCT dsnci FROM tmp_siqroo_carga)
          ON CONFLICT DO NOTHING`)).rowCount ?? 0;
      }

      const referencias = (await trx.raw(`
        SELECT COUNT(*) AS n
          FROM tmp_siqroo_ref_pendientes p
          JOIN satq_lineas_captura_resumen r ON r.nolineacaptura = p.referencia
         WHERE r.tiene_entrega`)).rows[0];

      if (!dryRun) {
        await trx('carga_datos_log').insert({
          tipo: 'siqroo_lineas',
          usuario_id: (req.user as any)?.id,
          archivo_nombre: file.originalname,
          filas_nuevas: filasNuevas,
          filas_actualizadas: filasActualizadas,
          filas_total: lectura.filas.length,
          fecha_desde: conteo.fecha_desde,
          fecha_hasta: conteo.fecha_hasta,
          estado: 'exitoso',
          detalle: `Trámites que pasan a Entrega: ${Number(tramites.n)} · referencias SATQ que concilian: ${Number(referencias.n)}`
            + ` · trámites ligados a programa social: ${programasNuevos}`
            + ` · repetidas ignoradas: ${lectura.duplicadas}`
            + (lectura.sinFechaFirma ? ` · sin fecha de firma: ${lectura.sinFechaFirma}` : '')
            + ` · hojas: ${lectura.hojasProcesadas.join(', ')}`
            + (lectura.hojasOmitidas.length ? ` · omitidas: ${lectura.hojasOmitidas.join(', ')}` : ''),
        });
        await trx.commit();
      } else {
        await trx.rollback();
      }

      const resumen: ResumenCargaSiqroo = {
        dry_run:               dryRun,
        filas_total:           lectura.filas.length,
        filas_duplicadas:      lectura.duplicadas,
        filas_sin_fecha_firma: lectura.sinFechaFirma,
        filas_incompletas:     lectura.incompletas,
        filas_nuevas:          filasNuevas,
        filas_actualizadas:    filasActualizadas,
        filas_sin_cambio:      lectura.filas.length - filasNuevas - filasActualizadas,
        tramites_a_entrega:    Number(tramites.n),
        referencias_satq_conciliadas: Number(referencias.n),
        programas_nuevos:      programasNuevos,
        fecha_desde:           conteo.fecha_desde,
        fecha_hasta:           conteo.fecha_hasta,
        hojas_procesadas:      lectura.hojasProcesadas,
        hojas_omitidas:        lectura.hojasOmitidas,
      };
      res.json({ data: resumen });
    } catch (err) {
      if (!trx.isCompleted()) await trx.rollback();
      throw err;
    }
  } catch (err) {
    if (err instanceof AppError) { next(err); return; }
    try {
      await db('carga_datos_log').insert({
        tipo: 'siqroo_lineas',
        usuario_id: (req.user as any)?.id,
        archivo_nombre: (req as any).file?.originalname ?? null,
        estado: 'error',
        detalle: (err as any)?.message ?? 'Error desconocido al procesar el archivo de SIQROO',
      });
    } catch { /* no bloquear el error original por un fallo al loguear */ }
    next(err);
  }
}

// ── GET/PUT /carga-datos/estimacion ────────────────────────────

export async function getEstimacion(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await requireModuloCarga(req);
    const anio = parseInt(String(req.query.anio ?? new Date().getFullYear()), 10);

    const rows = await db('satq_estimacion_mensual').where('anio', anio).orderBy('mes', 'asc') as any[];
    const porMes = new Map(rows.map((r: any) => [r.mes, r]));

    const meses: MesEstimacion[] = Array.from({ length: 12 }, (_, i) => {
      const mes = i + 1;
      const r = porMes.get(mes);
      return {
        mes,
        estimado: r ? Number(r.estimado) : null,
        reportado_excel: r?.reportado_excel !== undefined && r?.reportado_excel !== null ? Number(r.reportado_excel) : null,
      };
    });

    res.json({ data: { anio, meses } });
  } catch (err) { next(err); }
}

export async function putEstimacion(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await requireModuloCarga(req);
    const { anio, meses } = req.body as { anio: number; meses: MesEstimacion[] };
    if (!anio || !Array.isArray(meses)) throw new AppError('Faltan "anio" y/o "meses"', 400);

    let filasActualizadas = 0;
    const cambios: string[] = [];

    for (const m of meses) {
      if (m.estimado === null || m.estimado === undefined) continue; // mes sin capturar, se deja como está
      const anterior = await db('satq_estimacion_mensual').where({ anio, mes: m.mes }).first();

      await db('satq_estimacion_mensual')
        .insert({ anio, mes: m.mes, estimado: m.estimado, reportado_excel: m.reportado_excel ?? null })
        .onConflict(['anio', 'mes'])
        .merge({ estimado: m.estimado, reportado_excel: m.reportado_excel ?? null });

      filasActualizadas++;
      if (!anterior || Number(anterior.estimado) !== m.estimado) {
        cambios.push(`mes ${m.mes}: estimado ${anterior ? Number(anterior.estimado) : '—'} → ${m.estimado}`);
      }
    }

    await db('carga_datos_log').insert({
      tipo: 'estimacion_sefiplan',
      usuario_id: (req.user as any)?.id,
      filas_actualizadas: filasActualizadas,
      filas_total: meses.length,
      fecha_desde: `${anio}-01-01`,
      fecha_hasta: `${anio}-12-31`,
      estado: 'exitoso',
      detalle: cambios.length > 0 ? cambios.join('; ') : 'Sin cambios en los valores capturados',
    });

    res.json({ data: { anio, meses_guardados: filasActualizadas } });
  } catch (err) { next(err); }
}

// ── GET/PUT /carga-datos/integracion-siqroo ────────────────────

export async function getIntegracionSiqroo(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await requireModuloCarga(req);
    const row = await db('integracion_siqroo_config').where('id', 1).first();

    const config: IntegracionSiqrooConfig = {
      api_base_url: row?.api_base_url ?? null,
      api_key_ultimos4: row?.api_key_ultimos4 ?? null,
      api_key_configurada: !!row?.api_key_cifrada,
      activo: !!row?.activo,
      ultima_sincronizacion: row?.ultima_sincronizacion ?? null,
      ultimo_estado: row?.ultimo_estado ?? null,
      ultimo_detalle: row?.ultimo_detalle ?? null,
    };
    res.json({ data: config });
  } catch (err) { next(err); }
}

export async function putIntegracionSiqroo(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await requireModuloCarga(req);
    const { api_base_url, api_key, activo } = req.body as { api_base_url?: string; api_key?: string; activo?: boolean };

    const update: Record<string, any> = {
      api_base_url: api_base_url ?? null,
      activo: !!activo,
      actualizado_en: db.fn.now(),
      actualizado_por_id: (req.user as any)?.id,
    };

    // La API key solo se toca si mandan una nueva — así guardar otros campos
    // (ej. solo activar/desactivar) no obliga a volver a pegarla cada vez.
    if (api_key && api_key.trim()) {
      update.api_key_cifrada = cifrar(api_key.trim());
      update.api_key_ultimos4 = api_key.trim().slice(-4);
    }

    await db('integracion_siqroo_config').where('id', 1).update(update);
    res.json({ message: 'Configuración guardada' });
  } catch (err) { next(err); }
}

export async function postSincronizarSiqroo(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await requireModuloCarga(req);
    const resultado = await runSiqrooSync((req.user as any)?.id ?? null);
    res.json({ data: resultado });
  } catch (err) { next(err); }
}

// ── GET /carga-datos/log ────────────────────────────────────────

export async function getLog(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await requireModuloCarga(req);
    const page  = Math.max(1, parseInt(String(req.query.page ?? 1), 10));
    const limit = Math.min(200, parseInt(String(req.query.limit ?? 30), 10));
    const offset = (page - 1) * limit;

    let query = db('carga_datos_log as l')
      .leftJoin('usuarios as u', 'u.id', 'l.usuario_id');
    if (req.query.tipo) query = query.andWhere('l.tipo', req.query.tipo as string);

    const [{ count }] = await query.clone().clearSelect().select(db.raw('COUNT(*) as count')) as any[];

    const filas = await query
      .clone()
      .select('l.*', 'u.nombre as usuario_nombre')
      .orderBy('l.creado_en', 'desc')
      .limit(limit)
      .offset(offset);

    res.json({ data: filas, meta: { total: Number(count), page, limit } });
  } catch (err) { next(err); }
}
