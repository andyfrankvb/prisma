/**
 * Service: Tickets sobre la base de SID
 * File: src/modules/tickets/services/ticket-sid.service.ts
 *
 * Los tickets se leen y se guardan solo en la base de SID (tablas `tickets` y
 * `ticket_file`), igual que la aplicación de SID. PRISMA no tiene tablas de
 * tickets.
 *
 * Horas: SID guarda `fecha_aper`, `fecha_solucion` y `last_modified_at` en hora
 * de Cancún, y `created_at`/`updated_at` en UTC, todas sin zona. Aquí se leen y
 * se escriben igual, sin depender de la zona del servidor.
 *
 * Identidad: en SID, remitente, destinatario y quien modifica son usuarios de
 * SID. Quien ya tenía cuenta usa la suya (vínculo en `usuarios_sid`) y conserva
 * su historial; quien no, vive solo en PRISMA y se guarda con un número propio
 * (ver `sid-identidad.ts`). No se crean usuarios en SID.
 *
 * Permisos: los concedidos en Administración y, si no se definieron, los del
 * rol de SID de la persona (ver `ticket-sid.permisos.ts`).
 *
 * Folio y consecutivo: SID no tiene secuencia para `ticket_code` ni
 * `nu_ticket`; se calculan como "el último más uno" con la tabla bloqueada
 * dentro de la transacción, para que PRISMA y la aplicación de SID no
 * repitan número aunque escriban al mismo tiempo. `ticket_code` además es
 * único en SID.
 *
 * Bitácora: la escribe el trigger `trg_tickets_log` de SID a partir de
 * `last_actor` y `last_action`; aquí solo se llenan esos dos campos.
 */
import type { Knex } from 'knex';
import fs from 'fs';
import { db }       from '../../../db';
import { AppError } from '../../../utils/AppError';
import { notifyTicket } from '../../../notifications/notification.dispatcher';
import { conexionSidEscritura } from '../../sid/sid-escritura.connection';
import { cargarDirectorio, type DirectorioPrisma, type PersonaPrisma } from '../../sid/sid-identidad';
import type { AuthUser } from '../../oficialia_partes/oficios.types';
import {
  Ticket, TicketDetalle, FiltrosTicket, CrearTicketPayload, ActualizarTicketPayload,
  TicketListResponse, AdjuntoTicket, EstadoTicket, ESTADOS_CON_SOLUCION,
} from '../dtos/ticket.dto';
import {
  ESTADO_A_SID, URGENCIA_A_SID, TIPO_A_SID, ActorSid,
  estadoDesdeSid, variantesSidDeEstado, urgenciaDesdeSid, prioridadDesdeSid,
  impactoDesdeSid, tipoDesdeSid, categoriaDesdeSid, armarTicketCode, bitacoraDesdeSid, nombreUsuarioNoEnSid, nombreCoincide,
} from './ticket-sid.mapeo';
import {
  puedeVerTicketSid, oficinasDestinoSid, resolverAcceso, puedeRecibirTickets, SIN_DEFINIR,
  type AccesoTickets, type CuentaSid, type PermisosTickets,
} from './ticket-sid.permisos';
import {
  exigirEscrituraSiHayAdjuntos, guardarEnSid, rutaAbsolutaSid, nombreDesdeRutaSid, extensionSid,
} from './ticket-sid.archivos';

const PER_PAGE_DEFAULT    = 20;
const PER_PAGE_MAX        = 100;

/** Ahora, en las dos formas en que SID guarda las horas. */
const AHORA_CANCUN = `(now() AT TIME ZONE 'America/Cancun')`;
const AHORA_UTC    = `(now() AT TIME ZONE 'UTC')`;

/** Fila de `tickets` de SID con los nombres de remitente y destinatario ya resueltos. */
interface FilaTicketSid {
  ticket_id:          number;
  ticket_code:        string | null;
  titulo:             string | null;
  descripcion:        string | null;
  tipo:               string | null;
  estado:             string | null;
  urgencia:           string | null;
  prioridad:          string | null;
  impacto:            string | null;
  categoria:          string | null;
  remitente_id:       number | null;
  remitente_nombre:   string | null;
  remitente_oficina_id: number | null;
  remitente_oficina:  string | null;
  destinatario_id:    number | null;
  destinatario_nombre: string | null;
  solucion:           string | null;
  fecha_solucion:     Date | string | null;
  last_action:        string | null;
  created_at:         Date | string;
  updated_at:         Date | string;
  change_log?:        unknown;
}

