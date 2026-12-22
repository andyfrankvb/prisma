/**
 * API client: Visor de Documentos
 * File: src/frontend/services/visorApi.ts
 *
 * Se separa del `api.ts` general a propósito: este módulo tiene una
 * superficie inusualmente grande (tomos, fojas, imágenes, dictámenes,
 * transcripciones, merge de rango) y agregarla al único `api.ts` de 1900+
 * líneas lo haría todavía más difícil de navegar.
 */
import type {
  VisorDelegacion, VisorSeccion, VisorTomo, VisorFoja, VisorFojaDetalle,
  VersionDigitalizacion, VisorDictamenVersion, VisorDictamenHistorial, VisorMisPermisos,
  VisorTranscripcion, VisorInscripcion,
  VisorLibroResumen, VisorInscripcionConTomo, VisorCampania,
  VisorResultadoTexto,
} from '../types';

const BASE = (import.meta.env.VITE_API_URL ?? '/api/v1') + '/visor-documentos';

function authHeaders(): HeadersInit {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (res.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    throw new Error(body?.message ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

async function handleBlobResponse(res: Response): Promise<Blob> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.message ?? `HTTP ${res.status}`);
  }
  return res.blob();
}

// ── Catálogos ─────────────────────────────────────────────────────────────────

export async function getDelegaciones(): Promise<VisorDelegacion[]> {
  const res = await fetch(`${BASE}/catalogos/delegaciones`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorDelegacion[] }>(res);
  return body.data;
}

export async function getSecciones(): Promise<VisorSeccion[]> {
  const res = await fetch(`${BASE}/catalogos/secciones`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorSeccion[] }>(res);
  return body.data;
}

// ── Tomos / fojas ─────────────────────────────────────────────────────────────

export async function getTomos(delegacionId: number, seccionId: number): Promise<VisorTomo[]> {
  const qs = new URLSearchParams({ delegacion_id: String(delegacionId), seccion_id: String(seccionId) });
  const res = await fetch(`${BASE}/tomos?${qs}`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorTomo[] }>(res);
  return body.data;
}

export async function buscarTomo(delegacionId: number, seccionId: number, numeroRomano: string): Promise<VisorTomo> {
  const qs = new URLSearchParams({
    delegacion_id: String(delegacionId),
    seccion_id:    String(seccionId),
    numero_romano: numeroRomano,
  });
  const res = await fetch(`${BASE}/tomos/buscar?${qs}`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorTomo }>(res);
  return body.data;
}

/** Tabla "Libros Disponibles" — un renglón por tomo con fojas/inscripciones ya contadas. */
export interface FiltrosBusquedaTexto {
  texto:         string;
  delegacionId?: number;
  seccionId?:    number;
  campanias?:    string[];
  limit?:        number;
}

/**
 * Busca por el contenido de los documentos transcritos.
 *
 * Devuelve también cuántos hay transcritos de cuántos existen: sin ese dato,
 * no encontrar nada se confunde con que lo buscado no exista.
 */
export async function buscarEnTranscripciones(
  filtros: FiltrosBusquedaTexto,
): Promise<{ resultados: VisorResultadoTexto[]; transcritos: number; documentos: number }> {
  const qs = new URLSearchParams({ texto: filtros.texto });
  if (filtros.delegacionId) qs.set('delegacion_id', String(filtros.delegacionId));
  if (filtros.seccionId)    qs.set('seccion_id', String(filtros.seccionId));
  if (filtros.campanias?.length) qs.set('campanias', filtros.campanias.join(','));
  if (filtros.limit) qs.set('limit', String(filtros.limit));
  const res = await fetch(`${BASE}/transcripciones/buscar?${qs}`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorResultadoTexto[]; meta: { transcritos: number; documentos: number } }>(res);
  return { resultados: body.data, transcritos: body.meta?.transcritos ?? 0, documentos: body.meta?.documentos ?? 0 };
}

export async function getCampanias(): Promise<VisorCampania[]> {
  const res = await fetch(`${BASE}/catalogos/campanias`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorCampania[] }>(res);
  return body.data;
}

