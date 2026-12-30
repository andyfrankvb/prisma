/**
 * Adjuntos de Tickets en la carpeta de SID (10.1.100.175)
 * File: src/modules/tickets/services/ticket-sid.archivos.ts
 *
 * SID guarda en `ticket_file.file_path` una ruta relativa a
 * `\\10.1.100.175\direccion_tics\SID` (por ejemplo
 * `archivos/TCK-2003-CamScanner 10-21-2026 16.16-1792617450.pdf` o
 * `PDF/bf/540ea4….PDF`), y el archivo vive en esa carpeta de la 175.
 *
 * Leer: se usa el montaje de la carpeta `SID` que ya tiene el Visor
 * (`/app/storage/visor_sid`, solo lectura en producción y en local).
 *
 * Escribir: los adjuntos nuevos van a `SID\archivos`, con el nombre al estilo
 * de SID, para que la aplicación de SID también los abra. Se usa un montaje
 * aparte, solo de esa subcarpeta y con escritura (`/app/storage/sid_archivos`),
 * para no quitarle el "solo lectura" al resto del acervo. Si ese montaje no
 * existe, no se aceptan adjuntos: es mejor avisar que guardarlos donde SID no
 * los vería.
 *
 * Variables (opcionales):
 *   · `SID_ARCHIVOS_RAIZ`: carpeta `SID` montada (lectura). Por omisión
 *     `<STORAGE_LOCAL_PATH>/visor_sid`.
 *   · `TICKETS_SID_ARCHIVOS_DIR`: carpeta `SID/archivos` montada con escritura.
 *     Por omisión `<STORAGE_LOCAL_PATH>/sid_archivos`.
 */
import fs from 'fs';
import path from 'path';
import { AppError } from '../../../utils/AppError';

/** Subcarpeta de SID donde su aplicación guarda los adjuntos de tickets. */
export const SUBCARPETA_SID = 'archivos';

function storageBase(): string {
  return process.env.STORAGE_LOCAL_PATH ?? path.join(process.cwd(), 'storage');
}

/** Carpeta `SID` de la 175, tal como está montada (lectura). */
export function raizArchivosSid(): string {
  return path.resolve(process.env.SID_ARCHIVOS_RAIZ?.trim() || path.join(storageBase(), 'visor_sid'));
}

/** Carpeta `SID/archivos` de la 175 montada con escritura. */
export function dirEscrituraSid(): string {
  return path.resolve(process.env.TICKETS_SID_ARCHIVOS_DIR?.trim() || path.join(storageBase(), 'sid_archivos'));
}

/**
 * Ruta absoluta de un adjunto de SID, sin salirse de la carpeta `SID`.
 * Devuelve null si la ruta es inválida (SID tiene algunas en "0") o sale de la raíz.
 */
export function rutaAbsolutaSid(filePath: string, raiz: string = raizArchivosSid()): string | null {
  const relativa = filePath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (!relativa || !relativa.includes('/')) return null;
  const absoluta = path.resolve(raiz, relativa);
  return absoluta.startsWith(raiz + path.sep) ? absoluta : null;
}

/** Nombre de descarga cuando SID no guardó `original_name` (como `basename($path)` en SID). */
export function nombreDesdeRutaSid(filePath: string): string {
  return path.posix.basename(filePath.trim().replace(/\\/g, '/')) || 'archivo';
}

/** Extensión sin punto, en minúsculas (lo que SID pone en `file_type`). */
export function extensionSid(filePath: string): string {
  return /\.([A-Za-z0-9]{1,8})$/.exec(filePath.trim())?.[1].toLowerCase() ?? '';
}

/** Tipo de contenido por extensión, para la descarga (SID usa `Storage::mimeType`). */
const MIME_POR_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png',
  tif: 'image/tiff', tiff: 'image/tiff', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
export function mimeDesdeRutaSid(filePath: string): string {
  return MIME_POR_EXTENSION[extensionSid(filePath)] ?? 'application/octet-stream';
}

/** Si se puede escribir en `SID/archivos` (el montaje existe y tiene permiso). */
export function puedeEscribirEnSid(dir: string = dirEscrituraSid()): boolean {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/** Avisa antes de crear o editar si hay adjuntos pero no dónde guardarlos. */
export function exigirEscrituraSiHayAdjuntos(archivos: Express.Multer.File[]): void {
  if (archivos.length > 0 && !puedeEscribirEnSid()) {
    throw new AppError(
      'Por ahora no se pueden adjuntar archivos: falta conectar PRISMA a la carpeta de adjuntos de SID (\\\\10.1.100.175\\direccion_tics\\SID\\archivos). El ticket se puede guardar sin adjuntos.',
      503,
    );
  }
}

/**
 * Nombre al estilo de SID: `TCK-<nu_ticket>-<nombre original>-<segundos unix>.<ext>`
 * (ej. `TCK-2003-CamScanner 10-21-2026 16.16-1792617450.pdf`). Quita del nombre
 * lo que no se permite en una carpeta de Windows.
 */
export function nombreArchivoSid(nuTicket: number, nombreOriginal: string, segundos: number): string {
  // Primero se quitan los caracteres prohibidos (incluidas "/" y "\"), para que
  // un nombre como "oficio 12/2026.pdf" no se tome como carpeta.
  const limpio = nombreOriginal.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
  // Extensión propia (no path.extname): ".pdf" a secas debe contar como extensión.
  const extOriginal = /\.[A-Za-z0-9]{1,8}$/.exec(limpio)?.[0] ?? '';
  const ext = extOriginal.toLowerCase();
  const base = limpio.slice(0, limpio.length - extOriginal.length).trim().slice(0, 120) || 'archivo';
  return `TCK-${nuTicket}-${base}-${segundos}${ext}`;
}

/**
 * Guarda un adjunto en `SID/archivos` sin sobrescribir nada y devuelve la ruta
 * como la guarda SID (`archivos/<nombre>`) junto con la ruta absoluta, por si
 * hay que borrarlo si la transacción falla.
 */
export async function guardarEnSid(file: Express.Multer.File, nuTicket: number):
  Promise<{ filePath: string; absoluta: string }> {
  const dir = dirEscrituraSid();
  let segundos = Math.floor(Date.now() / 1000);
  for (let intento = 0; intento < 20; intento++, segundos++) {
    const nombre = nombreArchivoSid(nuTicket, file.originalname, segundos);
    const absoluta = path.join(dir, nombre);
    try {
      await fs.promises.writeFile(absoluta, file.buffer, { flag: 'wx' }); // 'wx': falla si ya existe
      return { filePath: `${SUBCARPETA_SID}/${nombre}`, absoluta };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw new AppError('No se pudo guardar el adjunto en la carpeta de SID.', 503);
      }
    }
  }
  throw new AppError('No se pudo guardar el adjunto en la carpeta de SID (nombre repetido).', 503);
}
