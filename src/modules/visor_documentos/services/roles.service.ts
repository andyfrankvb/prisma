/**
 * Service: Roles del Visor de Documentos
 * File: src/modules/visor_documentos/services/roles.service.ts
 *
 * Mismo patrón que el resto de PRISMA: predicados inline por handler, no
 * middleware de rol (ver puedeEditarTicketSid en tickets/services/ticket-sid.permisos.ts).
 *
 * Mapeo desde los roles ADMIN/LECTURA/DESCARGA de VISAR a los roles reales
 * de PRISMA:
 *   - "admin-equivalente" (VISAR: ADMIN) → SUPERADMIN o DIRECTOR: ve la
 *     imagen sin marca de agua y puede curar/editar.
 *   - "puede curar" → admin-equivalente + JURIDICO/ENCARGADO (rol).
 *   - Ver detalles, generar transcripciones y generar dictámenes no van por
 *     rol: son permisos por persona en `usuario_modulos`, ver permisosDelVisor.
 *   - Cualquier otro rol con el módulo habilitado (usuario_modulos) puede
 *     ver, pero con marca de agua — igual que VISAR trataba a LECTURA/DESCARGA.
 */
import { db } from '../../../db';
import type { AuthUser } from '../../oficialia_partes/oficios.types';

/** SUPERADMIN o DIRECTOR: sin marca de agua, con derechos de edición. */
export function esAdminEquivalente(user: AuthUser): boolean {
  return user.rol === 'SUPERADMIN' || user.rol === 'DIRECTOR';
}

/** Quién puede emitir/editar el dictamen jurídico de versión. */
export function puedeCurar(user: AuthUser): boolean {
  return esAdminEquivalente(user) || user.rol === 'JURIDICO' || user.rol === 'ENCARGADO';
}

/** Permisos por persona que se conceden junto con el módulo Visor. */
export type PermisoDelVisor = 'ver_observaciones' | 'generar_transcripcion' | 'generar_dictamen' | 'filtrar_digitalizacion';

/**
 * Los tres permisos del Visor de esta persona, en una sola consulta.
 *
 *   - `ver_observaciones` — "Ver detalles": la transcripción, el dictamen y lo
 *     que reportó el proveedor ("fondo negro", "faltó actualizar las anotaciones
 *     marginales"…), que indica dónde el acervo digital no refleja el libro
 *     físico. Confidencial.
 *   - `generar_transcripcion` — generar con OCR y corregir transcripciones.
 *   - `generar_dictamen` — dictaminar en Inscripciones qué versión es la válida.
 *   - `filtrar_digitalizacion` — acotar las búsquedas a una campaña con la barra
 *     "Digitalizaciones". Independiente de los otros tres.
 *
 * Generar exige ver: si la fila trae un permiso de generar sin el de ver (la
 * base lo impide con un CHECK, pero no se confía en eso), no se concede.
 *
 * Los admin-equivalentes los tienen todos: configuran el módulo y responden
 * por el acervo. El filtrado ocurre en el servidor: lo que no se debe ver, no
 * se envía.
 */
export async function permisosDelVisor(user: AuthUser): Promise<Record<PermisoDelVisor, boolean>> {
  if (esAdminEquivalente(user)) {
    return { ver_observaciones: true, generar_transcripcion: true, generar_dictamen: true, filtrar_digitalizacion: true };
  }

  const fila: Partial<Record<PermisoDelVisor, boolean>> | undefined = await db('usuario_modulos as um')
    .join('modulos as m', 'm.id', 'um.modulo_id')
    .where({ 'um.usuario_id': user.id, 'm.clave': 'visor_documentos' })
    .first('um.ver_observaciones', 'um.generar_transcripcion', 'um.generar_dictamen', 'um.filtrar_digitalizacion');

  const ver = Boolean(fila?.ver_observaciones);
  return {
    ver_observaciones:     ver,
    generar_transcripcion: ver && Boolean(fila?.generar_transcripcion),
    generar_dictamen:      ver && Boolean(fila?.generar_dictamen),
    filtrar_digitalizacion: Boolean(fila?.filtrar_digitalizacion),
  };
}

/** "Ver detalles": transcripción, dictamen y observaciones del proveedor. */
export async function puedeVerObservaciones(user: AuthUser): Promise<boolean> {
  return (await permisosDelVisor(user)).ver_observaciones;
}

/** Generar con OCR y corregir transcripciones. */
export async function puedeGenerarTranscripcion(user: AuthUser): Promise<boolean> {
  return (await permisosDelVisor(user)).generar_transcripcion;
}

/** Dictaminar en Inscripciones qué versión de digitalización es la válida. */
export async function puedeGenerarDictamen(user: AuthUser): Promise<boolean> {
  return (await permisosDelVisor(user)).generar_dictamen;
}

/**
 * Qué parte del acervo puede revisar la persona, concedido en Administración.
 * `null` en una lista = sin restricción (todas). Una lista vacía = ninguna.
 */
export interface AlcanceDelVisor {
  delegaciones:   number[] | null;
  campanias:      string[] | null;
  puedeDescargar: boolean;
}

interface FilaAlcance {
  delegaciones_permitidas: number[] | null;
  campanias_permitidas:    string[] | null;
  puede_descargar:         boolean;
}

/** SUPERADMIN y DIRECTOR: todo. Los demás, lo que diga su fila del módulo. */
export async function alcanceDelVisor(user: AuthUser): Promise<AlcanceDelVisor> {
  if (esAdminEquivalente(user)) return { delegaciones: null, campanias: null, puedeDescargar: true };
  const fila: FilaAlcance | undefined = await db('usuario_modulos as um')
    .join('modulos as m', 'm.id', 'um.modulo_id')
    .where({ 'um.usuario_id': user.id, 'm.clave': 'visor_documentos' })
    .first('um.delegaciones_permitidas', 'um.campanias_permitidas', 'um.puede_descargar');
  return {
    delegaciones:   fila?.delegaciones_permitidas ?? null,
    campanias:      fila?.campanias_permitidas ?? null,
    puedeDescargar: Boolean(fila?.puede_descargar),
  };
}

/** ¿La lista permite este valor? `null` permite todo. */
export function permite<T>(lista: T[] | null, valor: T): boolean {
  return lista === null || lista.includes(valor);
}