export async function getLibros(
  delegacionId: number,
  seccionId?: number,
  tomo?: string,
  /** Claves de campaña a las que acotar; vacío = todas. */
  campanias?: string[],
): Promise<VisorLibroResumen[]> {
  const qs = new URLSearchParams({ delegacion_id: String(delegacionId) });
  if (seccionId) qs.set('seccion_id', String(seccionId));
  if (tomo?.trim()) qs.set('tomo', tomo.trim());
  if (campanias?.length) qs.set('campanias', campanias.join(','));
  const res = await fetch(`${BASE}/libros?${qs}`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorLibroResumen[] }>(res);
  return body.data;
}

export async function getFojasDeTomo(tomoId: number): Promise<VisorFoja[]> {
  const res = await fetch(`${BASE}/tomos/${tomoId}/fojas`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorFoja[] }>(res);
  return body.data;
}

export async function getFoja(fojaId: number): Promise<VisorFojaDetalle> {
  const res = await fetch(`${BASE}/fojas/${fojaId}`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorFojaDetalle }>(res);
  return body.data;
}

/** Descarga el documento como PDF (con o sin marca de agua según el rol) para mostrarlo en el visor. */
export async function getImagenFojaBlob(fojaId: number, version?: VersionDigitalizacion): Promise<Blob> {
  const qs = version ? `?${new URLSearchParams({ version })}` : '';
  const res = await fetch(`${BASE}/fojas/${fojaId}/imagen${qs}`, { headers: authHeaders() });
  return handleBlobResponse(res);
}

/** El documento de una foja y la campaña de la que salió. */
export interface DocumentoFoja {
  blob: Blob;
  /** Clave de la campaña que entregó el servidor (`V_PEM2023`, …), o null si no la informó. */
  versionServida: VersionDigitalizacion | null;
}

/**
 * Como `getImagenFojaBlob`, pero dice qué versión se entregó —sin pedir una,
 * el servidor elige el dictamen jurídico o la más reciente— y distingue "esa
 * foja no tiene esa versión" (null) de un error real (excepción). El visor lo
 * usa para conservar la campaña elegida al pasar de un documento a otro.
 */
export async function getDocumentoFoja(fojaId: number, version?: VersionDigitalizacion): Promise<DocumentoFoja | null> {
  const qs = version ? `?${new URLSearchParams({ version })}` : '';
  const res = await fetch(`${BASE}/fojas/${fojaId}/imagen${qs}`, { headers: authHeaders() });
  if (version && res.status === 404) return null;
  const blob = await handleBlobResponse(res);
  return { blob, versionServida: res.headers.get('X-Visor-Version-Servida') };
}

/** El archivo original de una foja: sin marca de agua y con su nombre. Requiere el permiso de descarga. */
export async function descargarArchivoFoja(
  fojaId: number, version?: VersionDigitalizacion,
): Promise<{ blob: Blob; nombre: string }> {
  const qs = version ? `?${new URLSearchParams({ version })}` : '';
  const res = await fetch(`${BASE}/fojas/${fojaId}/descarga${qs}`, { headers: authHeaders() });
  const blob = await handleBlobResponse(res);
  const nombre = res.headers.get('X-Visor-Archivo');
  return { blob, nombre: nombre ? decodeURIComponent(nombre) : `documento-${fojaId}.pdf` };
}

export async function mergeRangoPdf(tomoId: number, desde: number, hasta: number): Promise<Blob> {
  const res = await fetch(`${BASE}/tomos/${tomoId}/merge-rango`, {
    method:  'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body:    JSON.stringify({ desde, hasta }),
  });
  return handleBlobResponse(res);
}

// ── Inscripciones (modo de navegación paralelo al de tomo/página) ───────────

export async function buscarInscripcion(tomoId: number, numero: number): Promise<VisorInscripcion> {
  const res = await fetch(`${BASE}/tomos/${tomoId}/inscripciones/buscar?numero=${numero}`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorInscripcion }>(res);
  return body.data;
}

export interface FiltrosBusquedaInscripciones {
  delegacionId: number;
  seccionId?:   number;
  tomo?:        string;
  /** Un número ("0001") o un rango ("0001_0010") — mismo formato que SID. */
  inscripcion?: string;
  /** Claves de campaña a las que acotar; vacío = todas. */
  campanias?:   string[];
  limit?:       number;
}

