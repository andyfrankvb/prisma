/**
 * Routes: Folios de Oficios
 * File: src/modules/folios_oficios/folios-oficios.routes.ts
 *
 * Montaje: app.use('/api/v1/folios-oficios', foliosOficiosRouter);
 *
 *  GET  /contexto       cuenta de SID, formato y alcance de quien entra
 *  GET  /dependencias   dependencias ya usadas, para sugerir
 *  GET  /               folios según el rol de SID (?busqueda&desde&hasta&solo_mios&page&limit)
 *  POST /               generar { destinatario, dependencia }
 *
 * Todo exige el módulo `folios_oficios` asignado (SUPERADMIN pasa siempre).
 */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../../middleware/auth.middleware';
import { requireModulo } from '../../middleware/modulo.middleware';
import { AppError } from '../../utils/AppError';
import type { AuthUser } from '../oficialia_partes/oficios.types';
import { fechaOpcional, limpiarTexto } from './folios-oficios.reglas';
import { contexto, dependenciasSugeridas, generarFolio, listarFolios } from './folios-oficios.service';

const atender = (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction): void => { fn(req, res).catch(next); };

function usuarioDe(req: Request): AuthUser {
  if (!req.user) throw new AppError('No autenticado', 401);
  return req.user;
}

function enteroOpcional(valor: unknown, campo: string): number | undefined {
  if (valor === undefined || valor === '') return undefined;
  if (typeof valor !== 'string' || !/^[1-9]\d{0,5}$/.test(valor)) throw new AppError(`${campo} no es válido`, 400);
  return Number(valor);
}

const router = Router();
router.use(authenticate, requireModulo('folios_oficios', 'Folios de Oficios'));

router.get('/contexto', atender(async (req, res) => {
  res.json({ data: await contexto(usuarioDe(req)) });
}));

router.get('/dependencias', atender(async (_req, res) => {
  res.json({ data: await dependenciasSugeridas() });
}));

router.get('/', atender(async (req, res) => {
  const { busqueda, desde, hasta, solo_mios, page, limit } = req.query;
  res.json(await listarFolios(usuarioDe(req), {
    busqueda: typeof busqueda === 'string' ? busqueda.trim().slice(0, 100) || undefined : undefined,
    desde:    fechaOpcional(desde, 'La fecha inicial'),
    hasta:    fechaOpcional(hasta, 'La fecha final'),
    soloMios: solo_mios === 'true',
    page:     enteroOpcional(page, 'La página'),
    limit:    enteroOpcional(limit, 'El tamaño de página'),
  }));
}));

router.post('/', atender(async (req, res) => {
  const cuerpo = (req.body ?? {}) as Record<string, unknown>;
  const folio = await generarFolio(usuarioDe(req), {
    destinatario: limpiarTexto(cuerpo.destinatario, 'el destinatario'),
    dependencia:  limpiarTexto(cuerpo.dependencia, 'la dependencia'),
  });
  res.status(201).json({ message: `Folio generado: ${folio.folio_generado}`, data: folio });
}));

export default router;
