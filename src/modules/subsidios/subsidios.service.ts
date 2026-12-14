import { randomUUID } from 'crypto';
import type { Knex } from 'knex';
import { db } from '../../db';
import { AppError } from '../../utils/AppError';
import { DELEGACIONES, SolicitudSubsidio, TipoSubsidio, claveSolicitud, hash, leerConstancias, leerCancelaciones, normalizarCancelacion } from './subsidios.excel';

type Conexion = Knex | Knex.Transaction;
export interface MetadataCarga {
  tipo?: TipoSubsidio;
  alcance: 'por_confirmar' | 'confirmado'; programa: 'CONAVI' | null;
  cobertura: 'no_confirmada' | 'todos_ingresos' | 'solo_resueltos'; nota: string;
}
export function validarTipo(tipo: unknown): TipoSubsidio {
  if (tipo === undefined || tipo === '') return 'constancias';
  if (tipo !== 'constancias' && tipo !== 'cancelaciones') throw new AppError('Tipo de trámite inválido.', 400);
  return tipo;
}
export function validarMetadata(body: any): MetadataCarga {
  // La fuente fue confirmada por el responsable como exclusivamente subsidiada.
  // Se conservan las columnas históricas por compatibilidad, sin pedir declaraciones al cargar.
  const tipo = validarTipo(body.tipo);
  return { tipo, alcance: 'confirmado', programa: null, cobertura: 'no_confirmada',
    nota: `Exportación filtrada en origen para incluir únicamente ${tipo} con subsidio.` };
}
const CAMPOS = ['delegacion', 'llsolicitud', 'llacto', 'nci', 'folio_real_electronico', 'dsacto',
  'fecha_ingreso', 'fecha_resuelto', 'dias_diferencia', 'referencias', 'conceptos', 'alertas', 'alcance', 'programa', 'cobertura'];
const CANCELACION_CAMPOS = ['tipo', 'codigo_acto', 'detalle_referencias'];
function seleccion(con: Conexion) {
  return con('subsidios_solicitudes').select('id', 'contenido_sha256', ...CANCELACION_CAMPOS, ...CAMPOS.filter(k => k !== 'fecha_ingreso' && k !== 'fecha_resuelto'),
    con.raw(`to_char(fecha_ingreso, 'YYYY-MM-DD"T"HH24:MI:SS.MS') as fecha_ingreso`),
    con.raw(`to_char(fecha_resuelto, 'YYYY-MM-DD"T"HH24:MI:SS.MS') as fecha_resuelto`));
}
function contenido(row: any) {
  const campos = row.tipo === 'cancelaciones' ? [...CAMPOS, ...CANCELACION_CAMPOS] : CAMPOS;
  return Object.fromEntries(campos.map(k => [k, k === 'llsolicitud' ? (row[k] == null ? null : Number(row[k])) : row[k] ?? null]));
}
async function planCarga(solicitudes: SolicitudSubsidio[], meta: MetadataCarga, con: Conexion) {
  const existentes = new Map<string, any>();
  const tipo = meta.tipo || 'constancias';
  for (let i = 0; i < solicitudes.length; i += 1000) {
    const field = tipo === 'cancelaciones' ? 'nci' : 'llsolicitud';
    const found = await seleccion(con).where('tipo', tipo).whereIn(field, solicitudes.slice(i, i + 1000).map(r => r[field]!));
    for (const row of found) existentes.set(claveSolicitud(row), { ...row, llsolicitud: row.llsolicitud == null ? null : Number(row.llsolicitud) });
  }
  const cambios: any[] = []; const registros: any[] = [];
  let nuevas = 0, actualizadas = 0, sin_cambio = 0;
  for (let s of solicitudes) {
    const old = existentes.get(claveSolicitud(s));
    if (tipo === 'cancelaciones') s = normalizarCancelacion(s, old);
    const referencias = [...new Set([...(old?.referencias || []), ...s.referencias])].sort();
    const conceptos = [...new Set([...(old?.conceptos || []), ...s.conceptos])].sort();
    const alertas = s.alertas.filter(a => a !== 'sin_concepto' && a !== 'sin_referencia');
    if (!conceptos.length) alertas.push('sin_concepto');
    if (!referencias.length) alertas.push('sin_referencia');
    const data = contenido({ ...s, referencias, conceptos, alertas: alertas.sort(),
      alcance: meta.alcance, programa: meta.programa, cobertura: meta.cobertura });
    const sha = hash(data);
    const cambio = !old ? 'nueva' : old.contenido_sha256 === sha ? 'sin_cambio' : 'actualizada';
    if (cambio === 'nueva') nuevas++;
    if (cambio === 'sin_cambio') sin_cambio++;
    if (cambio === 'actualizada') {
      actualizadas++;
      if (cambios.length < 20) cambios.push({ solicitud: s.llsolicitud ?? s.nci, delegacion: s.delegacion,
        campos: [...CAMPOS, ...(tipo === 'cancelaciones' ? CANCELACION_CAMPOS : [])].filter(k => JSON.stringify(old[k] ?? null) !== JSON.stringify(data[k] ?? null))
          .map(campo => ({ campo, anterior: old[campo], nuevo: data[campo] })) });
    }
    registros.push({ data, sha, cambio, anterior: old ? contenido(old) : null, id: old?.id, filas: s.filas });
  }
  return { registros, resumen: { nuevas, actualizadas, sin_cambio, cambios, cambios_limitados: actualizadas > 20 } };
}

