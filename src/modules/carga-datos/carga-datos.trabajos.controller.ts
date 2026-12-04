/**
 * Controller: Carga de Datos — trabajos en segundo plano
 * File: src/modules/carga-datos/carga-datos.trabajos.controller.ts
 *
 * Endpoints (aditivos; POST /carga-datos/satq-ingresos sigue igual)
 * ─────────────────────────────────────────────────────────────
 *  POST /carga-datos/satq-ingresos/trabajos    → sube el Excel y previsualiza en segundo plano (202)
 *  POST /carga-datos/trabajos/:id/confirmar    → guarda lo previsualizado, sin volver a subir el archivo (202)
 *  GET  /carga-datos/trabajos/:id              → estado y avance de un trabajo
 *
 * Ver satq-trabajos.service.ts para el porqué.
 */

import { Request, Response, NextFunction } from 'express';
import { promises as fs } from 'fs';
import { AppError } from '../../utils/AppError';
import { requireModuloCarga } from './carga-datos.controller';
import {
  confirmacionExistente,
  crearTrabajoSatq,
  limpiarArchivosViejos,
  obtenerTrabajo,
  trabajoPublico,
  TrabajoCargaInterno,
} from './satq-trabajos.service';

function idDeRuta(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new AppError('Número de trabajo inválido', 400);
  return id;
}

/** Solo quien subió el archivo (o SUPERADMIN) ve o confirma su trabajo. */
function exigirDueno(req: Request, trabajo: TrabajoCargaInterno): void {
  if (req.user?.rol === 'SUPERADMIN') return;
  if (trabajo.usuario_id !== req.user?.id) throw new AppError('Este trabajo de carga es de otro usuario', 403);
}

// ── POST /carga-datos/satq-ingresos/trabajos ─────────────────────

export async function postSatqTrabajo(req: Request, res: Response, next: NextFunction): Promise<void> {
  const file = req.file;
  try {
    await requireModuloCarga(req);
    if (!file) throw new AppError('Falta el archivo (campo "archivo")', 400);

    const trabajo = await crearTrabajoSatq({
      archivoRuta:   file.path,
      archivoNombre: file.originalname,
      usuarioId:     req.user?.id ?? null,
      dryRun:        true,
    });

    // De paso, se van los archivos de previsualizaciones que nadie confirmó.
    void limpiarArchivosViejos();

    res.status(202).json({ data: trabajoPublico(trabajo) });
  } catch (err) {
    if (file) await fs.rm(file.path, { force: true }).catch(() => undefined);
    next(err);
  }
}

// ── POST /carga-datos/trabajos/:id/confirmar ─────────────────────

export async function postConfirmarTrabajo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await requireModuloCarga(req);
    const origen = await obtenerTrabajo(idDeRuta(req));
    if (!origen) throw new AppError('No existe ese trabajo de carga', 404);
    exigirDueno(req, origen);

    if (!origen.dry_run) throw new AppError('Ese trabajo ya es una confirmación', 400);
    if (origen.estado !== 'terminado' || !origen.resumen) {
      throw new AppError('La previsualización todavía no termina o falló; no hay nada que confirmar', 409);
    }
    if (origen.resumen.filas_nuevas + origen.resumen.filas_actualizadas === 0) {
      throw new AppError('Este archivo ya está completamente reflejado — no hay nada que confirmar', 409);
    }

    // Doble clic o dos pestañas: se devuelve la confirmación que ya existe.
    const previa = await confirmacionExistente(origen.id);
    if (previa) {
      res.status(202).json({ data: trabajoPublico(previa) });
      return;
    }

    const archivoDisponible = origen.archivo_ruta
      ? await fs.stat(origen.archivo_ruta).then(() => true, () => false)
      : false;
    if (!origen.archivo_ruta || !archivoDisponible) {
      throw new AppError('El archivo ya no está en el servidor (pasaron más de 24 h o se reinició). Vuelve a subirlo.', 410);
    }

    const trabajo = await crearTrabajoSatq({
      archivoRuta:   origen.archivo_ruta,
      archivoNombre: origen.archivo_nombre,
      usuarioId:     req.user?.id ?? null,
      dryRun:        false,
      origenId:      origen.id,
    });
    res.status(202).json({ data: trabajoPublico(trabajo) });
  } catch (err) {
    next(err);
  }
}

// ── GET /carga-datos/trabajos/:id ────────────────────────────────

export async function getTrabajo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await requireModuloCarga(req);
    const trabajo = await obtenerTrabajo(idDeRuta(req));
    if (!trabajo) throw new AppError('No existe ese trabajo de carga', 404);
    exigirDueno(req, trabajo);
    res.json({ data: trabajoPublico(trabajo) });
  } catch (err) {
    next(err);
  }
}
