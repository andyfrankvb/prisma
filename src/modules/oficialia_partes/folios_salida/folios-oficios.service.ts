/**
 * Service: Folios de Oficios (generador de números de oficio, migrado de SID)
 * File: src/modules/oficialia_partes/folios_salida/folios-oficios.service.ts
 *
 * Lo que en SID era el módulo "Folios" (FolioController::store / index1): la
 * persona captura destinatario y dependencia y recibe al momento el número de
 * oficio. Vive sobre la misma tabla y el mismo consecutivo anual que el folio
 * de salida de Oficialía (folio-salida.service.ts) — es UN solo consecutivo
 * legal, salga el folio de un oficio o suelto.
 *
 * Diferencias deliberadas con SID:
 *  - El formato no sale del rol de sistema (en PRISMA el rol no distingue
 *    Jurídico / DJ / RH / Delegación) sino de la unidad de la persona: las
 *    delegaciones usan el de Delegación y las demás áreas el Jurídico general
 *    (`formatoPorUnidad`). Así casi nadie necesita que un administrador le
 *    asigne nada. Las excepciones (Director Jurídico, Recursos Humanos) se
 *    asignan a mano en `folio_salida_formato_usuario`, que tiene prioridad.
 *  - El consecutivo es por año y no se repite bajo concurrencia.
 *  - La abreviatura de oficina sale del catálogo, no de un mapa en el código.
 *  - Se puede cancelar con motivo; el número no se reutiliza.
 */
import type { Knex } from 'knex';
import { db }       from '../../../db';
import { AppError } from '../../../utils/AppError';
import { fechaFolio, formatearFolioSalida, formatoUsaAbreviatura } from './folio-salida.formatter';
import {
  mapRow,
  registrarHistorial,
  SELECT_CON_NOMBRES,
  siguienteConsecutivo,
  type UsuarioAuth,
} from './folio-salida.service';
import {
  ROLES_FORMATO_EMITIBLES,
  type FolioSalidaDTO,
  type OrigenFormatoFolio,
  type FormatoUsuarioDTO,
  type MiFormatoFolioDTO,
  type RolFormatoEmitible,
} from './folio-salida.types';

export const CLAVE_MODULO_FOLIOS = 'folios_oficios';
const MAX_TEXTO = 255;

export function esRolFormatoEmitible(v: unknown): v is RolFormatoEmitible {
  return typeof v === 'string' && (ROLES_FORMATO_EMITIBLES as readonly string[]).includes(v);
}

/** Texto obligatorio, sin espacios a los lados ni dobles, hasta 255 caracteres. */
export function limpiarTexto(v: unknown, campo: string): string {
  const texto = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!texto) throw new AppError(`Indica ${campo}.`, 400);
  if (texto.length > MAX_TEXTO) throw new AppError(`${campo[0].toUpperCase()}${campo.slice(1)} no puede pasar de ${MAX_TEXTO} caracteres.`, 400);
  return texto;
}

// ── Formato de cada persona ──────────────────────────────────────────────────

/**
 * Formato que le toca a una persona por su unidad, si nadie le asignó otro.
 * Como en SID: las delegaciones numeran con su abreviatura
 * (SEGOB/DGRPPC/DRPPCOPB/0609/…) y el resto de las áreas con el general.
 */
export function formatoPorUnidad(tipoUnidad: string | null): RolFormatoEmitible {
  return tipoUnidad === 'DELEGACION' ? 'DELEGACION' : 'JURIDICO';
}

/** Lo que trae la consulta: la asignación manual, si existe, y el tipo de unidad. */
interface FilaFormatoBD {
  usuario_id:     number;
  usuario_nombre: string;
  usuario_login:  string;
  unidad_nombre:  string;
  unidad_tipo:    string | null;
  abreviatura:    string | null;
  rol_asignado:   RolFormatoEmitible | null;
  tiene_modulo:   boolean;
}

/** La fila con el formato que de verdad aplica (asignado o, si no, el de su unidad). */
interface FilaFormato extends Omit<FilaFormatoBD, 'unidad_tipo'> {
  rol_formato:    RolFormatoEmitible;
  origen_formato: OrigenFormatoFolio;
}

function resolverFormato({ unidad_tipo, ...fila }: FilaFormatoBD): FilaFormato {
  return {
    ...fila,
    rol_formato:    fila.rol_asignado ?? formatoPorUnidad(unidad_tipo),
    origen_formato: fila.rol_asignado ? 'asignado' : 'unidad',
  };
}

async function formatoDe(qb: Knex | Knex.Transaction, usuarioId: number): Promise<FilaFormato | undefined> {
  const fila = await consultaFormatos(qb).where('u.id', usuarioId).first() as FilaFormatoBD | undefined;
  return fila ? resolverFormato(fila) : undefined;
}