/** Fila de `ticket_file` de SID. */
interface FilaArchivoSid {
  file_id:       number;
  ticket_id:     number;
  file_path:     string | null;
  original_name: string | null;
  file_size:     string | number | null;
  file_type:     string | null;
  created_at:    Date | string;
}

/** Usuario de SID con lo que hace falta para mostrarlo y para `last_actor`. */
interface UsuarioSid {
  usuario_id: number;
  nombre:     string;
  email:      string | null;
  rol:        string | null;
  rol_id:     number | null;
  oficina:    string | null;
  oficina_id: number | null;
}

const sid = (): Knex => conexionSidEscritura();
const iso = (v: Date | string | null): string | null =>
  v === null ? null : v instanceof Date ? v.toISOString() : String(v);

// ── Identidad en SID ─────────────────────────────────────────────────────────

/** Nombre a mostrar de un usuario de SID: el de su persona y, si no tiene, el de la cuenta. */
const NOMBRE_SID = (alias: string) => `COALESCE(
  (SELECT NULLIF(TRIM(CONCAT_WS(' ', p.nombre, p.ape_paterno, p.ape_materno)), '')
     FROM persona p WHERE p.usuario_id = ${alias}.usuario_id ORDER BY p.persona_id LIMIT 1),
  ${alias}.name)`;

/** Quien hace el cambio, como lo guarda SID en el historial del ticket. */
async function datosDeActor(persona: PersonaPrisma): Promise<UsuarioSid> {
  if (persona.cuentaSid !== null) {
    const cuenta = await usuarioSid(persona.cuentaSid);
    return persona.oficina === null ? cuenta : { ...cuenta, oficina: persona.oficina.nombre, oficina_id: persona.oficina.id };
  }
  return {
    usuario_id: persona.numero, nombre: persona.nombre, email: persona.email, rol: null, rol_id: null,
    oficina: persona.oficina?.nombre ?? null, oficina_id: persona.oficina?.id ?? null,
  };
}

async function usuarioSid(sidId: number): Promise<UsuarioSid> {
  const fila = await sid()('usuarios as u')
    .leftJoin('roles as r', 'r.rol_id', 'u.rol_id')
    .leftJoin('oficinas as o', 'o.oficina_id', 'u.oficina_id')
    .where('u.usuario_id', sidId)
    .first(
      'u.usuario_id', sid().raw(`${NOMBRE_SID('u')} AS nombre`), 'u.email',
      'r.rol', 'u.rol_id', 'o.oficina', 'u.oficina_id',
    ) as UsuarioSid | undefined;
  if (!fila) throw new AppError('La cuenta de SID vinculada a tu usuario ya no existe en SID.', 422);
  return fila;
}

function actorSid(u: UsuarioSid, prismaUsuarioId: number): ActorSid {
  return {
    id: u.usuario_id, nombre: u.nombre, email: u.email, rol: u.rol, rol_id: u.rol_id,
    oficina: u.oficina, oficina_id: u.oficina_id, prisma_usuario_id: prismaUsuarioId,
  };
}

// ── Permisos ─────────────────────────────────────────────────────────────────

/** Cómo identifica SID a una persona. null: su cuenta vinculada ya no existe en SID. */
async function cuentaDe(persona: PersonaPrisma): Promise<CuentaSid | null> {
  const base = { sidId: persona.numero, numeros: persona.numeros };
  if (persona.cuentaSid === null) {
    return { ...base, soloPrisma: true, rolId: null, oficinaId: persona.oficina?.id ?? null };
  }
  const u = await sid()('usuarios').where({ usuario_id: persona.cuentaSid }).first('rol_id', 'oficina_id');
  if (!u) return null;
  return {
    ...base,
    soloPrisma: false,
    rolId:      u.rol_id === null ? null : Number(u.rol_id),
    oficinaId:  persona.oficina?.id ?? (u.oficina_id === null ? null : Number(u.oficina_id)),
  };
}

