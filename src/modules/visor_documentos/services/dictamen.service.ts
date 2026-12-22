/**
 * Service: Dictamen de versión (curaduría jurídica)
 * File: src/modules/visor_documentos/services/dictamen.service.ts
 *
 * Puerto de fojas-dictamen.service.ts (VISAR): upsert por `foja_id` — a lo
 * sumo un dictamen vigente por foja (la tabla lo garantiza con UNIQUE).
 *
 * Cada dictamen emitido se agrega además a `visor_dictamenes_historial`, con la
 * observación, el nombre de quien lo hizo y la fecha y hora. Corregir un
 * dictamen ya no borra quién había dictaminado antes ni por qué.
 */
import { db }       from '../../../db';
import { AppError } from '../../../utils/AppError';
import type {
  VisorDictamenVersion, VisorDictamenHistorial, CrearDictamenPayload,
} from '../visor.types';

/** Columnas del dictamen vigente, con el nombre de quien lo emitió. */
const COLUMNAS_VIGENTE = [
  'd.id', 'd.foja_id', 'd.version_seleccionada', 'd.justificacion_juridica',
  'd.usuario_id', 'd.fecha_dictamen',
  db.raw('coalesce(d.usuario_nombre, u.nombre) AS usuario_nombre'),
];

export async function obtenerDictamen(fojaId: number): Promise<VisorDictamenVersion | null> {
  const dictamen: VisorDictamenVersion | undefined = await db('visor_dictamenes_versiones_foja as d')
    .leftJoin('usuarios as u', 'u.id', 'd.usuario_id')
    .where('d.foja_id', fojaId)
    .first(COLUMNAS_VIGENTE);
  return dictamen ?? null;
}

/** Todos los dictámenes emitidos para la foja, el más reciente primero. */
export async function obtenerHistorial(fojaId: number): Promise<VisorDictamenHistorial[]> {
  return db('visor_dictamenes_historial')
    .where({ foja_id: fojaId })
    .orderBy([{ column: 'fecha_dictamen', order: 'desc' }, { column: 'id', order: 'desc' }])
    .select('id', 'foja_id', 'version_seleccionada', 'justificacion_juridica',
            'usuario_id', 'usuario_nombre', 'fecha_dictamen');
}

/** El dictamen se emite sobre documentos de Inscripciones, no sobre páginas de Libros. */
async function esDeInscripciones(fojaId: number): Promise<boolean> {
  const fila = await db('visor_inscripciones').where({ foja_id: fojaId }).first('foja_id');
  return Boolean(fila);
}

export async function guardarDictamen(
  fojaId: number,
  payload: CrearDictamenPayload,
  usuarioId: number,
): Promise<VisorDictamenVersion> {
  const foja = await db('visor_fojas').where({ id: fojaId }).first();
  if (!foja) throw new AppError('Foja no encontrada', 404);

  if (!await esDeInscripciones(fojaId)) {
    throw new AppError('El dictamen solo se emite sobre documentos de Inscripciones', 422);
  }

  const imagenVersion = await db('visor_imagenes_foja')
    .where({ foja_id: fojaId, version: payload.version_seleccionada })
    .whereNull('igual_a')
    .first();
  if (!imagenVersion) {
    throw new AppError(`La foja no tiene una imagen cargada para la versión ${payload.version_seleccionada}`, 422);
  }

  const usuario: { nombre: string } | undefined = await db('usuarios').where({ id: usuarioId }).first('nombre');
  if (!usuario) throw new AppError('Usuario no encontrado', 404);

  // Vigente e historial van juntos: no puede quedar uno sin el otro.
  return db.transaction(async (trx) => {
    const ahora = new Date();
    const datos = {
      version_seleccionada:   payload.version_seleccionada,
      justificacion_juridica: payload.justificacion_juridica,
      usuario_id:             usuarioId,
      usuario_nombre:         usuario.nombre,
      fecha_dictamen:         ahora,
    };

    const [dictamen] = await trx('visor_dictamenes_versiones_foja')
      .insert({ foja_id: fojaId, ...datos })
      .onConflict('foja_id')
      .merge(datos)
      .returning(['id', 'foja_id', 'version_seleccionada', 'justificacion_juridica',
                  'usuario_id', 'usuario_nombre', 'fecha_dictamen']);

    await trx('visor_dictamenes_historial').insert({ foja_id: fojaId, ...datos });

    return dictamen as VisorDictamenVersion;
  });
}