function consultaFormatos(qb: Knex | Knex.Transaction) {
  return qb('usuarios as u')
    .join('catalogo_unidades as c', 'c.id', 'u.unidad_id')
    .leftJoin('folio_salida_formato_usuario as f', 'f.usuario_id', 'u.id')
    .select(
      'u.id as usuario_id',
      'u.nombre as usuario_nombre',
      'u.email as usuario_login',
      'c.nombre as unidad_nombre',
      'c.tipo as unidad_tipo',
      'c.abreviatura_folio_salida as abreviatura',
      'f.rol_formato as rol_asignado',
      db.raw(`EXISTS (SELECT 1 FROM usuario_modulos um JOIN modulos m ON m.id = um.modulo_id
                       WHERE um.usuario_id = u.id AND m.clave = ?) AS tiene_modulo`, [CLAVE_MODULO_FOLIOS]),
    );
}

/** Por qué esta persona no puede generar con su formato, o null si sí puede. */
function motivoBloqueo(fila: Pick<FilaFormato, 'rol_formato' | 'abreviatura' | 'unidad_nombre'>): string | null {
  if (formatoUsaAbreviatura(fila.rol_formato) && !fila.abreviatura) {
    return `La unidad "${fila.unidad_nombre}" no tiene abreviatura de folio definida.`;
  }
  return null;
}

function ejemplo(fila: Pick<FilaFormato, 'rol_formato' | 'abreviatura' | 'unidad_nombre'>): string | null {
  if (motivoBloqueo(fila)) return null;
  const { anio, mesRomano } = fechaFolio();
  return formatearFolioSalida(fila.rol_formato, { consecutivo: '####', anio, mesRomano, abreviatura: fila.abreviatura });
}

function aFormatoDTO(fila: FilaFormato): FormatoUsuarioDTO {
  return {
    ...fila,
    tiene_modulo:   Boolean(fila.tiene_modulo),
    ejemplo:        ejemplo(fila),
    motivo_bloqueo: motivoBloqueo(fila),
  };
}

export async function miFormato(usuario: UsuarioAuth): Promise<MiFormatoFolioDTO> {
  const fila = await formatoDe(db, usuario.id);
  if (!fila) throw new AppError('Usuario no encontrado', 404);
  return {
    rol_formato:    fila.rol_formato,
    origen_formato: fila.origen_formato,
    abreviatura:    fila.abreviatura,
    ejemplo:        ejemplo(fila),
    motivo_bloqueo: motivoBloqueo(fila),
    es_admin:       usuario.rol === 'SUPERADMIN',
  };
}

/** Todas las personas activas con su formato (para que el administrador vea y ajuste las excepciones). */
export async function listarFormatos(): Promise<FormatoUsuarioDTO[]> {
  const filas = await consultaFormatos(db)
    .where('u.activo', true)
    .orderBy([{ column: 'c.nombre' }, { column: 'u.nombre' }]) as FilaFormatoBD[];
  return filas.map((f) => aFormatoDTO(resolverFormato(f)));
}

export async function asignarFormato(
  usuarioId: number,
  rolFormato: RolFormatoEmitible | null,
  admin: UsuarioAuth,
): Promise<FormatoUsuarioDTO> {
  const existe = await db('usuarios').where({ id: usuarioId }).first('id');
  if (!existe) throw new AppError('Usuario no encontrado', 404);

  if (rolFormato === null) {
    await db('folio_salida_formato_usuario').where({ usuario_id: usuarioId }).delete();
  } else {
    await db('folio_salida_formato_usuario')
      .insert({ usuario_id: usuarioId, rol_formato: rolFormato, actualizado_por_id: admin.id, actualizado_en: db.fn.now() })
      .onConflict('usuario_id')
      .merge(['rol_formato', 'actualizado_por_id', 'actualizado_en']);
  }
  // null quita la asignación manual: la persona vuelve al formato de su unidad.
  const fila = await formatoDe(db, usuarioId) as FilaFormato;
  return aFormatoDTO(fila);
}

// ── Generar / cancelar ───────────────────────────────────────────────────────

/**
 * Genera y deja ASIGNADO un folio sin oficio, con el formato de la persona.
 * Todo en una transacción: si algo falla, el número no se consume.
 */
export async function generarFolio(
  datos: { destinatario: string; dependencia: string },
  usuario: UsuarioAuth,
): Promise<FolioSalidaDTO> {
  return db.transaction(async (trx) => {
    const fila = await formatoDe(trx, usuario.id);
    if (!fila) throw new AppError('Usuario no encontrado', 404);
    const bloqueo = motivoBloqueo(fila);
    if (bloqueo) throw new AppError(bloqueo, 403);

    const rolFormato  = fila.rol_formato;
    const abreviatura = formatoUsaAbreviatura(rolFormato) ? fila.abreviatura : null;
    const { anio, mesRomano } = fechaFolio();
    const consecutivo = await siguienteConsecutivo(trx, anio);
    const folioFormateado = formatearFolioSalida(rolFormato, { consecutivo, anio, mesRomano, abreviatura });
    const ahora = new Date();

    const [{ id }] = await trx('folios_salida')
      .insert({
        oficio_id:           null,
        destinatario:        datos.destinatario,
        dependencia_destino: datos.dependencia,
        abreviatura,
        consecutivo,
        folio_formateado:    folioFormateado,
        rol_formato:         rolFormato,
        anio,
        mes_romano:          mesRomano,
        estatus:             'ASIGNADO',
        reservado_por_id:    usuario.id,
        reservado_en:        ahora,
        asignado_por_id:     usuario.id,
        asignado_en:         ahora,
      })
      .returning('id');

    await registrarHistorial(trx, id, null, 'ASIGNADO', usuario);
    const row = await SELECT_CON_NOMBRES(trx('folios_salida')).where('folios_salida.id', id).first();
    return mapRow(row);
  });
}