/** Permisos concedidos en Administración (columnas `tickets_*` de `usuario_modulos`). */
async function permisosConcedidos(usuarioId: number): Promise<PermisosTickets> {
  const fila: PermisosTickets | undefined = await db('usuario_modulos as um')
    .join('modulos as m', 'm.id', 'um.modulo_id')
    .where({ 'um.usuario_id': usuarioId, 'm.clave': 'tickets' })
    .first('um.tickets_enviar', 'um.tickets_atender', 'um.tickets_alcance');
  return fila ?? SIN_DEFINIR;
}

/** Quien consulta, lo que puede hacer y el directorio para reconocer a los demás. */
interface Contexto {
  persona:    PersonaPrisma;
  acceso:     AccesoTickets;
  directorio: DirectorioPrisma;
}

async function contextoDe(user: AuthUser): Promise<Contexto> {
  const [directorio, permisos] = await Promise.all([cargarDirectorio(), permisosConcedidos(user.id)]);
  const persona = directorio.deUsuario(user.id);
  if (!persona) throw new AppError('Tu usuario ya no existe en PRISMA.', 401);
  const acceso = resolverAcceso(await cuentaDe(persona), permisos, user.rol === 'SUPERADMIN');
  return { persona, acceso, directorio };
}

/** Completa con PRISMA: el nombre de quien no está en SID y la oficina de todo usuario de PRISMA. */
function completarPersonas(f: FilaTicketSid, directorio: DirectorioPrisma): FilaTicketSid {
  const remitente = directorio.deNumero(f.remitente_id);
  return {
    ...f,
    remitente_nombre:     f.remitente_nombre ?? remitente?.nombre ?? null,
    remitente_oficina_id: remitente?.oficina?.id ?? f.remitente_oficina_id,
    remitente_oficina:    remitente?.oficina?.nombre ?? f.remitente_oficina,
    destinatario_nombre:  f.destinatario_nombre ?? directorio.deNumero(f.destinatario_id)?.nombre ?? null,
  };
}

// ── Consulta base y mapeo ────────────────────────────────────────────────────

function consultaTickets(): Knex.QueryBuilder {
  const k = sid();
  return k('tickets as t')
    .leftJoin('usuarios as ur', 'ur.usuario_id', 't.remitente_id')
    .leftJoin('oficinas as ofr', 'ofr.oficina_id', 'ur.oficina_id')
    .leftJoin('usuarios as ud', 'ud.usuario_id', 't.destinatario_id')
    .select(
      't.ticket_id', 't.ticket_code', 't.titulo', 't.descripcion', 't.tipo', 't.estado',
      't.urgencia', 't.prioridad', 't.impacto', 't.categoria',
      't.remitente_id', k.raw(`${NOMBRE_SID('ur')} AS remitente_nombre`),
      'ur.oficina_id as remitente_oficina_id', 'ofr.oficina as remitente_oficina',
      't.destinatario_id', k.raw(`${NOMBRE_SID('ud')} AS destinatario_nombre`),
      't.solucion', 't.last_action',
      k.raw(`(t.fecha_solucion AT TIME ZONE 'America/Cancun') AS fecha_solucion`),
      // `fecha_aper`, como SID: en los tickets viejos `created_at` no está en UTC.
      k.raw(`COALESCE(t.fecha_aper AT TIME ZONE 'America/Cancun', t.created_at AT TIME ZONE 'UTC') AS created_at`),
      k.raw(`(t.updated_at AT TIME ZONE 'UTC') AS updated_at`),
    );
}

/**
 * Fila de SID → Ticket de PRISMA. `remitente_id`/`destinatario_id` salen como
 * ids de PRISMA para que la pantalla reconozca "mis tickets"; si esa persona no
 * tiene usuario en PRISMA salen en null, con su nombre de SID.
 */