export async function previsualizarCarga(file: { buffer: Buffer; originalname: string }, userId: number,
  meta: MetadataCarga, hoja?: string, con: Knex = db) {
  const tipo = meta.tipo || 'constancias';
  const excel = await (tipo === 'cancelaciones' ? leerCancelaciones : leerConstancias)(file.buffer, hoja);
  const { solicitudes, ...validacion } = excel;
  if (!excel.valido) return validacion;
  // Mantiene acotado el espacio de vistas previas abandonadas; las cargas confirmadas se conservan.
  await con('subsidios_cargas').where('estado', 'previsualizada').andWhere('caduca_en', '<', con.fn.now()).del();
  const pending = await con('subsidios_cargas').where({ usuario_id: userId, estado: 'previsualizada' }).count('* as n').first();
  if (Number(pending?.n) >= 10) throw new AppError('Tienes 10 vistas previas pendientes. Descarta una antes de continuar.', 409);
  // Una lectura consistente evita calcular el diff entre dos confirmaciones concurrentes.
  return con.transaction(async trx => {
    const state = await trx('subsidios_estado').where({ id: 1 }).forUpdate().first();
    const plan = await planCarga(solicitudes, meta, trx);
    const resumen = { ...validacion, tipo, solicitudes: solicitudes.length, ...plan.resumen,
      desde: solicitudes.reduce((v, r) => r.fecha_ingreso < v ? r.fecha_ingreso : v, solicitudes[0].fecha_ingreso).slice(0, 10),
      hasta: solicitudes.reduce((v, r) => r.fecha_ingreso > v ? r.fecha_ingreso : v, solicitudes[0].fecha_ingreso).slice(0, 10),
      delegaciones: DELEGACIONES.map(d => ({ ...d, total: solicitudes.filter(r => r.delegacion === d.clave).length })) };
    const id = randomUUID();
    await trx('subsidios_cargas').insert({ id, usuario_id: userId, archivo_nombre: file.originalname.slice(0, 255),
      archivo_sha256: hash(file.buffer), archivo_original: file.buffer, hoja: excel.hoja,
      estado: 'previsualizada', revision_base: state.revision, metadata: JSON.stringify(meta),
      resumen: JSON.stringify(resumen), solicitudes: JSON.stringify(solicitudes) });
    return { ...resumen, id, metadata: meta };
  });
}

