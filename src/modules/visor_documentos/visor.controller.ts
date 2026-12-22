/**
 * Controller: Visor de Documentos
 * File: src/modules/visor_documentos/visor.controller.ts
 *
 * Capa HTTP delgada — parsea/valida `Request`/`Response`, delega a los
 * servicios en ./services/*.ts. Mismo idioma que tickets.controller.ts:
 * envoltura `{ data }` / `{ data, meta }`, errores vía `AppError`.
 *
 * Endpoints
 * ─────────────────────────────────────────────────────────────
 *  GET  /catalogos/delegaciones
 *  GET  /catalogos/secciones
 *  GET  /tomos?delegacion_id=&seccion_id=
 *  GET  /tomos/buscar?delegacion_id=&seccion_id=&numero_romano=
 *  GET  /tomos/:id/fojas
 *  POST /tomos/:id/merge-rango           { desde, hasta } → PDF binario
 *  GET  /fojas/:id
 *  GET  /fojas/:id/imagen?version=        → WebP binario (marca de agua según rol)
 *  GET  /fojas/:id/descarga?version=      → archivo original, sin marca (permiso de descarga)
 *  GET  /fojas/:id/dictamen
 *  POST /fojas/:id/dictamen               (JURIDICO/ENCARGADO/DIRECTOR/SUPERADMIN)
 *  GET  /fojas/:id/transcripcion
 *  POST /fojas/:id/transcripcion          (genera con el motor OCR del proyecto)
 *  PUT  /fojas/:id/transcripcion
 */
import fs   from 'fs';
import path from 'path';
import { Request, Response, NextFunction } from 'express';
import { AppError } from '../../utils/AppError';
import { db }        from '../../db';
import { sqlDelegacionDeTomo } from './services/oficina-tomo';
import type { AuthUser } from '../oficialia_partes/oficios.types';
import * as catalogoService     from './services/catalogo.service';
import * as tomosService        from './services/tomos.service';
import * as fojasService        from './services/fojas.service';
import * as imagenService       from './services/imagen.service';
import * as campaniasService from './services/campanias.service';
import * as busquedaTextoService from './services/busqueda-texto.service';
import * as dictamenService     from './services/dictamen.service';
import * as transcripcionService from './services/transcripcion.service';
import * as mergeService        from './services/merge.service';
import * as inscripcionesService from './services/inscripciones.service';
import {
  alcanceDelVisor, esAdminEquivalente, permisosDelVisor, permite, puedeGenerarDictamen, puedeGenerarTranscripcion,
  puedeVerObservaciones,
} from './services/roles.service';
import type { AlcanceDelVisor } from './services/roles.service';
import type { VisorInscripcionConTomo, VisorImagenFoja, VisorMisPermisos } from './visor.types';

const MODULO_CLAVE = 'visor_documentos';

// ── Alcance por persona: oficinas y digitalizaciones ─────────────────────────
//
// Lo concede Administración persona por persona (no por rol, como el SID). Se
// aplica aquí, en el servidor, en cada búsqueda y cada documento: lo que la
// persona no puede revisar ni se lista ni se entrega.

/** Clave que no existe: acota una búsqueda a "ninguna digitalización". */
const NINGUNA_CAMPANIA = '__ninguna__';

function requireDelegacion(alcance: AlcanceDelVisor, delegacionId: number): void {
  if (!permite(alcance.delegaciones, delegacionId)) {
    throw new AppError('No tienes permiso para revisar esa oficina en el Visor', 403);
  }
}

async function requireTomoPermitido(alcance: AlcanceDelVisor, tomoId: number): Promise<void> {
  if (alcance.delegaciones === null) return;
  const tomo: { delegacion_id: number } | undefined = await db('visor_tomos as t')
    .where('t.id', tomoId)
    .first(db.raw(`${sqlDelegacionDeTomo('t')} AS delegacion_id`));
  if (!tomo) throw new AppError('Tomo no encontrado', 404);
  requireDelegacion(alcance, tomo.delegacion_id);
}

async function requireFojaPermitida(alcance: AlcanceDelVisor, fojaId: number): Promise<void> {
  if (alcance.delegaciones === null) return;
  const fila: { delegacion_id: number } | undefined = await db('visor_fojas as f')
    .join('visor_tomos as t', 't.id', 'f.tomo_id')
    .where('f.id', fojaId)
    .first(db.raw(`${sqlDelegacionDeTomo('t')} AS delegacion_id`));
  if (!fila) throw new AppError('Foja no encontrada', 404);
  requireDelegacion(alcance, fila.delegacion_id);
}