function aTicket(f: FilaTicketSid, directorio: DirectorioPrisma): Ticket {
  const { categoria, categoria_legacy } = categoriaDesdeSid(f.categoria);
  return {
    id:                      f.ticket_id,
    ticket_code:             f.ticket_code ?? String(f.ticket_id),
    titulo:                  f.titulo ?? '(sin título)',
    descripcion:             f.descripcion ?? '',
    tipo:                    tipoDesdeSid(f.tipo),
    estado:                  estadoDesdeSid(f.estado),
    urgencia:                urgenciaDesdeSid(f.urgencia),
    prioridad:               prioridadDesdeSid(f.prioridad),
    impacto:                 impactoDesdeSid(f.impacto),
    categoria,
    categoria_legacy,
    remitente_id:            directorio.deNumero(f.remitente_id)?.id ?? null,
    remitente_nombre:        f.remitente_nombre ?? nombreUsuarioNoEnSid(f.remitente_id),
    remitente_unidad_id:     f.remitente_oficina_id,
    remitente_unidad_nombre: f.remitente_oficina,
    destinatario_id:         directorio.deNumero(f.destinatario_id)?.id ?? null,
    destinatario_nombre:     f.destinatario_nombre ?? (f.destinatario_id ? nombreUsuarioNoEnSid(f.destinatario_id) : null),
    solucion:                f.solucion,
    fecha_solucion:          iso(f.fecha_solucion),
    last_action:             f.last_action,
    created_at:              iso(f.created_at) ?? '',
    updated_at:              iso(f.updated_at) ?? '',
  };
}

function aAdjunto(f: FilaArchivoSid): AdjuntoTicket {
  return {
    id:            f.file_id,
    ticket_id:     f.ticket_id,
    file_path:     f.file_path ?? '',
    // SID solo guarda ticket_id y file_path (su modelo TicketFile no llena el
    // resto); igual que su downloadFile, el nombre sale de la ruta.
    original_name: f.original_name || nombreDesdeRutaSid(f.file_path),
    file_size:     Number(f.file_size ?? 0),
    file_type:     f.file_type || extensionSid(f.file_path),
    created_at:    iso(f.created_at) ?? '',
  };
}

// ── Listado ──────────────────────────────────────────────────────────────────

/** Números en SID de las personas cuyo nombre, tal como se muestra, coincide con la búsqueda. */
async function numerosPorNombre(busqueda: string, directorio: DirectorioPrisma): Promise<number[]> {
  const cuentas: { usuario_id: number; nombre: string | null }[] = await sid()('usuarios as u')
    .select('u.usuario_id', sid().raw(`${NOMBRE_SID('u')} AS nombre`));
  return [
    ...cuentas.filter((c) => nombreCoincide(c.nombre, busqueda)).map((c) => c.usuario_id),
    ...directorio.numerosDePrismaDonde((nombre) => nombreCoincide(nombre, busqueda)),
  ];
}

export async function listarTickets(user: AuthUser, filtros: FiltrosTicket): Promise<TicketListResponse> {
  const { persona, acceso: { alcance, enviar, atender }, directorio } = await contextoDe(user);
  const page  = Math.max(1, filtros.page ?? 1);
  const limit = Math.min(PER_PAGE_MAX, Math.max(1, filtros.limit ?? PER_PAGE_DEFAULT));

  const query = consultaTickets().orderBy('t.ticket_id', 'desc');

  if (alcance.tipo === 'NINGUNO') {
    return { data: [], meta: { total: 0, page, limit, puede_gestionar: false, puede_enviar: enviar } };
  }
  if (alcance.tipo === 'PROPIOS') {
    const { numeros } = alcance;
    query.where((qq) => { qq.whereIn('t.remitente_id', numeros).orWhereIn('t.destinatario_id', numeros); });
  } else if (alcance.tipo === 'OFICINA') {
    const { oficinaId, numeros, conT2 } = alcance;
    query.where((qq) => {
      qq.whereIn('t.remitente_id', numeros).orWhereIn('t.destinatario_id', numeros);
      if (oficinaId !== null) {
        qq.orWhereIn('t.remitente_id', directorio.numerosDeOficina(oficinaId))
          // La oficina de SID solo decide para quien no la tiene en PRISMA.
          .orWhere((q) => { q.where('ur.oficina_id', oficinaId).whereNotIn('t.remitente_id', directorio.numerosConOficina()); });
      }
      if (conT2) qq.orWhereILike('t.ticket_code', '%T2%');
    });
  }
  if (filtros.estado) {
    query.andWhereRaw('LOWER(TRIM(t.estado)) = ANY(?)', [variantesSidDeEstado(filtros.estado)]);
  }
  if (filtros.categoria) query.andWhere('t.categoria', filtros.categoria);
  if (filtros.asignados_a_mi) query.whereIn('t.destinatario_id', [...persona.numeros]);
  if (filtros.search) {
    const term = `%${filtros.search}%`;
    const personas = await numerosPorNombre(filtros.search, directorio);
    query.andWhere((qq) => {
      qq.whereILike('t.ticket_code', term).orWhereILike('t.titulo', term).orWhereILike('t.descripcion', term)
        .orWhereIn('t.remitente_id', personas).orWhereIn('t.destinatario_id', personas);
    });
  }

  const [conteo] = await query.clone().clearSelect().clearOrder().count<{ count: string }[]>('* as count');
  const filas = await query.limit(limit).offset((page - 1) * limit) as FilaTicketSid[];

  return {
    data: filas.map((f) => aTicket(completarPersonas(f, directorio), directorio)),
    meta: { total: Number(conteo?.count ?? 0), page, limit, puede_gestionar: atender, puede_enviar: enviar },
  };
}

