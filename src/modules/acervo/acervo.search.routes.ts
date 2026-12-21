import { MemoriaAcervo } from './acervo.rendimiento';
import type { AcervoFolioDetalle } from './acervo.search.types';
import { flujoAcervo } from './acervo.flujo';
import { Router, Request, Response, NextFunction } from 'express';
import { AppError } from '../../utils/AppError';
import { logger } from '../../utils/logger';
import { AcervoSearchRepository } from './acervo.search.types';
import { crearManejadorCancelableAcervo } from './acervo.search.cancelacion';
import { leerAntecedente, leerDetalle, leerInmueble } from './acervo.search.validation';

function manejar<T>(action: (req: Request) => Promise<T>) {
  return async (req: Request, res: Response<T>, next: NextFunction): Promise<void> => {
    const flujo = flujoAcervo(req, res);
    try {
      const consulta = action(req);
      flujo.iniciar();
      flujo.terminar(await consulta);
    } catch (error) {
      if (error instanceof AppError) {
        if (!flujo.error(error)) next(error);
        return;
      }
      if (error instanceof Error) logger.error({ err: error, modulo: 'acervo' }, 'Falló la búsqueda de Acervo');
      const fallo = new AppError('No se pudo realizar la búsqueda en Acervo.', 503);
      if (!flujo.error(fallo)) next(fallo);
    } finally { flujo.detener(); }
  };
}

// Se monta dentro de crearRouterAcervo, después de su authenticate existente.
export function crearRouterBusquedasAcervo(repository: AcervoSearchRepository): Router {
  const router = Router();
  const detalles = new MemoriaAcervo();
  const manejarBusqueda = crearManejadorCancelableAcervo(router);
  router.get('/delegaciones', manejar(() => repository.delegaciones()));
  router.get('/antecedentes', manejarBusqueda((req, control) => repository.antecedentes(leerAntecedente(req.query), control)));
  router.get('/inmuebles', manejarBusqueda((req, control) => repository.inmuebles(leerInmueble(req.query), control)));
  router.get('/folios/:folioId', manejar(async req => {
    const input = leerDetalle(req.params.folioId, req.query);
    const clave = input.delegacionId + ':' + input.folioId;
    const previo = detalles.leer<AcervoFolioDetalle>(clave);
    if (previo) return previo;
    const result = await repository.detalle(input.folioId, input.delegacionId);
    if (!result) throw new AppError('No se encontró ese folio en la delegación seleccionada.', 404);
    detalles.guardar(clave, result, 60000);
    return result;
  }));
  return router;
}
