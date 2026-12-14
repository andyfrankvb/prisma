import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../../middleware/auth.middleware';
import { requireModulo } from '../../middleware/modulo.middleware';
import { AppError } from '../../utils/AppError';
import { CATALOGO_REPORTES, GRUPOS_REPORTES } from './catalogo';
import { crearServicioReportes } from './reportes.service';
import { crearFuenteReportesIntegrada } from './reportes.integrada';
import { crearServicioOrigenBi } from './origen-bi';
import type { ServicioOrigenBi } from './origen-bi';
import type { FuenteReportes, PeriodoReporte, ReporteId } from './types';
import { errorPublicoReportes } from './mensajes';
import { logger } from '../../utils/logger';

function identificar(id: string): ReporteId {
  const definicion = CATALOGO_REPORTES.find(r => r.id === id);
  if (!definicion) throw new AppError('El reporte solicitado no existe.', 404);
  return definicion.id;
}
function periodo(req: Request): PeriodoReporte {
  if (typeof req.query.desde !== 'string' || typeof req.query.hasta !== 'string') throw new AppError('Indica un período válido.', 400);
  return { desde: req.query.desde, hasta: req.query.hasta };
}
/** La fuente se inyecta aquí: conectar la BD no requiere cambiar rutas ni la pantalla. */
export function crearRouterReportes(fuente?: FuenteReportes, hoy?: () => string, origen: ServicioOrigenBi = crearServicioOrigenBi(undefined, hoy)): Router {
  const r = Router(), servicio = crearServicioReportes(fuente ?? crearFuenteReportesIntegrada(undefined, origen), hoy);
  r.use(authenticate, requireModulo('reportes_estadisticos', 'Generador Reportes'));
  r.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  r.get('/catalogo', (_req, res) => res.json({ grupos: GRUPOS_REPORTES, reportes: CATALOGO_REPORTES, fuente: 'manual' }));
  const atenderTodos = (pdf: boolean) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const controller = new AbortController();
    const cancelar = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', cancelar);
    try {
      const fechas = periodo(req);
      if (pdf) {
        const huella = req.query.huella;
        if (typeof huella !== 'string' || !/^[a-f0-9]{64}$/.test(huella)) throw new AppError('Abre la vista previa de los 13 reportes antes de exportar.', 400);
        const contenido = await servicio.pdfTodos(fechas, huella, controller.signal);
        if (!controller.signal.aborted) res.type('application/pdf').attachment(`PRISMA_13_reportes_${fechas.desde}_${fechas.hasta}.pdf`).send(Buffer.from(contenido));
      } else {
        const vista = await servicio.vistaTodos(fechas, controller.signal);
        if (!controller.signal.aborted) res.json(vista);
      }
    } catch (e) { if (!controller.signal.aborted) { logger.warn({ err: e }, 'No se pudo preparar el conjunto de reportes'); next(errorPublicoReportes(e)); } }
    finally { res.off('close', cancelar); }
  };
  r.get('/todos/pdf', atenderTodos(true));
  r.get('/todos', atenderTodos(false));
  const atender = (pdf: boolean) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const controller = new AbortController();
    const cancelar = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', cancelar);
    try {
      const id = identificar(req.params.id), fechas = periodo(req);
      if (pdf) {
        const huella = req.query.huella;
        if (typeof huella !== 'string' || !/^[a-f0-9]{64}$/.test(huella)) throw new AppError('Abre la vista previa antes de exportar.', 400);
        const contenido = await servicio.pdf(id, fechas, huella, controller.signal);
        if (controller.signal.aborted) return;
        res.type('application/pdf').attachment(`PRISMA_${id}_${fechas.desde}_${fechas.hasta}.pdf`).send(Buffer.from(contenido));
      } else {
        const vista = await servicio.vista(id, fechas, controller.signal);
        if (!controller.signal.aborted) res.json(vista);
      }
    } catch (e) { if (!controller.signal.aborted) { logger.warn({ err: e, reporte: req.params.id }, 'No se pudo preparar el reporte'); next(errorPublicoReportes(e)); } }
    finally { res.off('close', cancelar); }
  };
  r.get('/reportes/:id/pdf', atender(true));
  r.get('/reportes/:id', atender(false));
  return r;
}
export default crearRouterReportes();