// ── Detalle ──────────────────────────────────────────────────────────────────

async function cargarFila(ticketId: number, directorio: DirectorioPrisma): Promise<FilaTicketSid> {
  const fila = await consultaTickets().select('t.change_log').where('t.ticket_id', ticketId).first() as FilaTicketSid | undefined;
  if (!fila) throw new AppError('Ticket no encontrado', 404);
  return completarPersonas(fila, directorio);
}

async function armarDetalle(fila: FilaTicketSid, directorio: DirectorioPrisma): Promise<TicketDetalle> {
  const archivos = await sid()('ticket_file').where({ ticket_id: fila.ticket_id }).orderBy('file_id', 'asc') as FilaArchivoSid[];
  const ticket = aTicket(fila, directorio);
  const change_log = bitacoraDesdeSid(fila.change_log, {
    remitenteId: fila.remitente_id, remitenteNombre: fila.remitente_nombre, creado: ticket.created_at || null,
  });
  return { ...ticket, change_log, archivos: archivos.map(aAdjunto) };
}

export async function obtenerTicketDetalle(user: AuthUser, ticketId: number): Promise<TicketDetalle> {
  const { acceso, directorio } = await contextoDe(user);
  const fila = await cargarFila(ticketId, directorio);
  if (!puedeVerTicketSid(acceso.alcance, fila)) throw new AppError('No tienes acceso a este ticket', 403);
  return armarDetalle(fila, directorio);
}

// ── Destinatarios ────────────────────────────────────────────────────────────

/**
 * A quién se puede dirigir un ticket: a quien tenga concedido "Atender" o, si no
 * se le definió, a la Mesa de control de las oficinas permitidas, como en SID.
 * Debe poder entrar a Tickets en PRISMA.
 */
export async function listarDestinatariosDisponibles(user: AuthUser): Promise<{ id: number; nombre: string }[]> {
  return destinatariosPara(user, await contextoDe(user));
}

async function destinatariosPara(user: AuthUser, { acceso, directorio }: Contexto): Promise<{ id: number; nombre: string }[]> {
  if (!acceso.cuenta) return [];
  const oficinas = oficinasDestinoSid(acceso.cuenta);

  const candidatos: { id: number; nombre: string; tickets_atender: boolean | null }[] = await db('usuarios as u')
    .joinRaw(`LEFT JOIN usuario_modulos um ON um.usuario_id = u.id
                    AND um.modulo_id = (SELECT id FROM modulos WHERE clave = 'tickets')`)
    .where((q) => { q.whereNotNull('um.usuario_id').orWhere('u.rol', 'SUPERADMIN'); })
    .where('u.activo', true)
    .whereNot('u.id', user.id) // SID: el destinatario debe ser distinto de quien crea
    .select('u.id', 'u.nombre', 'um.tickets_atender')
    .orderBy('u.nombre', 'asc');

  const cuentas: { usuario_id: number; rol_id: number | null; oficina_id: number | null }[] = await sid()('usuarios')
    .whereIn('usuario_id', candidatos.flatMap((c) => directorio.deUsuario(c.id)?.cuentaSid ?? []))
    .select('usuario_id', 'rol_id', 'oficina_id');
  const porId = new Map(cuentas.map((c) => [c.usuario_id, { rolId: c.rol_id, oficinaId: c.oficina_id }]));
  return candidatos
    .filter((c) => {
      const persona = directorio.deUsuario(c.id);
      if (!persona) return false;
      const cuenta = persona.cuentaSid === null ? { rolId: null, oficinaId: null } : porId.get(persona.cuentaSid);
      return cuenta !== undefined
        && puedeRecibirTickets({ ...cuenta, oficinaId: persona.oficina?.id ?? cuenta.oficinaId }, c.tickets_atender, oficinas);
    })
    .map(({ id, nombre }) => ({ id, nombre }));
}