/**
 * Digitalizaciones con las que se busca: las que eligió en la barra (si tiene
 * "Filtrar por digitalización"), recortadas a las que tiene permitidas.
 * `undefined` = sin acotar.
 */
function campaniasDeBusqueda(filtro: string[] | undefined, alcance: AlcanceDelVisor): string[] | undefined {
  if (alcance.campanias === null) return filtro;
  const permitidas = filtro ? filtro.filter((c) => alcance.campanias?.includes(c)) : alcance.campanias;
  return permitidas.length ? permitidas : [NINGUNA_CAMPANIA];
}

/**
 * Versión de la foja sobre la que se trabaja (transcripción, dictamen): la
 * pedida si está permitida, o la que el visor serviría entre las permitidas.
 */
async function versionPermitida(fojaId: number, pedida: string | undefined, alcance: AlcanceDelVisor): Promise<string | undefined> {
  if (alcance.campanias === null) return pedida;
  return (await imagenService.resolverImagenFoja(fojaId, pedida, alcance.campanias)).version;
}

/**
 * `campanias=V_SID,V_PEMR2025`: a cuáles digitalizaciones acotar la búsqueda.
 * Solo con el permiso "Filtrar por digitalización"; sin él se ignora y la
 * búsqueda incluye todas.
 */
async function campaniasDelFiltro(req: Request, user: AuthUser): Promise<string[] | undefined> {
  if (typeof req.query.campanias !== 'string') return undefined;
  if (!(await permisosDelVisor(user)).filtrar_digitalizacion) return undefined;
  const lista = req.query.campanias.split(',').map((c) => c.trim()).filter(Boolean);
  return lista.length ? lista : undefined;
}

/** La transcripción y el dictamen son parte de "Ver detalles": sin el permiso, no se envían. */
async function requireVerDetalles(user: AuthUser): Promise<void> {
  if (!await puedeVerObservaciones(user)) {
    throw new AppError('No tienes el permiso para ver los detalles de los documentos del Visor', 403);
  }
}

function requireUser(req: Request): AuthUser {
  if (!req.user) throw new AppError('No autenticado', 401);
  return req.user;
}

/** Defensa en profundidad: /usuarios/mis-modulos ya filtra esto en el picker, se re-verifica aquí. */
async function requireModuloVisor(user: AuthUser): Promise<void> {
  if (user.rol === 'SUPERADMIN') return;
  const row = await db('usuario_modulos as um')
    .join('modulos as m', 'm.id', 'um.modulo_id')
    .where('um.usuario_id', user.id)
    .andWhere('m.clave', MODULO_CLAVE)
    .andWhere('m.activo', true)
    .first();
  if (!row) throw new AppError('Acceso restringido: "Visor de Documentos" no habilitado', 403);
}

function idDeParam(req: Request, nombre: string): number {
  const id = parseInt(req.params[nombre], 10);
  if (!Number.isInteger(id)) throw new AppError(`Id inválido: ${nombre}`, 400);
  return id;
}

function ipDeRequest(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  return typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : (req.ip || req.socket.remoteAddress || '0.0.0.0');
}

// ── Catálogos ─────────────────────────────────────────────────────────────────

export async function listarDelegaciones(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const alcance = await alcanceDelVisor(user);
    const delegaciones = await catalogoService.listarDelegaciones();
    res.json({ data: delegaciones.filter((d) => permite(alcance.delegaciones, d.id)) });
  } catch (err) { next(err); }
}

export async function listarSecciones(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    res.json({ data: await catalogoService.listarSecciones() });
  } catch (err) { next(err); }
}

// ── Tomos ─────────────────────────────────────────────────────────────────────

function enteroRequerido(valor: unknown, campo: string): number {
  const n = Number(valor);
  if (!Number.isInteger(n)) throw new AppError(`${campo} es obligatorio y debe ser un entero`, 422);
  return n;
}

export async function listarTomos(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const delegacionId = enteroRequerido(req.query.delegacion_id, 'delegacion_id');
    const seccionId     = enteroRequerido(req.query.seccion_id, 'seccion_id');
    requireDelegacion(await alcanceDelVisor(user), delegacionId);
    res.json({ data: await tomosService.listarTomos(delegacionId, seccionId) });
  } catch (err) { next(err); }
}