export async function confirmarCarga(id: string, user: { id: number; rol: string }, con: Knex = db) {
  return con.transaction(async trx => {
    const state = await trx('subsidios_estado').where({ id: 1 }).forUpdate().first();
    const carga = await trx('subsidios_cargas').where({ id }).forUpdate().first();
    if (!carga || (carga.usuario_id !== user.id && user.rol !== 'SUPERADMIN')) throw new AppError('Vista previa no encontrada.', 404);
    if (carga.estado === 'confirmada') return { id, ya_confirmada: true, ...carga.resumen };
    if (carga.estado !== 'previsualizada' || new Date(carga.caduca_en).getTime() <= Date.now())
      throw new AppError('La vista previa caducó. Analiza el archivo de nuevo.', 409);
    if (String(carga.revision_base) !== String(state.revision))
      throw new AppError('Se confirmó otra carga después de esta vista previa. Vuelve a analizar para revisar los cambios actuales.', 409);
    const plan = await planCarga(carga.solicitudes, carga.metadata, trx);
    // El XLSX original y la procedencia por fila permanecen; el payload temporal se libera al confirmar.
    for (let i = 0; i < plan.registros.length; i += 400) {
      const batch = plan.registros.slice(i, i + 400);
      const changed = batch.filter(r => r.cambio !== 'sin_cambio');
      if (changed.length) {
        const cancelaciones = carga.metadata.tipo === 'cancelaciones';
        const insert = trx('subsidios_solicitudes').insert(changed.map(r => ({ ...r.data,
          referencias: JSON.stringify(r.data.referencias), conceptos: JSON.stringify(r.data.conceptos), alertas: JSON.stringify(r.data.alertas),
          ...(cancelaciones ? { detalle_referencias: JSON.stringify(r.data.detalle_referencias) } : {}),
          contenido_sha256: r.sha, ultima_carga: id, actualizado_en: trx.fn.now() })));
        const conflict = cancelaciones ? insert.onConflict(trx.raw("(tipo, delegacion, nci) WHERE tipo = 'cancelaciones'")) : insert.onConflict(['tipo', 'delegacion', 'llsolicitud']);
        const saved = await conflict.merge([
            ...CAMPOS.filter(k => k !== 'delegacion' && k !== 'llsolicitud'), ...(cancelaciones ? CANCELACION_CAMPOS : []), 'contenido_sha256', 'ultima_carga', 'actualizado_en'])
          .returning(['id', 'tipo', 'nci', 'delegacion', 'llsolicitud']);
        const ids = new Map(saved.map(r => [claveSolicitud(r), r.id]));
        changed.forEach(r => { r.id = ids.get(claveSolicitud(r.data)); });
      }
      await trx('subsidios_procedencia').insert(batch.map(r => ({ carga_id: id, solicitud_id: r.id,
        filas: JSON.stringify(r.filas), cambio: r.cambio,
        contenido_anterior: r.cambio === 'actualizada' ? JSON.stringify(r.anterior) : null })));
    }
    await trx('subsidios_cargas').where({ id }).update({ estado: 'confirmada', confirmado_en: trx.fn.now(), solicitudes: null });
    await trx('subsidios_estado').where({ id: 1 }).increment('revision', 1);
    return { id, ya_confirmada: false, ...carga.resumen };
  });
}

