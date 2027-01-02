/**
 * Routes: Consulta SATQ
 * File: src/modules/consulta_satq/consulta-satq.routes.ts
 *
 * Montaje: app.use('/api/v1/consulta-satq', crearConsultaSatqRouter());
 *
 *  POST /linea        { referencia }   datos, conceptos y estatus de la línea de pago
 *  POST /movimientos  { concepto_id }  bloqueos y usos de un concepto
 *
 * Solo consulta: no cambia nada en SATQ ni guarda en PRISMA. Es POST para que la
 * referencia no quede en la URL ni en los registros del servidor.
 * Exige el módulo `consulta_satq` asignado (SUPERADMIN pasa siempre).
 */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../../middleware/auth.middleware';
import { requireModulo } from '../../middleware/modulo.middleware';
import { aLineaPago, aMovimiento, limpiarReferencia, validarConceptoId } from './consulta-satq.reglas';
import { crearClienteSatq } from './satq.cliente';
import type { ClienteSatq } from './consulta-satq.types';

interface CuerpoConsulta { referencia?: string; concepto_id?: number }
type Peticion = Request<Record<string, string>, object, CuerpoConsulta | undefined>;

const atender = (fn: (req: Peticion, res: Response) => Promise<void>) =>
  (req: Peticion, res: Response, next: NextFunction): void => { fn(req, res).catch(next); };

export function crearConsultaSatqRouter(satq: ClienteSatq = crearClienteSatq()): Router {
  const router = Router();
  router.use(authenticate, requireModulo('consulta_satq', 'Consulta SATQ'));

  router.post('/linea', atender(async (req, res) => {
    const referencia = limpiarReferencia(req.body?.referencia);
    res.json({ data: aLineaPago(referencia, await satq.conceptosPagados(referencia)) });
  }));

  router.post('/movimientos', atender(async (req, res) => {
    const filas = await satq.movimientos(validarConceptoId(req.body?.concepto_id));
    res.json({ data: filas.map(aMovimiento).sort((a, b) => a.fecha.localeCompare(b.fecha)) });
  }));

  return router;
}