export async function buscarTomo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const delegacionId = enteroRequerido(req.query.delegacion_id, 'delegacion_id');
    const seccionId     = enteroRequerido(req.query.seccion_id, 'seccion_id');
    const numeroRomano  = typeof req.query.numero_romano === 'string' ? req.query.numero_romano.trim() : '';
    if (!numeroRomano) throw new AppError('numero_romano es obligatorio', 422);
    requireDelegacion(await alcanceDelVisor(user), delegacionId);
    const data = await tomosService.buscarTomo(delegacionId, seccionId, numeroRomano);
    res.json({ data });
  } catch (err) { next(err); }
}

export async function listarFojasDeTomo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const tomoId = idDeParam(req, 'id');
    await requireTomoPermitido(await alcanceDelVisor(user), tomoId);
    res.json({ data: await tomosService.listarFojasDeTomo(tomoId) });
  } catch (err) { next(err); }
}

/** Tabla "Libros Disponibles" — equivalente a LibrosService.obtenerLibrosConParametros de SID. */
/** GET /visor-documentos/catalogos/campanias — las digitalizaciones registradas. */
/**
 * Quita las observaciones del proveedor cuando quien consulta no tiene permiso.
 *
 * Se recorta aquí, al salir, y no en la pantalla: es información confidencial
 * —señala qué documentos no reflejan el libro físico— y lo que no se debe ver
 * no se envía. Ocultarlo con CSS dejaría el dato al alcance de cualquiera que
 * abra las herramientas del navegador.
 *
 * Se vacían a nulo en vez de omitir las claves para que la pantalla no tenga
 * que distinguir "no hay observación" de "no la puedes ver": en ambos casos no
 * hay nada que mostrar.
 */
function inscripcionesSinObservaciones(filas: VisorInscripcionConTomo[]): VisorInscripcionConTomo[] {
  return filas.map((f) => ({
    ...f,
    estatus:       null,
    observaciones: null,
    digitalizaciones: (f.digitalizaciones ?? []).map((d) => ({ ...d, estatus: null, observaciones: null })),
  }));
}

function imagenesSinObservaciones(filas: VisorImagenFoja[]): VisorImagenFoja[] {
  return filas.map((f) => ({ ...f, estatus: null, observaciones: null }));
}

/**
 * Campaña pedida en la petición, si viene y está registrada.
 *
 * Nula cuando no se indica: entonces el servicio usa la que serviría el visor
 * —la dictaminada, o la más reciente—, de modo que transcribir y leer caen
 * sobre el documento que la persona tiene enfrente.
 */
async function campaniaDeLaPeticion(valor: unknown): Promise<string | undefined> {
  if (typeof valor !== 'string' || !valor.trim()) return undefined;
  return await campaniasService.existeCampania(valor) ? valor : undefined;
}

/**
 * GET /visor-documentos/transcripciones/buscar — buscar por el contenido.
 *
 * Sirve igual para inscripciones y libros: lo que se busca es el texto de la
 * foja, y una foja puede ser cualquiera de las dos.
 */
export async function buscarEnTranscripciones(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);

    // Buscar por contenido muestra fragmentos de la transcripción.
    await requireVerDetalles(user);

    const texto = typeof req.query.texto === 'string' ? req.query.texto : '';
    if (!texto.trim()) throw new AppError('Escribe qué quieres buscar', 422);

    const delegacionId = req.query.delegacion_id !== undefined
      ? enteroRequerido(req.query.delegacion_id, 'delegacion_id') : undefined;
    const seccionId = req.query.seccion_id !== undefined
      ? enteroRequerido(req.query.seccion_id, 'seccion_id') : undefined;
    const alcance = await alcanceDelVisor(user);
    if (delegacionId !== undefined) requireDelegacion(alcance, delegacionId);
    const campanias = campaniasDeBusqueda(await campaniasDelFiltro(req, user), alcance);
    const delegaciones = delegacionId === undefined && alcance.delegaciones !== null ? alcance.delegaciones : undefined;
    const limit = req.query.limit !== undefined
      ? Math.min(200, enteroRequerido(req.query.limit, 'limit')) : 50;

    const [resultados, cobertura] = await Promise.all([
      busquedaTextoService.buscarEnTranscripciones({ texto, delegacionId, delegaciones, seccionId, campanias, limit }),
      busquedaTextoService.coberturaTranscripciones(),
    ]);

    res.json({ data: resultados, meta: cobertura });
  } catch (err) { next(err); }
}