/** Destinatario pedido (id de PRISMA) → su número en SID, validando que se le pueda dirigir. */
async function resolverDestino(user: AuthUser, contexto: Contexto, destinatarioPrismaId: number | null | undefined): Promise<number | null> {
  if (!destinatarioPrismaId) return null;
  const permitidos = await destinatariosPara(user, contexto);
  const destino = contexto.directorio.deUsuario(destinatarioPrismaId);
  if (!destino || !permitidos.some((p) => p.id === destinatarioPrismaId)) {
    throw new AppError('El destinatario no está disponible: debe poder atender tickets y tener el módulo Tickets en PRISMA.', 422);
  }
  return destino.numero;
}

/**
 * Destinatario al editar. Devuelve `undefined` cuando no hay cambio:
 *   - es el mismo que ya tiene, aunque sea quien está guardando;
 *   - llega vacío pero el actual no tiene usuario en PRISMA: la pantalla no
 *     puede mostrarlo, así que vacío no significa "quitarlo".
 */
async function destinoAlEditar(
  user: AuthUser, contexto: Contexto, pedido: number | null, actualSid: number | null,
): Promise<number | null | undefined> {
  if (pedido === null) {
    if (actualSid === null) return undefined;
    return contexto.directorio.deNumero(actualSid) ? null : undefined;
  }
  if (contexto.directorio.deNumero(actualSid)?.id === pedido) return undefined;
  return resolverDestino(user, contexto, pedido);
}

// ── Adjuntos ─────────────────────────────────────────────────────────────────

/**
 * Guarda los adjuntos en `SID\archivos` de la 175 (con el nombre al estilo de
 * SID) y los registra en `ticket_file`. Anota en `escritos` lo que dejó en la
 * carpeta, para borrarlo si la transacción no se confirma.
 */
async function guardarAdjuntos(
  trx: Knex.Transaction, ticketId: number, nuTicket: number,
  archivos: Express.Multer.File[], escritos: string[],
): Promise<void> {
  for (const file of archivos) {
    const { filePath, absoluta } = await guardarEnSid(file, nuTicket);
    escritos.push(absoluta);
    await trx('ticket_file').insert({
      ticket_id:     ticketId,
      file_path:     filePath,
      original_name: file.originalname,
      file_size:     file.size,
      file_type:     extensionSid(filePath), // SID usa la extensión, no el MIME
      created_at:    trx.raw(AHORA_UTC),
    });
  }
}

/** Corre la transacción; si falla, borra de la carpeta de SID los adjuntos que alcanzó a escribir. */
async function conAdjuntos<T>(trabajo: (trx: Knex.Transaction, escritos: string[]) => Promise<T>): Promise<T> {
  const escritos: string[] = [];
  try {
    return await sid().transaction((trx) => trabajo(trx, escritos));
  } catch (err) {
    await Promise.all(escritos.map((f) => fs.promises.unlink(f).catch(() => undefined)));
    throw err;
  }
}

// ── Crear ────────────────────────────────────────────────────────────────────

