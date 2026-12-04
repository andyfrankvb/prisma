/**
 * Types: Folio de salida (Oficialía de Partes)
 * File: src/modules/oficialia_partes/folios_salida/folio-salida.types.ts
 *
 * Consecutivo del oficio de RESPUESTA (Analista Jurídico / Director Jurídico).
 * No confundir con `oficios.folio`, que es el número de control de ENTRADA
 * (ver oficios.controller.ts::crearOficio) y no tiene relación con este módulo.
 */

export type EstatusFolioSalida = 'RESERVADO' | 'ASIGNADO' | 'CANCELADO';

/**
 * Plantillas de formato. 'LEGACY' es exclusivo de los folios migrados de SID
 * cuyo rol de origen no se reconstruye con certeza (ver
 * db/migrate-folios-sid.mjs) — nunca se asigna a un folio nuevo.
 * RECURSOS_HUMANOS y DELEGACION solo se emiten desde el módulo Folios de
 * Oficios (folios sin oficio), igual que en SID.
 */
export type RolFormatoFolio = 'JURIDICO' | 'DIRECTOR_JURIDICO' | 'RECURSOS_HUMANOS' | 'DELEGACION' | 'LEGACY';

/** Los formatos con los que se puede emitir un folio nuevo. */
export type RolFormatoEmitible = Exclude<RolFormatoFolio, 'LEGACY'>;

export const ROLES_FORMATO_EMITIBLES: readonly RolFormatoEmitible[] = [
  'JURIDICO', 'DIRECTOR_JURIDICO', 'RECURSOS_HUMANOS', 'DELEGACION',
] as const;

export interface FolioSalidaDTO {
  id:                 number;
  oficio_id:          number | null;
  /** Solo en folios emitidos sin oficio (módulo Folios de Oficios) o migrados de SID. */
  destinatario:       string | null;
  dependencia_destino: string | null;
  /** Abreviatura de oficina con la que se armó (DRPPCOPB…), si el formato la lleva. */
  abreviatura:        string | null;
  consecutivo:        number;
  folio_formateado:   string;
  rol_formato:        RolFormatoFolio;
  anio:               number;
  mes_romano:         string;
  estatus:            EstatusFolioSalida;
  reservado_por_id:   number | null;
  reservado_por_nombre?: string | null;
  reservado_en:       string | null;
  asignado_por_id:    number | null;
  asignado_por_nombre?: string | null;
  asignado_en:        string | null;
  cancelado_por_id:   number | null;
  cancelado_en:       string | null;
  motivo_cancelacion: string | null;
  es_legacy:          boolean;
  origen_sid_tabla:   string | null;
  origen_sid_id:      number | null;
  creado_en:          string;
}

export interface ReservarFolioSalidaRequest {
  oficio_id:   number;
  rol_formato: Extract<RolFormatoFolio, 'JURIDICO' | 'DIRECTOR_JURIDICO'>;
}

export interface CancelarFolioSalidaRequest {
  motivo: string;
}

export type EventoHistorialFolio = 'RESERVADO' | 'ASIGNADO' | 'CANCELADO' | 'MIGRADO_SID';

export interface FolioSalidaHistorialDTO {
  id:               number;
  folio_salida_id:  number;
  oficio_id:        number | null;
  fecha_evento:     string;
  evento:           EventoHistorialFolio;
  usuario_id:       number | null;
  usuario_nombre?:  string | null;
  rol_usuario:      string | null;
  estado_oficio:    string | null;
  version_proyecto: number | null;
  hash_documento:   string | null;
}

/** Lo que puede hacer el usuario autenticado con el folio de un oficio concreto. */
export interface PermisosFolioSalida {
  puede_reservar:   boolean;
  puede_formalizar: boolean;
  puede_cancelar:   boolean;
}

// ── Módulo Folios de Oficios (folios sin oficio, como en SID) ───────────────

export interface GenerarFolioOficioRequest {
  destinatario: string;
  dependencia:  string;
}

export interface CancelarFolioOficioRequest {
  motivo: string;
}

/** Formato asignado a una persona, con lo que hace falta para mostrar cómo saldría su folio. */
/** De dónde sale el formato: la unidad de la persona o una asignación del administrador. */
export type OrigenFormatoFolio = 'unidad' | 'asignado';

export interface FormatoUsuarioDTO {
  usuario_id:      number;
  usuario_nombre:  string;
  usuario_login:   string;
  unidad_nombre:   string;
  /** catalogo_unidades.abreviatura_folio_salida de su unidad; null si no está definida. */
  abreviatura:     string | null;
  /** El formato con el que genera: el asignado o, si no tiene, el de su unidad. */
  rol_formato:     RolFormatoEmitible;
  /** El asignado a mano por el administrador; null = usa el de su unidad. */
  rol_asignado:    RolFormatoEmitible | null;
  origen_formato:  OrigenFormatoFolio;
  /** Ejemplo de cómo saldría su siguiente folio, o null si su formato no se puede armar. */
  ejemplo:         string | null;
  /** Por qué no puede generar, si no puede. */
  motivo_bloqueo:  string | null;
  tiene_modulo:    boolean;
}

export interface AsignarFormatoUsuarioRequest {
  /** null quita el formato: la persona ya no puede generar folios. */
  rol_formato: RolFormatoEmitible | null;
}

/** Lo que el módulo necesita saber de quien entra. */
export interface MiFormatoFolioDTO {
  rol_formato:    RolFormatoEmitible;
  origen_formato: OrigenFormatoFolio;
  abreviatura:    string | null;
  /** Cómo saldría el siguiente folio (con el consecutivo como ####). */
  ejemplo:        string | null;
  motivo_bloqueo: string | null;
  es_admin:       boolean;
}
