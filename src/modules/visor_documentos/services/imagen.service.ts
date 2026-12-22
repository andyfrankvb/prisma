/**
 * Service: Documento de foja — resolución de versión + marca de agua
 * File: src/modules/visor_documentos/services/imagen.service.ts
 *
 * A diferencia de VISAR (que reencodeaba todo a WebP para un visor de
 * imagen por tiles), esto sirve el documento como PDF real — igual que
 * SID (LibrosService.mostrarImagen + ngx-extended-pdf-viewer en el
 * frontend): el usuario interactúa con el PDF de verdad (zoom, texto
 * seleccionable, su propio visor nativo), no con una imagen rasterizada.
 *
 * Prioridad de resolución de versión:
 *   1. `version` explícita (query param).
 *   2. La versión que indique el dictamen jurídico de la foja, si existe.
 *   3. Cascada automática: V3_VALIDADA > V2022_FALTANTE > V2009.
 *   4. La primera imagen disponible, si ninguna de las anteriores calza.
 *
 * Marca de agua: texto diagonal repetido con email/IP/fecha-hora, dibujado
 * directo sobre cada página del PDF con `pdf-lib` (no se rasteriza nada)
 * para quien no es admin-equivalente (ver roles.service.ts). Cuando la
 * imagen de origen no es PDF (jpg/png/tiff — caso de datos de prueba
 * sembrados como raster) se embebe primero en un PDF de una sola página,
 * mismo patrón que ya usan transcripcion.service.ts y merge.service.ts.
 */
import fs   from 'fs';
import path from 'path';
import sharp from 'sharp';
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import { db }       from '../../../db';
import { AppError } from '../../../utils/AppError';
import { VERSIONES_DIGITALIZACION } from '../visor.types';
import type { VersionDigitalizacion, ImagenProcesadaResult } from '../visor.types';

const STORAGE_BASE = process.env.STORAGE_LOCAL_PATH ?? path.join(process.cwd(), 'storage');
const PRIORIDAD_FALLBACK: VersionDigitalizacion[] = ['V3_VALIDADA', 'V2022_FALTANTE', 'V2009'];

interface ImagenRow {
  id:           number;
  foja_id:      number;
  version:      VersionDigitalizacion;
  ruta_storage: string;
  formato:      string;
}

export interface ImagenFojaResuelta {
  rutaAbsoluta: string;
  formato:      string;
  version:      VersionDigitalizacion;
}

/**
 * `permitidas`: las digitalizaciones que la persona puede ver (null = todas).
 * Pedir una que no puede es 403; sin pedir, se elige entre las que sí puede:
 * la dictaminada solo si está permitida, si no la más reciente permitida.
 *
 * Las que son copia exacta de otra digitalización (`igual_a`) no se ofrecen.
 */
async function buscarImagen(fojaId: number, version?: VersionDigitalizacion, permitidas: string[] | null = null): Promise<ImagenRow> {
  if (version && permitidas && !permitidas.includes(version)) {
    throw new AppError('No tienes permiso para ver esa digitalización', 403);
  }
  if (version) {
    const imagen = await db('visor_imagenes_foja').where({ foja_id: fojaId, version }).whereNull('igual_a').first();
    if (!imagen) throw new AppError(`No existe imagen para la foja ${fojaId} con versión ${version}`, 404);
    return imagen;
  }

  const dictamen = await db('visor_dictamenes_versiones_foja')
    .where({ foja_id: fojaId })
    .select('version_seleccionada')
    .first();

  if (dictamen && (!permitidas || permitidas.includes(dictamen.version_seleccionada))) {
    const imagenDictaminada = await db('visor_imagenes_foja')
      .where({ foja_id: fojaId, version: dictamen.version_seleccionada })
      .whereNull('igual_a')
      .first();
    if (imagenDictaminada) return imagenDictaminada;
  }

  // Sin dictamen, gana la campaña más reciente: `visor_campanias.orden` va de
  // la más antigua a la más nueva.
  //
  // Antes esto se resolvía con una lista escrita en el código, la de las tres
  // campañas del prototipo VISAR. Con el acervo real ninguna coincide, así que
  // la búsqueda fallaba en silencio y se devolvía la primera imagen que la base
  // entregara: para un documento con dos digitalizaciones, cuál se veía era
  // arbitrario. El orden ahora sale del catálogo.
  //
  // Las versiones que no estén en el catálogo quedan al final (NULLS LAST) en
  // vez de desaparecer, y entre ellas decide la lista heredada.
  const consulta = db('visor_imagenes_foja as i')
    .leftJoin('visor_campanias as c', 'c.clave', 'i.version')
    .where('i.foja_id', fojaId)
    .whereNull('i.igual_a')
    .select('i.*')
    .orderByRaw('c.orden DESC NULLS LAST, i.id DESC');
  if (permitidas) consulta.whereIn('i.version', permitidas);
  const imagenes: ImagenRow[] = await consulta;
  if (!imagenes.length) {
    if (permitidas) throw new AppError('Este documento no está en las digitalizaciones que tienes permitidas', 403);
    throw new AppError(`No existen imágenes registradas para la foja ${fojaId}`, 404);
  }

  const enCatalogo = await db('visor_campanias')
    .whereIn('clave', imagenes.map((i) => i.version))
    .pluck('clave');
  const masReciente = imagenes.find((img) => enCatalogo.includes(img.version));
  if (masReciente) return masReciente;

  for (const version_ of PRIORIDAD_FALLBACK) {
    const match = imagenes.find((img) => img.version === version_);
    if (match) return match;
  }
  return imagenes[0];
}

