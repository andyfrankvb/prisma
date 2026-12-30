/**
 * Mapeo de valores: Tickets en la base de SID
 * File: src/modules/tickets/services/ticket-sid.mapeo.ts
 *
 * SID guarda estado, urgencia y tipo como texto libre ("En Proceso",
 * "en proceso", "Urgente"…) y PRISMA usa catálogos en mayúsculas
 * (EN_PROCESO, URGENTE…). Al leer se traducen al catálogo de PRISMA; al
 * escribir se usa la forma más común en SID, para que la aplicación de SID
 * siga mostrando y filtrando bien lo que guarda PRISMA.
 *
 * Funciones puras, sin acceso a base: se prueban aparte.
 */
import {
  EstadoTicket, UrgenciaTicket, UrgenciaTicketHistorica, PrioridadTicketHistorica,
  ImpactoTicketHistorica, TipoTicket, CategoriaTicket, CATEGORIAS_TICKET,
  CambioCampoTicket, HistorialTicketEntry, ActorTicket,
} from '../dtos/ticket.dto';

const minusculas = (v: string | null | undefined): string => (v ?? '').trim().toLowerCase();

// ── Estado ───────────────────────────────────────────────────────────────────

/** Cómo se escribe cada estado en SID (la forma más usada en sus datos). */
export const ESTADO_A_SID: Record<EstadoTicket, string> = {
  NUEVO: 'Nuevo', EN_PROCESO: 'En Proceso', CERRADO: 'Cerrado',
};

const ESTADO_DESDE_SID: Record<string, EstadoTicket> = {
  'nuevo': 'NUEVO', 'en proceso': 'EN_PROCESO', 'en curso': 'EN_PROCESO', 'cerrado': 'CERRADO',
  // El servidor de SID también acepta estos, aunque su pantalla no los ofrece.
  'abierto': 'NUEVO', 'en espera': 'EN_PROCESO', 'resuelto': 'CERRADO',
};

/** Estado de SID → catálogo de PRISMA. Un valor desconocido cuenta como NUEVO. */
export function estadoDesdeSid(valor: string | null | undefined): EstadoTicket {
  return ESTADO_DESDE_SID[minusculas(valor)] ?? 'NUEVO';
}

/** Todas las formas (en minúsculas) con que SID guarda un estado de PRISMA, para filtrar. */
export function variantesSidDeEstado(estado: EstadoTicket): string[] {
  return Object.entries(ESTADO_DESDE_SID).filter(([, e]) => e === estado).map(([sid]) => sid);
}

// ── Urgencia, prioridad, impacto ─────────────────────────────────────────────

export const URGENCIA_A_SID: Record<UrgenciaTicket, string> = {
  URGENTE: 'Urgente', MEDIA: 'Media', BAJA: 'Baja',
};

const URGENCIA_DESDE_SID: Record<string, UrgenciaTicketHistorica> = {
  'media': 'MEDIA', 'mediana': 'MEDIA', 'urgente': 'URGENTE', 'muy urgente': 'MUY_URGENTE',
  'alta': 'ALTA', 'baja': 'BAJA', 'indefinida': 'INDEFINIDA',
};
const PRIORIDAD_DESDE_SID: Record<string, PrioridadTicketHistorica> = {
  'media': 'MEDIA', 'mediana': 'MEDIA', 'urgente': 'URGENTE', 'alta': 'ALTA', 'baja': 'BAJA',
};
const IMPACTO_DESDE_SID: Record<string, ImpactoTicketHistorica> = {
  'medio': 'MEDIO', 'muy alto': 'MUY_ALTO', 'alto': 'ALTO', 'bajo': 'BAJO',
};

export function urgenciaDesdeSid(valor: string | null | undefined): UrgenciaTicketHistorica {
  return URGENCIA_DESDE_SID[minusculas(valor)] ?? 'INDEFINIDA';
}
export function prioridadDesdeSid(valor: string | null | undefined): PrioridadTicketHistorica | null {
  return PRIORIDAD_DESDE_SID[minusculas(valor)] ?? null;
}
export function impactoDesdeSid(valor: string | null | undefined): ImpactoTicketHistorica | null {
  return IMPACTO_DESDE_SID[minusculas(valor)] ?? null;
}

// ── Tipo y categoría ─────────────────────────────────────────────────────────

export const TIPO_A_SID: Record<TipoTicket, string> = {
  APERTURA: 'Apertura de folio', MODIFICACION: 'Modificación de actos',
};
const TIPO_DESDE_SID: Record<string, TipoTicket> = {
  'apertura de folio': 'APERTURA', 'modificación de actos': 'MODIFICACION',
};
export function tipoDesdeSid(valor: string | null | undefined): TipoTicket | null {
  return TIPO_DESDE_SID[minusculas(valor)] ?? null;
}

const CLAVES_CATEGORIA = new Set<string>(CATEGORIAS_TICKET.map((c) => c.value));

/**
 * El catálogo es el de SID, con la misma clave al leer y al escribir. Los
 * tickets viejos traen otros valores ("Acuerdo", "1"…): van en `categoria_legacy`.
 */