export interface FiltrosSubsidios { tipo?: TipoSubsidio; desde?: string; hasta?: string; delegacion?: string; alcance?: string; programa?: string; buscar?: string; mes?: number; anios?: number[]; }
function fechaFiltro(value: any, name: string): string | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) !== value || value > '9998-12-31' || value < '1900-01-01')
    throw new AppError(`Fecha ${name} inválida.`, 400);
  return value;
}
export function validarFiltros(q: any): FiltrosSubsidios {
  const desde = fechaFiltro(q.desde, 'desde'), hasta = fechaFiltro(q.hasta, 'hasta');
  if (desde && hasta && desde > hasta) throw new AppError('La fecha inicial debe ser anterior o igual a la final.', 400);
  if (q.delegacion && !DELEGACIONES.some(d => d.clave === q.delegacion)) throw new AppError('Delegación inválida.', 400);
  if (q.alcance && !['por_confirmar', 'confirmado'].includes(q.alcance)) throw new AppError('Clasificación inválida.', 400);
  if (q.programa && q.programa !== 'CONAVI') throw new AppError('Programa inválido.', 400);
  if (q.buscar && (typeof q.buscar !== 'string' || q.buscar.length > 100)) throw new AppError('Búsqueda inválida.', 400);
  let mes: number | undefined, anios: number[] | undefined;
  if (q.mes) {
    if (typeof q.mes !== 'string' || !/^(0?[1-9]|1[0-2])$/.test(q.mes)) throw new AppError('Mes inválido.', 400);
    if (desde || hasta) throw new AppError('Selecciona mes completo o rango de fechas, no ambos.', 400);
    if (typeof q.anios !== 'string' || !/^\d{4}(,\d{4})*$/.test(q.anios)) throw new AppError('Selecciona al menos un año para el mes.', 400);
    mes = Number(q.mes); anios = [...new Set<number>(q.anios.split(',').map(Number))].sort();
    if (anios.length > 10 || anios.some(a => a < 1900 || a > 9998)) throw new AppError('Los años seleccionados no son válidos (máximo 10).', 400);
  } else if (q.anios) throw new AppError('Selecciona un mes para utilizar los años.', 400);
  return { tipo: validarTipo(q.tipo), desde, hasta, delegacion: q.delegacion || undefined, alcance: q.alcance || undefined,
    programa: q.programa || undefined, buscar: q.buscar?.trim() || undefined, mes, anios };
}
function filtrar(query: Knex.QueryBuilder, f: FiltrosSubsidios) {
  query.where('tipo', f.tipo || 'constancias');
  if (f.mes && f.anios?.length) query.where(function () {
    for (const anio of f.anios!) this.orWhere(function () {
      this.where('fecha_ingreso', '>=', `${anio}-${String(f.mes).padStart(2, '0')}-01T00:00:00`)
        .andWhere('fecha_ingreso', '<', new Date(Date.UTC(anio, f.mes!, 1)).toISOString().slice(0, 10) + 'T00:00:00');
    });
  });
  if (f.desde) query.where('fecha_ingreso', '>=', `${f.desde}T00:00:00`);
  if (f.hasta) query.whereRaw("fecha_ingreso < (?::date + interval '1 day')", [f.hasta]);
  if (f.delegacion) query.where('delegacion', f.delegacion);
  if (f.alcance) query.where('alcance', f.alcance);
  if (f.programa) query.where('programa', f.programa);
  if (f.buscar) query.where(function () {
    const search = `%${f.buscar.replace(/[\\%_]/g, '\\$&')}%`;
    this.whereRaw('llsolicitud::text LIKE ?', [search]).orWhere('nci', 'like', search);
  });
  return query;
}
export async function resumenReporte(f: FiltrosSubsidios, con: Knex = db) {
  // Todas las partes se leen del mismo snapshot, incluso durante una carga concurrente.
  return con.transaction(async trx => {
    await trx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const base = () => filtrar(trx('subsidios_solicitudes'), f);
    const total = await base().select(trx.raw(`count(*)::int as total,
      count(*) FILTER (WHERE alcance = 'por_confirmar')::int as por_confirmar,
      count(*) FILTER (WHERE fecha_resuelto IS NULL)::int as sin_resolucion,
      count(*) FILTER (WHERE conceptos = '[]'::jsonb)::int as sin_concepto,
      count(*) FILTER (WHERE fecha_resuelto < fecha_ingreso)::int as resolucion_anterior,
      count(*) FILTER (WHERE jsonb_exists(alertas, 'varias_referencias'))::int as varias_referencias,
      count(*) FILTER (WHERE jsonb_exists(alertas, 'duplicado_sin_folio'))::int as duplicado_sin_folio,
      count(*) FILTER (WHERE jsonb_exists(alertas, 'sin_fre'))::int as sin_fre,
      count(*) FILTER (WHERE cobertura <> 'todos_ingresos')::int as cobertura_no_total,
      to_char(min(fecha_ingreso), 'YYYY-MM-DD') as desde,
      to_char(max(fecha_ingreso), 'YYYY-MM-DD') as hasta`)).first();
    const desglose = await base().select('delegacion').count('* as total').groupBy('delegacion');
    const monthly = await base().select(trx.raw("to_char(fecha_ingreso, 'YYYY-MM') as mes"), 'delegacion')
      .count('* as total').groupByRaw("to_char(fecha_ingreso, 'YYYY-MM'), delegacion").orderBy('mes');
    const meses: any[] = [];
    if (f.mes && f.anios) for (const anio of f.anios) {
      const mes = `${anio}-${String(f.mes).padStart(2, '0')}`;
      const row: any = { mes, total: 0, periodo_parcial: false };
      for (const d of DELEGACIONES) { row[d.clave] = Number(monthly.find(r => r.mes === mes && r.delegacion === d.clave)?.total || 0); row.total += row[d.clave]; }
      meses.push(row);
    }
    const inicio = f.desde || total?.desde, fin = f.hasta || total?.hasta;
    if (!f.mes && inicio && fin) {
      let y = Number(inicio.slice(0, 4)), m = Number(inicio.slice(5, 7));
      const finMes = fin.slice(0, 7);
      // 120 meses por pantalla evita generar miles de columnas; se conserva el total exacto.
      if ((Number(fin.slice(0, 4)) - y) * 12 + Number(fin.slice(5, 7)) - m > 119)
        throw new AppError('Selecciona un periodo de hasta 10 años para el desglose mensual.', 400);
      while (`${y}-${String(m).padStart(2, '0')}` <= finMes) {
        const mes = `${y}-${String(m).padStart(2, '0')}`;
        const row: any = { mes, total: 0 };
        for (const d of DELEGACIONES) { row[d.clave] = Number(monthly.find(r => r.mes === mes && r.delegacion === d.clave)?.total || 0); row.total += row[d.clave]; }
        row.periodo_parcial = Boolean((f.desde && mes === f.desde.slice(0, 7) && f.desde.slice(8) !== '01') ||
          (f.hasta && mes === f.hasta.slice(0, 7) && new Date(`${f.hasta}T00:00:00Z`).getUTCDate() !== new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate()));
        meses.push(row);
        if (++m === 13) { m = 1; y++; }
      }
    }
    const ultima = await trx('subsidios_cargas').where({ estado: 'confirmada' })
      .whereRaw("coalesce(metadata->>'tipo', 'constancias') = ?", [f.tipo || 'constancias'])
      .select('archivo_nombre', 'hoja', 'confirmado_en', 'metadata', 'resumen').orderBy('confirmado_en', 'desc').first();
    return { filtros: f, ...total, meses, delegaciones: DELEGACIONES.map(d => ({ ...d,
      total: Number(desglose.find(x => x.delegacion === d.clave)?.total || 0) })), ultima_carga: ultima || null };
  });
}
export async function detalleReporte(f: FiltrosSubsidios, page: number, limit: number, con: Knex = db) {
  return con.transaction(async trx => {
    await trx.raw('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const total = await filtrar(trx('subsidios_solicitudes'), f).count('* as n').first();
    const rows = await filtrar(seleccion(trx), f).orderBy('fecha_ingreso', 'desc').orderBy('id', 'desc').limit(limit).offset((page - 1) * limit);
    return { data: rows.map(r => ({ id: r.id, ...contenido(r) })), total: Number(total?.n || 0), page, limit };
  });
}
export async function filasExportacion(f: FiltrosSubsidios, con: Knex = db) {
  const rows = await filtrar(seleccion(con), f).orderBy('fecha_ingreso', 'desc').orderBy('id', 'desc').limit(100001);
  if (rows.length > 100000) throw new AppError('La exportación supera 100,000 solicitudes. Reduce el periodo.', 400);
  return rows;
}