/** Resuelve `ruta_storage` (relativa, con o sin `/` inicial) a una ruta absoluta segura dentro de STORAGE_BASE. */
async function rutaAbsolutaSegura(rutaStorage: string): Promise<string> {
  const relativa = rutaStorage.startsWith('/') ? rutaStorage.slice(1) : rutaStorage;
  const absoluta = path.resolve(path.join(STORAGE_BASE, relativa));
  if (!absoluta.startsWith(path.resolve(STORAGE_BASE))) {
    throw new AppError('Ruta de imagen inválida', 500);
  }
  // Asíncrono: el acervo está en red y la versión síncrona detenía la API para
  // todos mientras respondía.
  try {
    await fs.promises.access(absoluta);
  } catch {
    throw new AppError('Archivo de imagen no encontrado en el servidor', 404);
  }
  return absoluta;
}

/** Carga el documento de la foja como PDFDocument — si ya es PDF, tal cual; si es raster, embebido en un PDF de una página. */
async function cargarComoPdf(rutaAbsoluta: string, formato: string): Promise<PDFDocument> {
  if (formato.toLowerCase() === 'pdf') {
    return PDFDocument.load(await fs.promises.readFile(rutaAbsoluta));
  }

  const pngBuffer = await sharp(rutaAbsoluta).png().toBuffer();
  const metadata  = await sharp(rutaAbsoluta).metadata();
  const width  = metadata.width  || 1200;
  const height = metadata.height || 1600;

  const pdfDoc = await PDFDocument.create();
  const pngImage = await pdfDoc.embedPng(pngBuffer);
  const pagina = pdfDoc.addPage([width, height]);
  pagina.drawImage(pngImage, { x: 0, y: 0, width, height });
  return pdfDoc;
}

/** Dibuja el texto de marca de agua repetido en diagonal directo sobre cada página — sin rasterizar nada. */
/**
 * Marca de agua: el nombre completo de quien consultó el documento, repetido
 * en diagonal sobre cada página. Solo el nombre, por decisión del área: sin
 * cuenta, IP ni fecha. Si la persona no tiene nombre registrado se usa su
 * cuenta, para que la hoja nunca salga sin marca.
 *
 * La IP se sigue recibiendo (la firma no cambia para no tocar a quien llama),
 * pero ya no se imprime.
 */
async function agregarMarcaDeAgua(
  pdfDoc: PDFDocument,
  usuario: { nombre: string; email: string },
  ip: string,
): Promise<void> {
  void ip;
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const texto = usuario.nombre?.trim() || usuario.email;

  for (const pagina of pdfDoc.getPages()) {
    const { width, height } = pagina.getSize();
    const fontSize = Math.max(10, Math.floor(width / 45));
    const spacingY = fontSize * 5;
    // Con solo el nombre el texto es corto: se deja aire entre repeticiones.
    const spacingX = (texto.length * 0.55 + 4) * fontSize;

    for (let y = -height; y < height * 2; y += spacingY) {
      for (let x = -width; x < width * 2; x += spacingX) {
        pagina.drawText(texto, {
          x, y, size: fontSize, font,
          color: rgb(0.5, 0.5, 0.5), opacity: 0.32,
          rotate: degrees(45),
        });
      }
    }
  }
}

export interface ObtenerImagenOptions {
  fojaId:        number;
  version?:      VersionDigitalizacion;
  /** Digitalizaciones que la persona puede ver; null = todas. */
  permitidas?:   string[] | null;
  sinMarcaDeAgua: boolean;
  usuarioNombre: string;
  usuarioEmail:  string;
  ipAddress:     string;
}

export async function obtenerImagenProcesada(opts: ObtenerImagenOptions): Promise<ImagenProcesadaResult> {
  const imagen = await buscarImagen(opts.fojaId, opts.version, opts.permitidas ?? null);
  const rutaAbsoluta = await rutaAbsolutaSegura(imagen.ruta_storage);

  const pdfDoc = await cargarComoPdf(rutaAbsoluta, imagen.formato);
  if (!opts.sinMarcaDeAgua) {
    await agregarMarcaDeAgua(pdfDoc, { nombre: opts.usuarioNombre, email: opts.usuarioEmail }, opts.ipAddress);
  }

  const buffer = Buffer.from(await pdfDoc.save());
  return { buffer, version_servida: imagen.version, content_type: 'application/pdf' };
}

/** Usado por transcripcion.service.ts y merge.service.ts: resuelve la imagen sin reencodear. */
export async function resolverImagenFoja(
  fojaId: number, version?: VersionDigitalizacion, permitidas: string[] | null = null,
): Promise<ImagenFojaResuelta> {
  const imagen = await buscarImagen(fojaId, version, permitidas);
  return {
    rutaAbsoluta: await rutaAbsolutaSegura(imagen.ruta_storage),
    formato:      imagen.formato,
    version:      imagen.version,
  };
}

export function esVersionValida(valor: unknown): valor is VersionDigitalizacion {
  return typeof valor === 'string' && (VERSIONES_DIGITALIZACION as readonly string[]).includes(valor);
}