export function categoriaDesdeSid(valor: string | null | undefined):
  { categoria: CategoriaTicket | null; categoria_legacy: string | null } {
  const texto = (valor ?? '').trim();
  if (!texto) return { categoria: null, categoria_legacy: null };
  if (CLAVES_CATEGORIA.has(texto)) return { categoria: texto as CategoriaTicket, categoria_legacy: null };
  return { categoria: null, categoria_legacy: texto };
}

// ── Folio ────────────────────────────────────────────────────────────────────

/** Folio de SID: año y mes (YYMM) y un consecutivo de al menos 3 dígitos que reinicia cada mes. */
export function armarTicketCode(yymm: string, consecutivo: number): string {
  return `${yymm}${String(consecutivo).padStart(3, '0')}`;
}

// ── Bitácora (change_log) ────────────────────────────────────────────────────

/** Quién hizo el cambio, con la forma que usa SID en `last_actor`. */
export interface ActorSid {
  id:         number;
  nombre:     string;
  email:      string | null;
  rol:        string | null;
  rol_id:     number | null;
  oficina:    string | null;
  oficina_id: number | null;
  /** Solo en lo que guarda PRISMA: el usuario de PRISMA que hizo el cambio. */
  prisma_usuario_id?: number;
}

/** Entrada de la bitácora tal como la escribe el trigger de SID. */
export interface EntradaBitacoraSid {
  at?:     string;
  action?: string;
  user?:   Partial<ActorSid> | null;
  diff?:   Record<string, { old?: unknown; new?: unknown }> | null;
}

const TRADUCTORES_DIFF: Record<string, (v: string) => string> = {
  estado:   (v) => estadoDesdeSid(v),
  urgencia: (v) => urgenciaDesdeSid(v),
  tipo:     (v) => tipoDesdeSid(v) ?? v,
};

/** Convierte la bitácora de SID a la de PRISMA, con los valores ya en el catálogo de PRISMA. */
/** Nombre a mostrar para un usuario que SID ya no tiene (tickets del sistema anterior). */
export function nombreUsuarioNoEnSid(id: number | null | undefined): string {
  return id ? `Usuario anterior a SID (id ${id})` : 'Sin usuario registrado';
}

/** Datos del ticket para completar entradas de bitácora que SID guardó sin usuario. */
export interface ContextoBitacoraSid {
  remitenteId?:     number | null;
  remitenteNombre?: string | null;
  /** Fecha real de creación del ticket (`created_at` / `fecha_aper`). */
  creado?:          string | null;
}

/**
 * Convierte la bitácora de SID a la de PRISMA, con los valores ya en el catálogo de PRISMA.
 *
 * Los tickets del sistema anterior (folios "T1-…") se cargaron a SID el
 * 10/09/2025: su entrada CREATE trae `user: {}` y la fecha de esa carga. Para
 * esas entradas se muestra al remitente (o que ya no existe en SID) y la fecha
 * real de creación del ticket, en vez de un nombre inventado.
 */
export function bitacoraDesdeSid(valor: unknown, ctx: ContextoBitacoraSid = {}): HistorialTicketEntry[] {
  if (!Array.isArray(valor)) return [];
  return (valor as EntradaBitacoraSid[]).map((e) => {
    const u = e.user ?? {};
    const action = String(e.action ?? 'UPDATE');
    const sinUsuario = !u.id && !u.nombre;
    const esCreacionAnterior = sinUsuario && action === 'CREATE';
    const nombre = !sinUsuario
      ? String(u.nombre ?? nombreUsuarioNoEnSid(Number(u.id)))
      : esCreacionAnterior
        ? (ctx.remitenteNombre || nombreUsuarioNoEnSid(ctx.remitenteId))
        : 'Sin usuario registrado en SID';
    const user: ActorTicket = {
      id:            Number(u.id ?? 0),
      nombre,
      email:         u.email ?? null,
      rol:           String(u.rol ?? ''),
      unidad_id:     Number(u.oficina_id ?? 0),
      unidad_nombre: u.oficina ?? null,
    };
    const diff: Record<string, CambioCampoTicket> = {};
    for (const [campo, cambio] of Object.entries(e.diff ?? {})) {
      const traducir = TRADUCTORES_DIFF[campo];
      const conv = (v: unknown) => (traducir && typeof v === 'string' ? traducir(v) : v ?? null);
      diff[campo] = { old: conv(cambio?.old), new: conv(cambio?.new) };
    }
    let at = String(e.at ?? '');
    if (esCreacionAnterior && ctx.creado && (!at || Date.parse(ctx.creado) < Date.parse(at))) at = ctx.creado;
    return { at, action, user, diff };
  });
}

// ── Búsqueda por persona ─────────────────────────────────────────────────────

/** Sin acentos ni mayúsculas, para comparar nombres. */
const sinAcentos = (texto: string): string => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Si un nombre corresponde a lo que se escribió en el buscador: deben estar
 * todas las palabras, en cualquier orden ("erika alba" encuentra a "ERIKA ROCIO
 * ALBA HERNÁNDEZ").
 */
export function nombreCoincide(nombre: string | null, busqueda: string): boolean {
  const palabras = sinAcentos(busqueda).split(/\s+/).filter(Boolean);
  if (!nombre || palabras.length === 0) return false;
  const limpio = sinAcentos(nombre);
  return palabras.every((p) => limpio.includes(p));
}