export async function listarCampanias(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const alcance = await alcanceDelVisor(user);
    const campanias = await campaniasService.listarCampanias();
    res.json({ data: campanias.filter((c) => permite(alcance.campanias, c.clave)) });
  } catch (err) { next(err); }
}

export async function listarLibros(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const delegacionId = enteroRequerido(req.query.delegacion_id, 'delegacion_id');
    const seccionId     = req.query.seccion_id !== undefined ? enteroRequerido(req.query.seccion_id, 'seccion_id') : undefined;
    const tomoQuery      = typeof req.query.tomo === 'string' ? req.query.tomo : undefined;
    const alcance = await alcanceDelVisor(user);
    requireDelegacion(alcance, delegacionId);
    const campanias = campaniasDeBusqueda(await campaniasDelFiltro(req, user), alcance);
    const librosTodos = await tomosService.listarLibros(delegacionId, seccionId, tomoQuery, campanias);
    // De cada libro solo se informan las digitalizaciones que puede ver.
    const libros = alcance.campanias === null ? librosTodos : librosTodos.map((l) => ({
      ...l,
      campanias:         l.campanias.filter((c) => permite(alcance.campanias, c.clave)),
      notas_sin_archivo: (l.notas_sin_archivo ?? []).filter((n) => permite(alcance.campanias, n.clave)),
    }));
    // El dictamen del proveedor lleva el mismo permiso que las observaciones:
    // sin él se sabe que no hay páginas, pero no lo que dijo el proveedor.
    const puedeVerlas = await puedeVerObservaciones(user);
    res.json({
      data: puedeVerlas ? libros : libros.map((l) => ({
        ...l,
        notas_sin_archivo: (l.notas_sin_archivo ?? []).map((n) => ({ ...n, estatus: null, observaciones: null })),
      })),
    });
  } catch (err) { next(err); }
}

export async function mergeRango(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const tomoId = idDeParam(req, 'id');
    const desde  = enteroRequerido(req.body.desde, 'desde');
    const hasta  = enteroRequerido(req.body.hasta, 'hasta');

    const alcance = await alcanceDelVisor(user);
    if (!alcance.puedeDescargar) throw new AppError('No tienes el permiso para descargar documentos del Visor', 403);
    await requireTomoPermitido(alcance, tomoId);
    const buffer = await mergeService.mergeRangoPdf(tomoId, desde, hasta, alcance.campanias);
    res.set({
      'Content-Type':        'application/pdf',
      'Content-Length':      buffer.length.toString(),
      'Content-Disposition': `attachment; filename="tomo-${tomoId}-${desde}-${hasta}.pdf"`,
    });
    res.send(buffer);
  } catch (err) { next(err); }
}

// ── Inscripciones (modo de navegación paralelo al de tomo/página) ──────────────

export async function listarInscripcionesDeTomo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const tomoId = idDeParam(req, 'id');
    await requireTomoPermitido(await alcanceDelVisor(user), tomoId);
    res.json({ data: await inscripcionesService.listarInscripcionesDeTomo(tomoId) });
  } catch (err) { next(err); }
}

export async function buscarInscripcion(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const tomoId = idDeParam(req, 'id');
    const numero = enteroRequerido(req.query.numero, 'numero');
    await requireTomoPermitido(await alcanceDelVisor(user), tomoId);
    const data = await inscripcionesService.buscarInscripcion(tomoId, numero);
    if (!data) throw new AppError(`No existe la inscripción ${numero} en este tomo`, 404);
    res.json({ data });
  } catch (err) { next(err); }
}

/** Búsqueda amplia — equivalente a LibrosService.buscarInscripcionesSid de SID (no requiere tomo preseleccionado). */
export async function buscarInscripciones(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const delegacionId = enteroRequerido(req.query.delegacion_id, 'delegacion_id');
    const seccionId     = req.query.seccion_id !== undefined ? enteroRequerido(req.query.seccion_id, 'seccion_id') : undefined;
    const tomoQuery      = typeof req.query.tomo === 'string' ? req.query.tomo : undefined;
    const inscripcion    = typeof req.query.inscripcion === 'string' ? req.query.inscripcion : undefined;
    const limit = req.query.limit !== undefined ? Math.min(1000, enteroRequerido(req.query.limit, 'limit')) : 300;

    const alcance = await alcanceDelVisor(user);
    requireDelegacion(alcance, delegacionId);
    const campanias = campaniasDeBusqueda(await campaniasDelFiltro(req, user), alcance);

    const encontradas = await inscripcionesService.buscarInscripciones({
      delegacionId, seccionId, tomoQuery, inscripcion, campanias, limit,
    });
    const data = alcance.campanias === null ? encontradas : encontradas.map((f) => ({
      ...f,
      digitalizaciones: (f.digitalizaciones ?? []).filter((d) => permite(alcance.campanias, d.clave)),
    }));
    const puedeVerlas = await puedeVerObservaciones(user);
    res.json({ data: puedeVerlas ? data : inscripcionesSinObservaciones(data) });
  } catch (err) { next(err); }
}

