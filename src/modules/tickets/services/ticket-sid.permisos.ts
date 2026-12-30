/**
 * Permisos de Tickets
 * File: src/modules/tickets/services/ticket-sid.permisos.ts
 *
 * En Administración → Módulos se conceden por persona: Enviar, Atender y qué
 * tickets ve (`PermisosTickets`). Lo que no se haya definido (null) lo decide
 * el rol de SID de la persona, igual que en la aplicación de SID:
 *
 *   · Ver (`TicketController@getTicketsByRol`):
 *       roles 2 y 5           → solo los que creó o le asignaron
 *       rol 3                 → los de su oficina (oficina del remitente) y los "T2"
 *       roles 1,6,7,8,11,15   → todos
 *       cualquier otro        → ninguno
 *   · Cambiar el estado / editar (`tickets.component.ts`, ROLES_PERMITIDOS):
 *       roles 1, 6, 11, 12, 15. SID solo lo revisa en pantalla; aquí se exige
 *       también en el servidor.
 *   · Destinatario (`tickets.component.ts`): solo usuarios con rol Mesa de
 *       control (11). Oficinas 2, 3 y 4 solo pueden dirigir a la oficina 1;
 *       los roles 1,6,7,8,11,12 eligen cualquier oficina; el resto, la suya.
 *
 * Quien no tuvo cuenta en SID vive solo en PRISMA (ver `sid-identidad.ts`) y no
 * tiene rol de SID: sin definir nada, envía y ve los suyos, y no atiende.
 *
 * El SUPERADMIN ve todos los tickets.
 */

export const ALCANCES_TICKETS = ['PROPIOS', 'OFICINA', 'TODOS'] as const;
export type AlcanceTickets = (typeof ALCANCES_TICKETS)[number];

/** Permisos concedidos en PRISMA a una persona. null = según su rol de SID, o lo predeterminado si no tuvo cuenta. */
export interface PermisosTickets {
  tickets_enviar:  boolean | null;
  tickets_atender: boolean | null;
  tickets_alcance: AlcanceTickets | null;
}

export const SIN_DEFINIR: PermisosTickets = { tickets_enviar: null, tickets_atender: null, tickets_alcance: null };

/** Rol "Mesa de control" de SID: los que reciben tickets si no se definió otra cosa. */
const ROL_SID_MESA_CONTROL = 11;

const ROLES_VEN_TODOS:        ReadonlySet<number> = new Set([1, 6, 7, 8, 11, 15]);
const ROLES_VEN_PROPIOS:      ReadonlySet<number> = new Set([2, 5]);
const ROL_VE_OFICINA = 3;
const ROLES_EDITAN:           ReadonlySet<number> = new Set([1, 6, 11, 12, 15]);
const ROLES_TODAS_OFICINAS:   ReadonlySet<number> = new Set([1, 6, 7, 8, 11, 12]);
const OFICINAS_FORZADAS_A_1:  ReadonlySet<number> = new Set([2, 3, 4]);
const OFICINA_CENTRAL = 1;

/** Qué tickets ve una persona. */
export type AlcanceTicketsSid =
  | { tipo: 'TODOS' }
  | { tipo: 'PROPIOS'; numeros: readonly number[] }
  /** `conT2`: además los folios "T2", como el rol 3 de SID. */
  | { tipo: 'OFICINA'; oficinaId: number | null; numeros: readonly number[]; conT2: boolean }
  | { tipo: 'NINGUNO' };

/** Cómo identifica SID a una persona; null si su cuenta vinculada ya no existe. */
export interface CuentaSid {
  /** Número con el que escribe. */
  sidId:     number;
  /** Todos sus números: el de su cuenta y el de PRISMA. */
  numeros:   readonly number[];
  /** Vive solo en PRISMA: nunca tuvo cuenta en SID. */
  soloPrisma: boolean;
  rolId:     number | null;
  oficinaId: number | null;
}

/** Qué ve según su rol de SID. */
export function alcanceDeTickets(cuenta: CuentaSid | null, esSuperadmin: boolean): AlcanceTicketsSid {
  if (esSuperadmin) return { tipo: 'TODOS' };
  if (!cuenta) return { tipo: 'NINGUNO' };
  if (cuenta.soloPrisma) return { tipo: 'PROPIOS', numeros: cuenta.numeros };
  if (cuenta.rolId === null) return { tipo: 'NINGUNO' };
  if (ROLES_VEN_TODOS.has(cuenta.rolId)) return { tipo: 'TODOS' };
  if (ROLES_VEN_PROPIOS.has(cuenta.rolId)) return { tipo: 'PROPIOS', numeros: cuenta.numeros };
  if (cuenta.rolId === ROL_VE_OFICINA) return { tipo: 'OFICINA', oficinaId: cuenta.oficinaId, numeros: cuenta.numeros, conT2: true };
  return { tipo: 'NINGUNO' };
}

