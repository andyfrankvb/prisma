import type { Knex } from 'knex';
import { db } from '../../db';
import { AppError } from '../../utils/AppError';
import { esReporteFijo } from './formularios';
import type { PeriodoReporte } from '../reportes-estadisticos/types';
import type { CapturaValidada, CapturaVigente, CapturaReporte, ReporteManualId, RepositorioCapturas, VersionCaptura } from './types';

interface FilaVersion {
  reporte: ReporteManualId; version: number; desde: string; hasta: string; fuente: string; observaciones: string;
  captura: CapturaReporte; datos: CapturaValidada['datos']; usuario_id: number; responsable: string; creada_en: Date | string;
}
const tabla = 'reportes_capturas';
const fechas = (p: PeriodoReporte) => ({ desde: p.desde, hasta: p.hasta });
function dto(f: FilaVersion): VersionCaptura {
  return { reporte: f.reporte, version: f.version, periodo: { desde: f.desde, hasta: f.hasta }, fuente: f.fuente,
    observaciones: f.observaciones, captura: f.captura, usuarioId: f.usuario_id, responsable: f.responsable, creadaEn: new Date(f.creada_en).toISOString() };
}
export function crearRepositorioCapturas(conexion: Knex = db): RepositorioCapturas {
  const seleccion = () => ['reporte', 'version', conexion.raw("to_char(desde, 'YYYY-MM-DD') as desde"), conexion.raw("to_char(hasta, 'YYYY-MM-DD') as hasta"), 'fuente', 'observaciones', 'captura', 'datos', 'usuario_id', 'responsable', 'creada_en'];
  const anterior = (cx: Knex | Knex.Transaction, reporte: ReporteManualId, p: PeriodoReporte) =>
    cx<FilaVersion>(tabla).select(...seleccion()).where({ reporte }).where('desde', '<=', p.desde)
      .orderBy('desde', 'desc').orderBy('hasta', 'desc').orderBy('version', 'desc').first();
  return {
    async historial(reporte, periodo) {
      const filas: FilaVersion[] = await conexion<FilaVersion>(tabla).select(...seleccion()).where({ reporte, ...fechas(periodo) }).orderBy('version', 'desc').limit(50);
      const heredada = !filas.length && esReporteFijo(reporte) ? await anterior(conexion, reporte, periodo) : undefined;
      return { versiones: filas.map(dto), ultimaVersion: filas[0]?.version || 0, ...(heredada ? { baseHeredada: dto(heredada) } : {}) };
    },
    async guardar(captura, usuarioId, responsable) {
      return conexion.transaction(async trx => {
        // Los cambios de un fijo se serializan también entre períodos para validar su origen.
        if (esReporteFijo(captura.reporte)) await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`reportes:fijo:${captura.reporte}`]);
        await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [`reportes:${captura.reporte}:${captura.periodo.desde}:${captura.periodo.hasta}`]);
        const actual = await trx(tabla).where({ reporte: captura.reporte, ...fechas(captura.periodo) }).max('version as ultima').first();
        const ultima = Number(actual?.ultima || 0);
        if (ultima !== captura.baseVersion) throw new AppError('Otra persona guardó una versión de este período. Recarga el historial antes de continuar.', 409);
        if (captura.baseFija) {
          const origen = await anterior(trx, captura.reporte, captura.periodo);
          if (ultima || !origen || origen.desde !== captura.baseFija.periodo.desde || origen.hasta !== captura.baseFija.periodo.hasta || origen.version !== captura.baseFija.version) {
            throw new AppError('Los datos fijos cambiaron mientras editabas. Recarga el período para revisar los cambios.', 409);
          }
        }
        const [fila] = await trx<FilaVersion>(tabla).insert({ reporte: captura.reporte, ...fechas(captura.periodo), version: ultima + 1,
          fuente: captura.fuente, observaciones: captura.observaciones, captura: captura.captura, datos: captura.datos, usuario_id: usuarioId, responsable }).returning<FilaVersion[]>(seleccion());
        return dto(fila);
      });
    },
    async vigente(reporte, periodo) {
      let f: FilaVersion = await conexion<FilaVersion>(tabla).select(...seleccion()).where({ reporte, ...fechas(periodo) }).orderBy('version', 'desc').first();
      if (!f && esReporteFijo(reporte)) f = await anterior(conexion, reporte, periodo);
      if (!f) throw new AppError('No hay datos guardados para este reporte y período. Regístralos en Carga de Datos de Reportes.', 409);
      return { reporte, periodo: { ...periodo }, periodoOrigen: { desde: f.desde, hasta: f.hasta }, fuente: f.fuente, observaciones: f.observaciones, captura: f.captura,
        baseVersion: f.version, version: f.version, datos: f.datos } as CapturaVigente;
    },
  };
}