// ── Fojas ─────────────────────────────────────────────────────────────────────

export async function obtenerFoja(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const fojaId = idDeParam(req, 'id');
    const alcance = await alcanceDelVisor(user);
    await requireFojaPermitida(alcance, fojaId);
    const foja = await fojasService.obtenerFoja(fojaId);
    const imagenes = (await fojasService.listarImagenesDeFoja(fojaId))
      .filter((i) => permite(alcance.campanias, i.version));
    const puedeVerlas = await puedeVerObservaciones(user);
    res.json({ data: { ...foja, imagenes: puedeVerlas ? imagenes : imagenesSinObservaciones(imagenes) } });
  } catch (err) { next(err); }
}

export async function obtenerImagen(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const fojaId = idDeParam(req, 'id');
    const alcance = await alcanceDelVisor(user);
    await requireFojaPermitida(alcance, fojaId);

    // Se valida contra el catálogo de campañas y no contra una lista en el
    // código: con la lista fija, pedir `V_PEMR2025` se rechazaba aquí y el
    // usuario nunca podía elegir una campaña real.
    const versionQuery = req.query.version;
    const version = typeof versionQuery === 'string' && await campaniasService.existeCampania(versionQuery)
      ? versionQuery
      : undefined;
    if (versionQuery !== undefined && !version) throw new AppError('Versión de digitalización inválida', 422);

    const resultado = await imagenService.obtenerImagenProcesada({
      fojaId,
      version,
      permitidas:     alcance.campanias,
      sinMarcaDeAgua: esAdminEquivalente(user),
      usuarioNombre:  user.nombre,
      usuarioEmail:   user.email,
      ipAddress:      ipDeRequest(req),
    });

    res.set({
      'Content-Type':             resultado.content_type,
      'Content-Length':           resultado.buffer.length.toString(),
      'Cache-Control':            'private, no-store',
      'X-Visor-Version-Servida':  resultado.version_servida,
    });
    res.send(resultado.buffer);
  } catch (err) { next(err); }
}

/**
 * Descarga el archivo original, tal como está guardado: sin marca de agua y con
 * la nomenclatura del acervo (`XLI-01-04-02_02-0149.pdf`). Solo para quien tiene "Descargar documentos"; al verlo en
 * pantalla la marca se mantiene (ver obtenerImagen).
 */
export async function descargarArchivo(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const fojaId = idDeParam(req, 'id');
    const alcance = await alcanceDelVisor(user);
    if (!alcance.puedeDescargar) throw new AppError('No tienes el permiso para descargar documentos del Visor', 403);
    await requireFojaPermitida(alcance, fojaId);

    const versionQuery = req.query.version;
    const version = typeof versionQuery === 'string' && await campaniasService.existeCampania(versionQuery)
      ? versionQuery
      : undefined;
    if (versionQuery !== undefined && !version) throw new AppError('Versión de digitalización inválida', 422);

    const { rutaAbsoluta } = await imagenService.resolverImagenFoja(fojaId, version, alcance.campanias);
    // Una inscripción se llama como dice "Archivo" en pantalla: el nombre
    // guardado a veces trae otro volumen. Una página de libro, como esté guardada.
    const asignacion = await inscripcionesService.asignacionDeFoja(fojaId);
    const nombre = asignacion
      ? `${asignacion}${path.extname(rutaAbsoluta).toLowerCase()}`
      : path.basename(rutaAbsoluta);
    const buffer = await fs.promises.readFile(rutaAbsoluta);
    res.attachment(nombre); // Content-Disposition y Content-Type según la extensión
    res.set({
      'Cache-Control':   'private, no-store',
      // Codificado: los encabezados no admiten acentos.
      'X-Visor-Archivo': encodeURIComponent(nombre),
    });
    res.send(buffer);
  } catch (err) { next(err); }
}

// ── Dictamen (curaduría) ─────────────────────────────────────────────────────

