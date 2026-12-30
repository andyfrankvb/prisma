/**
 * DTOs: Tickets
 * File: src/modules/tickets/dtos/ticket.dto.ts
 *
 * Migrado desde SID (backend/app/Models/Ticket.php, TicketFile.php y los
 * catálogos estáticos de backend/routes/api.php:/tickets/opciones/*).
 * Valores en MAYÚSCULAS con guion bajo — igual convención que el resto de
 * catálogos de PRISMA (estatus_oficio, estado_tarea), a diferencia de SID
 * que los guardaba en minúsculas.
 */

export type TipoTicket      = 'APERTURA' | 'MODIFICACION';
/** Los tres estados de la pantalla de SID; en su base no hay tickets con otro. */
export type EstadoTicket    = 'NUEVO' | 'EN_PROCESO' | 'CERRADO';
export type UrgenciaTicket  = 'URGENTE' | 'MEDIA' | 'BAJA';
export type PrioridadTicket = 'ALTA' | 'MEDIA' | 'BAJA';
export type ImpactoTicket   = 'ALTO' | 'MEDIO' | 'BAJO';
/** Las categorías que usa la pantalla de SID (sus `/tickets/opciones/categorias` nunca se usaron). */
export type CategoriaTicket = 'FOLIO' | 'ENTIDAD_RAIZ' | 'IMAGENES' | 'OTROS';

/**
 * Valores que solo tienen los tickets viejos de SID (captura libre desde 2011).
 * Se admiten al leer; un ticket nuevo nunca los recibe.
 */
export type UrgenciaTicketHistorica  = UrgenciaTicket | 'MUY_URGENTE' | 'ALTA' | 'INDEFINIDA';
export type PrioridadTicketHistorica = PrioridadTicket | 'URGENTE';
export type ImpactoTicketHistorica   = ImpactoTicket | 'MUY_ALTO';

export const TIPOS_TICKET: TipoTicket[] = ['APERTURA', 'MODIFICACION'];
export const ESTADOS_TICKET: EstadoTicket[] = ['NUEVO', 'EN_PROCESO', 'CERRADO'];
export const URGENCIAS_TICKET: UrgenciaTicket[] = ['URGENTE', 'MEDIA', 'BAJA'];
export const PRIORIDADES_TICKET: PrioridadTicket[] = ['ALTA', 'MEDIA', 'BAJA'];
export const IMPACTOS_TICKET: ImpactoTicket[] = ['ALTO', 'MEDIO', 'BAJO'];

/** Estados en los que se admite (y persiste) `solucion` — EN_PROCESO como avance, CERRADO como definitiva. */
export const ESTADOS_CON_SOLUCION: EstadoTicket[] = ['EN_PROCESO', 'CERRADO'];

export interface CategoriaTicketOpcion {
  value: CategoriaTicket;
  label: string;
}

export const CATEGORIAS_TICKET: CategoriaTicketOpcion[] = [
  { value: 'FOLIO',        label: 'Folio' },
  { value: 'ENTIDAD_RAIZ', label: 'Entidad Raíz' },
  { value: 'IMAGENES',     label: 'Imágenes' },
  { value: 'OTROS',        label: 'Otros' },
];

/** Extensiones/mimetypes admitidos para adjuntos — regla del backend legacy (Laravel `mimes:jpg,jpeg,png,pdf,doc,docx|max:5120`). */
export const ADJUNTO_MAX_BYTES = 5 * 1024 * 1024;
export const ADJUNTO_MIMES_PERMITIDOS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png':  'png',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};

export interface ActorTicket {
  id:            number;
  nombre:        string;
  email:         string | null;
  rol:           string;
  unidad_id:     number;
  unidad_nombre: string | null;
}

export interface CambioCampoTicket {
  old: unknown;
  new: unknown;
}

export interface HistorialTicketEntry {
  at:     string;
  action: string;
  user:   ActorTicket;
  diff:   Record<string, CambioCampoTicket>;
}

export interface AdjuntoTicket {
  id:             number;
  ticket_id:      number;
  file_path:      string;
  original_name:  string;
  file_size:      number;
  file_type:      string;
  created_at:     string;
}

/**
 * Un ticket tal como se lista. `remitente_unidad_*` es la oficina de SID de
 * quien lo abrió. `remitente_id`/`destinatario_id` son ids de PRISMA y salen en
 * null si esa persona no está vinculada; su nombre se muestra igual.
 */
export interface Ticket {
  id:                      number;
  ticket_code:             string;
  titulo:                  string;
  descripcion:             string;
  tipo:                    TipoTicket | null;
  estado:                  EstadoTicket;
  urgencia:                UrgenciaTicketHistorica;
  prioridad:               PrioridadTicketHistorica | null;
  impacto:                 ImpactoTicketHistorica | null;
  categoria:               CategoriaTicket | null;
  /** Categoría de un ticket viejo de SID que ya no está en el catálogo ("Acuerdo", "1"…). */
  categoria_legacy:        string | null;
  remitente_id:            number | null;
  remitente_nombre:        string;
  remitente_unidad_id:     number | null;
  remitente_unidad_nombre: string | null;
  destinatario_id:         number | null;
  destinatario_nombre:     string | null;
  solucion:                string | null;
  fecha_solucion:          string | null;
  last_action:             string | null;
  created_at:              string;
  updated_at:              string;
}

export interface TicketDetalle extends Ticket {
  change_log: HistorialTicketEntry[];
  archivos:   AdjuntoTicket[];
}

export interface FiltrosTicket {
  estado?:    EstadoTicket;
  categoria?: CategoriaTicket;
  /** Folio, título, descripción, o nombre del remitente o destinatario. */
  search?:    string;
  /** Solo los tickets dirigidos a quien consulta. */
  asignados_a_mi?: boolean;
  page?:      number;
  limit?:     number;
}

export interface CrearTicketPayload {
  titulo:          string;
  descripcion:     string;
  tipo:            TipoTicket;
  urgencia:        UrgenciaTicket;
  categoria:       CategoriaTicket;
  destinatario_id?: number | null;
}

export interface ActualizarTicketPayload {
  titulo?:          string;
  descripcion?:     string;
  tipo?:            TipoTicket;
  estado?:          EstadoTicket;
  urgencia?:        UrgenciaTicket;
  categoria?:       CategoriaTicket;
  destinatario_id?: number | null;
  solucion?:        string;
}

export interface TicketListResponse {
  data: Ticket[];
  meta: { total: number; page: number; limit: number; puede_gestionar: boolean; puede_enviar: boolean };
}

export interface TicketDetalleResponse {
  data: TicketDetalle;
}

export interface CrearTicketResponse {
  data:    TicketDetalle;
  message: string;
}
