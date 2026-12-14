import { Router, Request, Response, NextFunction } from 'express';
import { createHash } from 'crypto';
import { authenticate } from '../../middleware/auth.middleware';
import { requireModulo, requireSuperadmin } from '../../middleware/modulo.middleware';
import { AppError } from '../../utils/AppError';
import { crearRepositorioCapturas } from './capturas.repository';
import { esReporteManual, FORMULARIOS_CAPTURA } from './formularios';
import { validarCaptura } from './validacion';
import { crearDisenoReporte, disenoComoSvg } from '../reportes-estadisticos/diseno';
import { hoyCancun, validarPeriodo } from '../reportes-estadisticos/periodo';
import { crearServicioOrigenBi, esReporteBi } from '../reportes-estadisticos/origen-bi';
import { crearGestorTareasBi } from './tareas-bi';
import type { GestorTareasBi } from './tareas-bi';
import type { ServicioOrigenBi } from '../reportes-estadisticos/origen-bi';
import type { ReporteGenerado } from '../reportes-estadisticos/types';
import type { RepositorioCapturas } from './types';

export function crearRouterCargaReportes(repo: RepositorioCapturas = crearRepositorioCapturas(), hoy = hoyCancun, origen: ServicioOrigenBi = crearServicioOrigenBi(undefined, hoy), tareas: GestorTareasBi = crearGestorTareasBi()): Router {
  const r = Router();
  r.use(authenticate, requireSuperadmin, requireModulo('carga_reportes_estadisticos', 'Carga de Datos de Reportes'));
  r.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  r.get('/formularios', (_req, res) => res.json(FORMULARIOS_CAPTURA));
  r.get('/responsable', (req, res, next) => {
    if (!req.user?.id || typeof req.user.nombre !== 'string' || !req.user.nombre.trim()) return next(new AppError('La sesión no identifica al responsable.', 401));
    res.json({ id: req.user.id, nombre: req.user.nombre.trim() });
  });
  r.post('/:id/origen-bi/tareas', (req, res, next) => {
    try {
      if (!esReporteBi(req.params.id)) throw new AppError('Este reporte no tiene una fuente BI asignada.', 404);
      if (!req.user?.id) throw new AppError('La sesión no identifica al responsable.', 401);
      const p = { desde: req.body?.desde, hasta: req.body?.hasta };
      if (typeof p.desde !== 'string' || typeof p.hasta !== 'string') throw new AppError('Indica un período válido.', 400);
      const error = validarPeriodo(p, hoy()); if (error) throw new AppError(error, 400);
      res.status(202).json(tareas.iniciar(req.user.id, req.params.id, p));
    } catch (e) { next(e); }
  });
  for (const metodo of ['get', 'delete'] as const) r[metodo]('/:id/origen-bi/tareas/:tarea', (req, res, next) => {
    try {
      if (!req.user?.id) throw new AppError('La sesión no identifica al responsable.', 401);
      const consultar = metodo === 'get' ? tareas.consultar : tareas.cancelar;
      res.json(consultar(req.user.id, req.params.id, req.params.tarea));
    } catch (e) { next(e); }
  });
  r.get('/:id/origen-bi', async (req: Request, res: Response, next: NextFunction) => {
    const controller = new AbortController();
    const cancelar = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', cancelar);
    try {
      const { desde, hasta } = req.query;
      if (typeof desde !== 'string' || typeof hasta !== 'string') throw new AppError('Indica el período de consulta.', 400);
      const resultado = await origen.consultar(req.params.id, { desde, hasta }, controller.signal);
      if (!controller.signal.aborted) res.json(resultado);
    } catch (e) { if (!controller.signal.aborted) next(e); }
    finally { res.off('close', cancelar); }
  });
  r.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!esReporteManual(req.params.id)) throw new AppError('Este reporte no tiene captura manual.', 404);
      const { desde, hasta } = req.query;
      if (typeof desde !== 'string' || typeof hasta !== 'string') throw new AppError('Indica el período de captura.', 400);
      const error = validarPeriodo({ desde, hasta }, hoy());
      if (error) throw new AppError(error, 400);
      res.json(await repo.historial(req.params.id, { desde, hasta }));
    } catch (e) { next(e); }
  });
  for (const accion of ['vista-previa', 'versiones']) r.post(`/:id/${accion}`, async (req: Request, res: Response, next: NextFunction) => {
    const controller = new AbortController();
    const cancelar = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', cancelar);
    try {
      if (!esReporteManual(req.params.id)) throw new AppError('Este reporte no tiene captura manual.', 404);
      const usuario = req.user;
      if (!usuario?.id || typeof usuario.nombre !== 'string' || !usuario.nombre.trim()) throw new AppError('La sesión no identifica al responsable.', 401);
      const base = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? { ...req.body, fuente: usuario.nombre.trim() } : req.body;
      const captura = validarCaptura(req.params.id, base, hoy());
      if (controller.signal.aborted) return;
      if (accion === 'vista-previa') {
        const reporte = { id: captura.reporte, periodo: captura.periodo, fuente: 'manual', datos: captura.datos } as ReporteGenerado;
        res.json({ svg: disenoComoSvg(crearDisenoReporte(reporte)), huella: createHash('sha256').update(JSON.stringify(captura)).digest('hex'), captura: captura.captura });
      } else {
        res.status(201).json(await repo.guardar(captura, usuario.id, usuario.nombre.trim()));
      }
    } catch (e) { if (!controller.signal.aborted) next(e); }
    finally { res.off('close', cancelar); }
  });
  return r;
}
export default crearRouterCargaReportes();