export async function crearTicket(
  user: AuthUser,
  payload: CrearTicketPayload,
  archivos: Express.Multer.File[],
): Promise<TicketDetalle> {
  const contexto = await contextoDe(user);
  const { persona, acceso, directorio } = contexto;
  const yo = await datosDeActor(persona); // avisa si la cuenta vinculada ya no existe
  if (!acceso.enviar) throw new AppError('No tienes permiso para crear tickets.', 403);

  const existeHoy = await sid()('tickets')
    .where({ titulo: payload.titulo })
    .whereIn('remitente_id', persona.numeros)
    .whereRaw(`fecha_aper::date = ${AHORA_CANCUN}::date`)
    .first('ticket_id');
  if (existeHoy) throw new AppError('Ya existe un ticket con el mismo título hoy.', 409);

  const destinatarioSid = await resolverDestino(user, contexto, payload.destinatario_id);
  exigirEscrituraSiHayAdjuntos(archivos);

  const ticketId = await conAdjuntos(async (trx, escritos) => {
    // Bloquea altas concurrentes (de PRISMA o de la aplicación de SID) mientras
    // se calcula el folio y el consecutivo. Las lecturas no se bloquean.
    await trx.raw('LOCK TABLE tickets IN SHARE ROW EXCLUSIVE MODE');
    const { rows: [sig] } = await trx.raw<{ rows: { yymm: string; consecutivo: number; nu_ticket: number }[] }>(`
      SELECT to_char(${AHORA_CANCUN}, 'YYMM') AS yymm,
             COALESCE((SELECT MAX(substring(ticket_code FROM 5)::int) FROM tickets
                        WHERE ticket_code ~ ('^' || to_char(${AHORA_CANCUN}, 'YYMM') || '[0-9]{3,}$')), 0) + 1 AS consecutivo,
             -- nu_ticket sigue la serie de los folios numéricos (desde sep. 2025);
             -- los folios viejos "T1-…" tienen su propia numeración y no cuentan.
             COALESCE((SELECT MAX(nu_ticket) FROM tickets WHERE ticket_code ~ '^[0-9]+$'), 0) + 1 AS nu_ticket`);

    const [{ ticket_id }] = await trx('tickets')
      .insert({
        nu_ticket:        sig.nu_ticket,
        ticket_code:      armarTicketCode(sig.yymm, Number(sig.consecutivo)),
        titulo:           payload.titulo,
        descripcion:      payload.descripcion,
        tipo:             TIPO_A_SID[payload.tipo],
        estado:           ESTADO_A_SID.NUEVO,
        urgencia:         URGENCIA_A_SID[payload.urgencia],
        categoria:        payload.categoria,
        remitente_id:     persona.numero,
        destinatario_id:  destinatarioSid,
        last_action:      'CREATE',
        last_modified_by: persona.numero,
        last_actor:       JSON.stringify(actorSid(yo, user.id)),
        fecha_aper:       trx.raw(AHORA_CANCUN),
        last_modified_at: trx.raw(AHORA_CANCUN),
        created_at:       trx.raw(AHORA_UTC),
        updated_at:       trx.raw(AHORA_UTC),
      })
      .returning('ticket_id');

    await guardarAdjuntos(trx, ticket_id, Number(sig.nu_ticket), archivos, escritos);
    return Number(ticket_id);
  });

  const detalle = await armarDetalle(await cargarFila(ticketId, directorio), directorio);
  if (payload.destinatario_id) {
    await notifyTicket({
      recipient_id: payload.destinatario_id,
      ticket_code:  detalle.ticket_code,
      titulo:       detalle.titulo,
      actor_nombre: user.nombre,
    });
  }
  return detalle;
}

// ── Actualizar ───────────────────────────────────────────────────────────────

function accionDesde(cambios: Set<string>, estadoAnterior: EstadoTicket, estadoNuevo: EstadoTicket): string {
  if (cambios.has('estado') && estadoAnterior !== estadoNuevo) {
    return estadoNuevo === 'CERRADO' ? 'CERRAR_TICKET' : 'CAMBIO_ESTADO';
  }
  if (cambios.has('solucion'))    return 'REGISTRAR_AVANCE';
  if (cambios.has('descripcion')) return 'EDITAR_DESCRIPCION';
  if (cambios.has('titulo'))      return 'EDITAR_TITULO';
  if (cambios.has('urgencia'))    return 'CAMBIO_URGENCIA';
  if (cambios.has('categoria'))   return 'CAMBIO_CATEGORIA';
  if (cambios.has('tipo'))        return 'CAMBIO_TIPO';
  return 'UPDATE';
}