/** Búsqueda amplia (tabla "Inscripciones Disponibles") — no requiere tomo preseleccionado. */
export async function buscarInscripciones(filtros: FiltrosBusquedaInscripciones): Promise<VisorInscripcionConTomo[]> {
  const qs = new URLSearchParams({ delegacion_id: String(filtros.delegacionId) });
  if (filtros.seccionId) qs.set('seccion_id', String(filtros.seccionId));
  if (filtros.tomo?.trim()) qs.set('tomo', filtros.tomo.trim());
  if (filtros.inscripcion?.trim()) qs.set('inscripcion', filtros.inscripcion.trim());
  if (filtros.campanias?.length) qs.set('campanias', filtros.campanias.join(','));
  if (filtros.limit) qs.set('limit', String(filtros.limit));
  const res = await fetch(`${BASE}/inscripciones/buscar?${qs}`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorInscripcionConTomo[] }>(res);
  return body.data;
}

// ── Curaduría (dictamen de versión) ──────────────────────────────────────────

export async function getDictamen(fojaId: number): Promise<VisorDictamenVersion | null> {
  const res = await fetch(`${BASE}/fojas/${fojaId}/dictamen`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorDictamenVersion | null }>(res);
  return body.data;
}

export async function guardarDictamen(
  fojaId: number,
  payload: { version_seleccionada: VersionDigitalizacion; justificacion_juridica: string },
): Promise<VisorDictamenVersion> {
  const res = await fetch(`${BASE}/fojas/${fojaId}/dictamen`, {
    method:  'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body:    JSON.stringify(payload),
  });
  const body = await handleResponse<{ data: VisorDictamenVersion }>(res);
  return body.data;
}

/** Todos los dictámenes emitidos para la foja, el más reciente primero. */
export async function getHistorialDictamen(fojaId: number): Promise<VisorDictamenHistorial[]> {
  const res = await fetch(`${BASE}/fojas/${fojaId}/dictamen/historial`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorDictamenHistorial[] }>(res);
  return body.data;
}

/** Qué puede hacer la persona en el Visor además de consultar. */
export async function getMisPermisosVisor(): Promise<VisorMisPermisos> {
  const res = await fetch(`${BASE}/mis-permisos`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorMisPermisos }>(res);
  return body.data;
}

// ── Transcripción ─────────────────────────────────────────────────────────────

/**
 * La transcripción del documento que se está viendo.
 *
 * Lleva la campaña porque cada digitalización tiene su propio texto reconocido:
 * dos escaneos del mismo acto registral no dan lo mismo, y de hecho en el
 * acervo se nota —el de PEMR 2025 reconoce palabras donde el anterior solo
 * devuelve ruido—. Sin versión, el servidor usa la que serviría el visor.
 */
export async function getTranscripcion(fojaId: number, version?: string): Promise<VisorTranscripcion | null> {
  const qs = version ? `?version=${encodeURIComponent(version)}` : '';
  const res = await fetch(`${BASE}/fojas/${fojaId}/transcripcion${qs}`, { headers: authHeaders() });
  const body = await handleResponse<{ data: VisorTranscripcion | null }>(res);
  return body.data;
}

export async function generarTranscripcionIA(fojaId: number, version?: string): Promise<VisorTranscripcion> {
  const qs = version ? `?version=${encodeURIComponent(version)}` : '';
  const res = await fetch(`${BASE}/fojas/${fojaId}/transcripcion${qs}`, {
    method:  'POST',
    headers: authHeaders(),
  });
  const body = await handleResponse<{ data: VisorTranscripcion }>(res);
  return body.data;
}

export async function actualizarTranscripcion(fojaId: number, texto: string, version?: string): Promise<VisorTranscripcion> {
  const qs = version ? `?version=${encodeURIComponent(version)}` : '';
  const res = await fetch(`${BASE}/fojas/${fojaId}/transcripcion${qs}`, {
    method:  'PUT',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body:    JSON.stringify({ texto_transcrito: texto }),
  });
  const body = await handleResponse<{ data: VisorTranscripcion }>(res);
  return body.data;
}
