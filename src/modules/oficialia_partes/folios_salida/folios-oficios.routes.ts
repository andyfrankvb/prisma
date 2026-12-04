/**
 * Routes: Folios de Oficios (generador de números de oficio, migrado de SID)
 * File: src/modules/oficialia_partes/folios_salida/folios-oficios.routes.ts
 *
 * Montaje: app.use('/api/v1/folios-oficios', foliosOficiosRouter);
 *
 *  GET    /mi-formato               formato de quien entra y cómo saldría su folio
 *  GET    /                         mis folios (SUPERADMIN: ?todos=true para ver todos)
 *  POST   /                         generar folio { destinatario, dependencia }
 *  POST   /:id/cancelar             cancelar { motivo } — quien lo generó o SUPERADMIN
 *  GET    /dependencias             dependencias ya usadas, para sugerir
 *  GET    /formatos                 formato de cada persona (SUPERADMIN)
 *  PUT    /formatos/:usuarioId      asignar o quitar formato (SUPERADMIN)
 *
 * Todo exige el módulo `folios_oficios` asignado (SUPERADMIN pasa siempre).
 */
import { Router, Request, Response, NextFunction } from 'express';
import { authenticate } from '../../../middleware/auth.middleware';
import { requireModulo, requireSuperadmin } from '../../../middleware/modulo.middleware';
import { AppError } from '../../../utils/AppError';
import {
  asignarFormato,
  cancelarFolio,
  CLAVE_MODULO_FOLIOS,
  dependenciasSugeridas,
  esRolFormatoEmitible,
  generarFolio,
  limpiarTexto,
  listarFolios,
  listarFormatos,
  miFormato,
} from './folios-oficios.service';
import type { UsuarioAuth } from './folio-salida.service';

type Manejador = (req: Request, res: Response) => Promise<void>;
const atender = (fn: Manejador) => (req: Request, res: Response, next: NextFunction): void => {
  fn(req, res).catch(next);
};

function usuarioDe(req: Request): UsuarioAuth {
  const user = req.user;
  if (!user) throw new AppError('No autenticado', 401);
  return { id: user.id, rol: user.rol };
}

function enteroPositivo(v: unknown, nombre: string): number {
  const texto = typeof v === 'string' ? v : String(v ?? '');
  if (!/^\d{1,9}$/.test(texto) || Number(texto) < 1) throw new AppError(`${nombre} no es válido`, 400);
  return Number(texto);
}

function enteroOpcional(v: unknown, nombre: string): number | undefined {
  return v === undefined || v === '' ? undefined : enteroPositivo(v, nombre);
}

const router = Router();
router.use(authenticate);
router.use(requireModulo(CLAVE_MODULO_FOLIOS, 'Folios de Oficios'));

router.get('/mi-formato', atender(async (req, res) => {
  res.json({ data: await miFormato(usuarioDe(req)) });
}));

router.get('/dependencias', atender(async (_req, res) => {
  res.json({ data: await dependenciasSugeridas() });
}));

router.get('/', atender(async (req, res) => {
  const usuario = usuarioDe(req);
  const todos = req.query.todos === 'true';
  if (todos && usuario.rol !== 'SUPERADMIN') throw new AppError('Solo un administrador puede ver todos los folios', 403);
  const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
  res.json(await listarFolios({
    usuarioId: todos ? undefined : usuario.id,
    anio:      enteroOpcional(req.query.anio, 'El año'),
    search:    search || undefined,
    page:      enteroOpcional(req.query.page, 'La página'),
    limit:     enteroOpcional(req.query.limit, 'El tamaño de página'),
  }));
}));

router.post('/', atender(async (req, res) => {
  const destinatario = limpiarTexto(req.body?.destinatario, 'el destinatario');
  const dependencia  = limpiarTexto(req.body?.dependencia, 'la dependencia');
  const folio = await generarFolio({ destinatario, dependencia }, usuarioDe(req));
  res.status(201).json({ message: `Folio generado: ${folio.folio_formateado}`, data: folio });
}));

router.post('/:id/cancelar', atender(async (req, res) => {
  const motivo = limpiarTexto(req.body?.motivo, 'el motivo de cancelación');
  const folio = await cancelarFolio(enteroPositivo(req.params.id, 'El folio'), motivo, usuarioDe(req));
  res.json({ message: `Folio ${folio.folio_formateado} cancelado`, data: folio });
}));

router.get('/formatos', requireSuperadmin, atender(async (_req, res) => {
  res.json({ data: await listarFormatos() });
}));

router.put('/formatos/:usuarioId', requireSuperadmin, atender(async (req, res) => {
  const rol = req.body?.rol_formato ?? null;
  if (rol !== null && !esRolFormatoEmitible(rol)) {
    throw new AppError('rol_formato debe ser JURIDICO, DIRECTOR_JURIDICO, RECURSOS_HUMANOS, DELEGACION o null', 400);
  }
  const data = await asignarFormato(enteroPositivo(req.params.usuarioId, 'El usuario'), rol, usuarioDe(req));
  res.json({ message: 'Formato actualizado', data });
}));

export default router;