export async function actualizarTicket(
  user: AuthUser,
  ticketId: number,
  payload: ActualizarTicketPayload,
  archivos: Express.Multer.File[],
): Promise<TicketDetalle> {
  const contexto = await contextoDe(user);
  const { persona, acceso, directorio } = contexto;
  const yo = await datosDeActor(persona);
  if (!acceso.atender) throw new AppError('No tienes permiso para atender tickets.', 403);
  if (!puedeVerTicketSid(acceso.alcance, await cargarFila(ticketId, directorio))) throw new AppError('No tienes acceso a este ticket', 403);

  const actual = await sid()('tickets').where({ ticket_id: ticketId }).first('estado', 'solucion', 'nu_ticket', 'destinatario_id');
  if (!actual) throw new AppError('El ticket no existe.', 404);

  const estadoAnterior = estadoDesdeSid(actual.estado);
  if (estadoAnterior === 'CERRADO') {
    throw new AppError('No se puede actualizar un ticket cerrado.', 403);
  }

  const nuevoEstado: EstadoTicket = payload.estado ?? estadoAnterior;
  const permiteSolucion = ESTADOS_CON_SOLUCION.includes(nuevoEstado);
  if (payload.solucion !== undefined && payload.solucion.trim() !== '' && !permiteSolucion) {
    throw new AppError('No se permite "solución" para el estado actual.', 422);
  }
  if (payload.estado !== undefined && nuevoEstado === 'CERRADO') {
    const sol = (payload.solucion ?? actual.solucion ?? '').trim();
    if (sol.length < 5) throw new AppError('Debe capturar "solución" (mín. 5 caracteres) al cerrar el ticket.', 422);
  }

  const cambios: Record<string, unknown> = {};
  if (payload.titulo !== undefined)      cambios.titulo = payload.titulo;
  if (payload.descripcion !== undefined) cambios.descripcion = payload.descripcion;
  if (payload.tipo !== undefined)        cambios.tipo = TIPO_A_SID[payload.tipo];
  if (payload.urgencia !== undefined)    cambios.urgencia = URGENCIA_A_SID[payload.urgencia];
  if (payload.categoria !== undefined)   cambios.categoria = payload.categoria;
  if (payload.estado !== undefined)      cambios.estado = ESTADO_A_SID[nuevoEstado];
  if (payload.destinatario_id !== undefined) {
    const nuevoDestino = await destinoAlEditar(user, contexto, payload.destinatario_id, actual.destinatario_id);
    if (nuevoDestino !== undefined) cambios.destinatario_id = nuevoDestino;
  }
  if (permiteSolucion && payload.solucion !== undefined) cambios.solucion = payload.solucion;
  if (nuevoEstado === 'CERRADO') cambios.fecha_solucion = sid().raw(AHORA_CANCUN);

  exigirEscrituraSiHayAdjuntos(archivos);
  const accion = accionDesde(new Set(Object.keys(cambios)), estadoAnterior, nuevoEstado);

  await conAdjuntos(async (trx, escritos) => {
    await trx('tickets').where({ ticket_id: ticketId }).update({
      ...cambios,
      last_action:      accion,
      last_modified_by: persona.numero,
      last_actor:       JSON.stringify(actorSid(yo, user.id)),
      last_modified_at: trx.raw(AHORA_CANCUN),
      updated_at:       trx.raw(AHORA_UTC),
    });
    await guardarAdjuntos(trx, ticketId, Number(actual.nu_ticket ?? ticketId), archivos, escritos);
  });

  return armarDetalle(await cargarFila(ticketId, directorio), directorio);
}

// ── Descarga de adjuntos ─────────────────────────────────────────────────────

export async function obtenerArchivoParaDescarga(
  user: AuthUser,
  ticketId: number,
  fileId: number,
): Promise<{ file_path: string; original_name: string; ruta_absoluta: string }> {
  const detalle = await obtenerTicketDetalle(user, ticketId);
  const archivo = detalle.archivos.find((a) => a.id === fileId);
  if (!archivo) throw new AppError('Archivo no encontrado', 404);
  // Los adjuntos de SID viven en la carpeta SID de la 175, no en el storage de PRISMA.
  const ruta_absoluta = rutaAbsolutaSid(archivo.file_path);
  if (!ruta_absoluta || !fs.existsSync(ruta_absoluta)) {
    throw new AppError('El archivo no está en la carpeta de adjuntos de SID (\\\\10.1.100.175\\direccion_tics\\SID).', 404);
  }
  return { file_path: archivo.file_path, original_name: archivo.original_name, ruta_absoluta };
}