export async function obtenerDictamen(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    await requireVerDetalles(user);
    const fojaId = idDeParam(req, 'id');
    await requireFojaPermitida(await alcanceDelVisor(user), fojaId);
    res.json({ data: await dictamenService.obtenerDictamen(fojaId) });
  } catch (err) { next(err); }
}

/** Todos los dictámenes emitidos para la foja: observación, quién y cuándo. */
export async function obtenerHistorialDictamen(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    await requireVerDetalles(user);
    const fojaId = idDeParam(req, 'id');
    await requireFojaPermitida(await alcanceDelVisor(user), fojaId);
    res.json({ data: await dictamenService.obtenerHistorial(fojaId) });
  } catch (err) { next(err); }
}

/** Qué puede hacer la persona en el Visor además de consultar; la pantalla se ajusta con esto. */
export async function obtenerMisPermisos(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    const [permisos, alcance] = await Promise.all([permisosDelVisor(user), alcanceDelVisor(user)]);
    const data: VisorMisPermisos = { ...permisos, puede_descargar: alcance.puedeDescargar };
    res.json({ data });
  } catch (err) { next(err); }
}

function stringRequerido(valor: unknown, campo: string, maxLen: number): string {
  if (typeof valor !== 'string' || !valor.trim()) throw new AppError(`${campo} es obligatorio`, 422);
  const texto = valor.trim();
  if (texto.length > maxLen) throw new AppError(`${campo} no puede exceder ${maxLen} caracteres`, 422);
  return texto;
}

export async function guardarDictamen(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    if (!await puedeGenerarDictamen(user)) {
      throw new AppError('No tienes el permiso para generar dictámenes en el Visor', 403);
    }
    const fojaId = idDeParam(req, 'id');

    const versionQuery = req.body.version_seleccionada;
    if (!await campaniasService.existeCampania(versionQuery)) {
      throw new AppError('version_seleccionada inválida', 422);
    }
    const alcance = await alcanceDelVisor(user);
    await requireFojaPermitida(alcance, fojaId);
    if (!permite(alcance.campanias, versionQuery)) {
      throw new AppError('No tienes permiso para ver esa digitalización', 403);
    }

    const data = await dictamenService.guardarDictamen(
      fojaId,
      {
        version_seleccionada:   versionQuery,
        justificacion_juridica: stringRequerido(req.body.justificacion_juridica, 'justificacion_juridica', 4000),
      },
      user.id,
    );
    res.status(201).json({ data, message: 'Dictamen guardado correctamente' });
  } catch (err) { next(err); }
}

// ── Transcripción ─────────────────────────────────────────────────────────────

export async function obtenerTranscripcion(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    await requireVerDetalles(user);
    const fojaId = idDeParam(req, 'id');
    const alcance = await alcanceDelVisor(user);
    await requireFojaPermitida(alcance, fojaId);
    const version = await versionPermitida(fojaId, await campaniaDeLaPeticion(req.query.version), alcance);
    res.json({ data: await transcripcionService.obtenerTranscripcion(fojaId, version) });
  } catch (err) { next(err); }
}

export async function generarTranscripcion(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    if (!await puedeGenerarTranscripcion(user)) {
      throw new AppError('No tienes el permiso para generar transcripciones en el Visor', 403);
    }
    const fojaId = idDeParam(req, 'id');
    const alcance = await alcanceDelVisor(user);
    await requireFojaPermitida(alcance, fojaId);
    const version = await versionPermitida(fojaId, await campaniaDeLaPeticion(req.query.version ?? req.body?.version), alcance);
    const data = await transcripcionService.generarTranscripcionIA(fojaId, user.id, version);
    res.status(201).json({ data, message: 'Transcripción generada' });
  } catch (err) { next(err); }
}

export async function actualizarTranscripcion(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = requireUser(req);
    await requireModuloVisor(user);
    if (!await puedeGenerarTranscripcion(user)) {
      throw new AppError('No tienes el permiso para generar transcripciones en el Visor', 403);
    }
    const fojaId = idDeParam(req, 'id');
    const texto  = stringRequerido(req.body.texto_transcrito, 'texto_transcrito', 20_000);
    const alcance = await alcanceDelVisor(user);
    await requireFojaPermitida(alcance, fojaId);
    const version = await versionPermitida(fojaId, await campaniaDeLaPeticion(req.query.version ?? req.body?.version), alcance);
    const data = await transcripcionService.actualizarTranscripcion(fojaId, texto, user.id, version);
    res.json({ data, message: 'Transcripción actualizada' });
  } catch (err) { next(err); }
}
