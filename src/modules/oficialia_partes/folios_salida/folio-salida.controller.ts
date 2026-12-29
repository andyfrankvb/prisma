/**
 * Controller: Folio de salida (Oficialía de Partes)
 * File: src/modules/oficialia_partes/folios_salida/folio-salida.controller.ts
 *
 *  GET  /oficios/:id/folio-salida   folio del oficio y si quien consulta puede generarlo
 *  POST /oficios/:id/folio-salida   generar { destinatario, dependencia }
 */
import { Request, Response, NextFunction } from 'express';
import { db }        from '../../../db';
import { AppError }  from '../../../utils/AppError';
import type { AuthUser } from '../oficios.types';
import { puedeAprobarOficio, resolverEncargadoDeOficio } from '../oficios.controller';
import { limpiarTexto } from '../../folios_oficios/folios-oficios.reglas';
import { estadoFolioSalida, generarFolioSalida } from './folio-salida.service';

interface OficioFolio { id: number; dirigido_a_id: number | null; folio_salida: string | null }

async function oficioDe(req: Request): Promise<OficioFolio> {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new AppError('El oficio no es válido', 400);
  const oficio = await db('oficios').where({ id })
    .first<OficioFolio | undefined>('id', 'dirigido_a_id', 'folio_salida');
  if (!oficio) throw new AppError('Oficio no encontrado', 404);
  return oficio;
}

/**
 * Quién puede generar el folio de un oficio: SUPERADMIN, quien lo aprueba, el
 * encargado de su área o quien lo tiene asignado — los mismos que ya podían
 * reservarlo o formalizarlo.
 */
async function puedeGenerar(user: AuthUser, oficio: OficioFolio): Promise<boolean> {
  if (user.rol === 'SUPERADMIN') return true;
  if (await puedeAprobarOficio(user, oficio.dirigido_a_id)) return true;
  if (await resolverEncargadoDeOficio(oficio.dirigido_a_id) === user.id) return true;
  if (!['JURIDICO', 'OPERATIVO', 'OFICIAL'].includes(user.rol)) return false;
  const asignacion = await db('asignaciones_juridicas')
    .where({ oficio_id: oficio.id, abogado_id: user.id }).first('id');
  return Boolean(asignacion);
}

export async function getFolioSalida(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user   = req.user!;
    const oficio = await oficioDe(req);
    res.json(await estadoFolioSalida(user, oficio.folio_salida, await puedeGenerar(user, oficio)));
  } catch (err) {
    next(err);
  }
}

export async function generarFolioSalidaHandler(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user   = req.user!;
    const oficio = await oficioDe(req);
    if (!(await puedeGenerar(user, oficio))) {
      throw new AppError('No estás autorizado para generar el folio de este oficio', 403);
    }
    const cuerpo = (req.body ?? {}) as Record<string, unknown>;
    const data = await generarFolioSalida(user, oficio.id, {
      destinatario: limpiarTexto(cuerpo.destinatario, 'el destinatario'),
      dependencia:  limpiarTexto(cuerpo.dependencia, 'la dependencia'),
    });
    res.status(201).json({ message: `Folio generado: ${data.folio_generado}`, data });
  } catch (err) {
    next(err);
  }
}