/**
 * Cancela un folio emitido desde este módulo. Lo puede cancelar quien lo
 * generó o un SUPERADMIN. Los folios de un oficio se cancelan desde el oficio
 * (folio-salida.service.ts::cancelarFolioSalida); los migrados de SID no se tocan.
 */
export async function cancelarFolio(folioId: number, motivo: string, usuario: UsuarioAuth): Promise<FolioSalidaDTO> {
  return db.transaction(async (trx) => {
    const folio = await trx('folios_salida').where({ id: folioId }).forUpdate().first();
    if (!folio) throw new AppError('Folio no encontrado', 404);
    if (folio.es_legacy) throw new AppError('Los folios migrados de SID no se pueden cancelar desde PRISMA', 409);
    if (folio.oficio_id !== null) throw new AppError('Este folio pertenece a un oficio: cancélalo desde el oficio', 409);
    if (folio.estatus === 'CANCELADO') throw new AppError(`El folio ${folio.folio_formateado} ya está cancelado`, 409);
    if (usuario.rol !== 'SUPERADMIN' && folio.asignado_por_id !== usuario.id) {
      throw new AppError('Solo quien generó el folio o un administrador puede cancelarlo', 403);
    }

    await trx('folios_salida').where({ id: folioId }).update({
      estatus: 'CANCELADO', cancelado_por_id: usuario.id, cancelado_en: new Date(), motivo_cancelacion: motivo,
    });
    await registrarHistorial(trx, folioId, null, 'CANCELADO', usuario);
    const row = await SELECT_CON_NOMBRES(trx('folios_salida')).where('folios_salida.id', folioId).first();
    return mapRow(row);
  });
}

// ── Consultas ────────────────────────────────────────────────────────────────

export interface ListarFoliosParams {
  /** Solo los que generó esta persona. Sin él, todos (solo para SUPERADMIN). */
  usuarioId?: number;
  anio?:      number;
  search?:    string;
  page?:      number;
  limit?:     number;
}

export interface ListarFoliosResultado {
  data:  FolioSalidaDTO[];
  total: number;
  page:  number;
  limit: number;
}

export async function listarFolios(params: ListarFoliosParams): Promise<ListarFoliosResultado> {
  const page  = Math.max(1, params.page ?? 1);
  const limit = Math.min(100, Math.max(1, params.limit ?? 20));

  let query = SELECT_CON_NOMBRES(db('folios_salida'));
  if (params.usuarioId !== undefined) {
    query = query.where((w) => w
      .where('folios_salida.asignado_por_id', params.usuarioId!)
      .orWhere((r) => r.whereNull('folios_salida.asignado_por_id').where('folios_salida.reservado_por_id', params.usuarioId!)));
  }
  if (params.anio) query = query.andWhere('folios_salida.anio', params.anio);
  if (params.search) {
    const patron = `%${params.search}%`;
    query = query.andWhere((w) => w
      .where('folios_salida.folio_formateado', 'ILIKE', patron)
      .orWhere('folios_salida.destinatario', 'ILIKE', patron)
      .orWhere('folios_salida.dependencia_destino', 'ILIKE', patron));
  }

  const total = Number(
    (await query.clone().clearSelect().count('folios_salida.id as count').first())?.count ?? 0,
  );
  const rows = await query
    // Del más reciente al más antiguo según el propio número de folio.
    .orderBy([
      { column: 'folios_salida.anio', order: 'desc' },
      { column: 'folios_salida.consecutivo', order: 'desc' },
      { column: 'folios_salida.id', order: 'desc' },
    ])
    .limit(limit)
    .offset((page - 1) * limit);

  return { data: rows.map(mapRow), total, page, limit };
}

/** Dependencias ya usadas, de la más usada a la menos, para sugerirlas al capturar. */
export async function dependenciasSugeridas(): Promise<string[]> {
  const rows = await db('folios_salida')
    .whereNotNull('dependencia_destino')
    .select('dependencia_destino')
    .count('* as usos')
    .groupBy('dependencia_destino')
    .orderBy([{ column: 'usos', order: 'desc' }, { column: 'dependencia_destino' }])
    .limit(300);
  return rows.map((r) => String(r.dependencia_destino));
}
