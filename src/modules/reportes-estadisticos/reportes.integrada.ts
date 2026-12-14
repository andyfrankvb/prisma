import { AppError } from '../../utils/AppError';
import { crearRepositorioCapturas } from '../carga-reportes/capturas.repository';
import { esReporteManual } from '../carga-reportes/formularios';
import { SIN_DATOS_REPORTES } from './mensajes';
import { logger } from '../../utils/logger';
import type { ServicioOrigenBi } from './origen-bi';
import type { RepositorioCapturas } from '../carga-reportes/types';
import type { FuenteReportes, ReporteGenerado } from './types';

/** Respaldo del mismo corte. La selección de fuente no cambia el contenido público. */
export function crearFuenteReportesIntegrada(repo: RepositorioCapturas = crearRepositorioCapturas(), _origen?: ServicioOrigenBi): FuenteReportes {
  return {
    async generar(id, periodo, signal) {
      signal?.throwIfAborted();
      if (esReporteManual(id)) {
        const captura = await repo.vigente(id, periodo).catch(e => {
          signal?.throwIfAborted();
          if (!(e instanceof AppError && e.statusCode === 409)) logger.warn({ err: e, reporte: id }, 'No se pudo obtener el respaldo del reporte');
          throw new AppError(SIN_DATOS_REPORTES, 409);
        });
        signal?.throwIfAborted();
        if (captura.reporte !== id || captura.periodo.desde !== periodo.desde || captura.periodo.hasta !== periodo.hasta) throw new AppError(SIN_DATOS_REPORTES, 409);
        return { id, periodo: { ...periodo }, fuente: 'manual', versionCaptura: captura.version, periodoCaptura: captura.periodoOrigen || periodo, datos: captura.datos } as ReporteGenerado;
      }
      throw new AppError(SIN_DATOS_REPORTES, 409);
    },
  };
}