/** Datos del ticket que hacen falta para decidir si se ve. */
export interface TicketParaPermiso {
  ticket_code:          string | null;
  remitente_id:         number | null;
  destinatario_id:      number | null;
  remitente_oficina_id: number | null;
}

/** Si lo envió o se lo asignaron. */
function esSuyo(numeros: readonly number[], t: TicketParaPermiso): boolean {
  return numeros.some((n) => n === t.remitente_id || n === t.destinatario_id);
}

export function puedeVerTicketSid(alcance: AlcanceTicketsSid, t: TicketParaPermiso): boolean {
  switch (alcance.tipo) {
    case 'TODOS':   return true;
    case 'NINGUNO': return false;
    case 'PROPIOS': return esSuyo(alcance.numeros, t);
    case 'OFICINA':
      return (alcance.oficinaId !== null && t.remitente_oficina_id === alcance.oficinaId)
        || esSuyo(alcance.numeros, t)
        || (alcance.conT2 && (t.ticket_code ?? '').toUpperCase().includes('T2'));
  }
}

/** Quién edita según su rol de SID. */
export function puedeEditarTicketSid(cuenta: CuentaSid | null): boolean {
  return cuenta !== null && cuenta.rolId !== null && ROLES_EDITAN.has(cuenta.rolId);
}

/**
 * Oficinas cuya Mesa de control puede recibir tickets de esta persona.
 * `null` = cualquier oficina.
 */
export function oficinasDestinoSid(cuenta: CuentaSid): number[] | null {
  if (cuenta.oficinaId !== null && OFICINAS_FORZADAS_A_1.has(cuenta.oficinaId)) return [OFICINA_CENTRAL];
  if (cuenta.rolId !== null && ROLES_TODAS_OFICINAS.has(cuenta.rolId)) return null;
  return cuenta.oficinaId === null ? [] : [cuenta.oficinaId];
}

/** Lo que una persona puede hacer en Tickets, ya resuelto. */
export interface AccesoTickets {
  cuenta:  CuentaSid | null;
  alcance: AlcanceTicketsSid;
  enviar:  boolean;
  atender: boolean;
}

/** Combina lo concedido en PRISMA con lo que da el rol de SID. */
export function resolverAcceso(
  cuenta: CuentaSid | null, permisos: PermisosTickets, esSuperadmin: boolean,
): AccesoTickets {
  let alcance = alcanceDeTickets(cuenta, esSuperadmin);
  if (cuenta && !esSuperadmin) {
    const propios: AlcanceTicketsSid = { tipo: 'PROPIOS', numeros: cuenta.numeros };
    switch (permisos.tickets_alcance) {
      case 'TODOS':   alcance = { tipo: 'TODOS' }; break;
      case 'PROPIOS': alcance = propios; break;
      case 'OFICINA': alcance = { tipo: 'OFICINA', oficinaId: cuenta.oficinaId, numeros: cuenta.numeros, conT2: false }; break;
      case null:
        // Quien recibió permiso de enviar o atender ve, al menos, los suyos.
        if (alcance.tipo === 'NINGUNO' && (permisos.tickets_enviar || permisos.tickets_atender)) alcance = propios;
    }
  }
  return {
    cuenta,
    alcance,
    enviar:  cuenta !== null && (permisos.tickets_enviar ?? true), // en SID cualquiera puede crear
    atender: cuenta !== null && (permisos.tickets_atender ?? puedeEditarTicketSid(cuenta)),
  };
}

/**
 * Si se le puede dirigir un ticket a esta persona. Con "Atender" concedido
 * recibe de cualquier oficina; sin definir, vale la regla de SID (Mesa de
 * control de las oficinas permitidas a quien envía).
 */
export function puedeRecibirTickets(
  destino: { rolId: number | null; oficinaId: number | null }, atender: boolean | null, oficinasPermitidas: number[] | null,
): boolean {
  if (atender !== null) return atender;
  return destino.rolId === ROL_SID_MESA_CONTROL
    && (oficinasPermitidas === null || (destino.oficinaId !== null && oficinasPermitidas.includes(destino.oficinaId)));
}
