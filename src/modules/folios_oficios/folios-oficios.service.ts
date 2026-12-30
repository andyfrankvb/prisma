/**
 * Service: Folios de Oficios sobre la base de SID
 * File: src/modules/folios_oficios/folios-oficios.service.ts
 *
 * Lee y escribe en las tablas de SID: `folios` (los actuales) y `registros` (el
 * histórico 2020–2024, solo lectura). PRISMA no guarda copia.
 *
 * Identidad: la cuenta de SID ligada en `usuarios_sid` o, si nunca tuvo, un
 * número propio de PRISMA; igual que Tickets (ver `sid/sid-identidad.ts`).
 *
 * Consecutivo: uno solo para todos los formatos, "el mayor del año más uno". El
 * año se toma del texto del folio, no de `fecha_hora`. SID calcula el mayor de
 * toda la tabla sin separar por año y sin bloquearla: mientras su pantalla siga
 * generando, puede repetir un número si coincide al mismo instante con PRISMA,
 * y en enero no regresa a 0001. Por eso la de SID debe cerrarse al abrir esta.
 *
 * Horas: SID guarda `fecha_hora` en UTC sin zona; aquí se respeta.
 */
import type { Knex } from 'knex';
import { db } from '../../db';
import { AppError } from '../../utils/AppError';
import { conexionSidEscritura } from '../sid/sid-escritura.connection';
import { cargarDirectorio, type DirectorioPrisma, type PersonaPrisma } from '../sid/sid-identidad';
import type { AuthUser } from '../oficialia_partes/oficios.types';
import { alcanceDe, armarFolio, formatoDeCuenta, formatoPorUnidad, motivoBloqueo, periodoFolio, veHistorico } from './folios-oficios.reglas';
import type {
  ContextoFoliosDTO, CuentaFoliosSid, DatosNuevoFolio, FiltrosFolios, FolioOficioDTO, FormatoFolio, ListaFoliosDTO,
} from './folios-oficios.types';

const LIMITE_MAXIMO = 100;

/** Quien usa el módulo. null: la cuenta de SID que tenía vinculada ya no existe. */
async function cuentaDe(user: AuthUser, directorio: DirectorioPrisma): Promise<CuentaFoliosSid | null> {
  const persona = directorio.deUsuario(user.id);
  if (!persona) throw new AppError('Tu usuario ya no existe en PRISMA.', 401);
  return persona.cuentaSid === null ? cuentaSoloPrisma(persona) : cuentaDeSid(persona, persona.cuentaSid);
}

/** El formato que un administrador le eligió en PRISMA, o null si no le ha elegido. */
async function formatoElegido(usuarioId: number): Promise<FormatoFolio | null> {
  const permiso = await db('usuario_modulos as um')
    .join('modulos as m', 'm.id', 'um.modulo_id')
    .where({ 'um.usuario_id': usuarioId, 'm.clave': 'folios_oficios' })
    .first<{ folios_formato: FormatoFolio | null } | undefined>('um.folios_formato');
  return permiso?.folios_formato ?? null;
}

type OficinaFolio = Pick<CuentaFoliosSid, 'oficinaId' | 'oficina' | 'cabezaSector' | 'dependencia'>;

/** La oficina de su unidad de PRISMA, con la dependencia que le da SID; null si su unidad no tiene. */
async function oficinaDePrisma(persona: PersonaPrisma): Promise<OficinaFolio | null> {
  if (persona.oficina === null) return null;
  const fila = await conexionSidEscritura()('oficinas as o')
    .leftJoin('dependencia as d', 'd.dep_id', 'o.dep_id')
    .leftJoin('cabeza_sector as c', 'c.cs_id', 'd.cs_id')
    .where('o.oficina_id', persona.oficina.id)
    .first<{ cabezaSector: string | null; dependencia: string | null } | undefined>('c.nombre as cabezaSector', 'd.nombre as dependencia');
  return {
    oficinaId: persona.oficina.id, oficina: persona.oficina.nombre,
    cabezaSector: fila?.cabezaSector ?? null, dependencia: fila?.dependencia ?? null,
  };
}

async function cuentaSoloPrisma(persona: PersonaPrisma): Promise<CuentaFoliosSid> {
  const [elegido, oficina] = await Promise.all([formatoElegido(persona.id), oficinaDePrisma(persona)]);
  return {
    sidId: persona.numero, numeros: persona.numeros, soloPrisma: true,
    formatoPrisma: elegido ?? formatoPorUnidad(persona.tipoUnidad),
    nombre: persona.nombre, rolId: null, rol: null,
    ...(oficina ?? { oficinaId: null, oficina: null, cabezaSector: null, dependencia: null }),
    foliosRevocado: false,
  };
}

async function cuentaDeSid(persona: PersonaPrisma, cuentaSid: number): Promise<CuentaFoliosSid | null> {
  const sid = conexionSidEscritura();
  const cuenta = await sid('usuarios as u')
    .leftJoin('persona as p', 'p.persona_id', 'u.persona_id')
    .leftJoin('roles as r', 'r.rol_id', 'u.rol_id')
    .leftJoin('oficinas as o', 'o.oficina_id', 'u.oficina_id')
    .leftJoin('dependencia as d', 'd.dep_id', 'o.dep_id')
    .leftJoin('cabeza_sector as c', 'c.cs_id', 'd.cs_id')
    .where('u.usuario_id', cuentaSid)
    .first<Omit<CuentaFoliosSid, 'numeros' | 'soloPrisma' | 'formatoPrisma'> | undefined>(
      'u.usuario_id as sidId',
      sid.raw(`COALESCE(NULLIF(TRIM(CONCAT_WS(' ', p.nombre, p.ape_paterno, p.ape_materno)), ''), u.name) AS nombre`),
      'u.rol_id as rolId', 'r.rol', 'u.oficina_id as oficinaId', 'o.oficina',
      'c.nombre as cabezaSector', 'd.nombre as dependencia',
      sid.raw(`COALESCE((u.permisos_especiales::jsonb -> 'revoke') @> '"FOLIOS_VER"'::jsonb, false) AS "foliosRevocado"`),
    );
  if (!cuenta) return null;
  // La oficina es la de PRISMA; la de su cuenta de SID solo queda si su unidad no tiene.
  const [elegido, oficina] = await Promise.all([formatoElegido(persona.id), oficinaDePrisma(persona)]);
  return { ...cuenta, ...oficina, numeros: persona.numeros, soloPrisma: false, formatoPrisma: elegido };
}

export async function contexto(user: AuthUser): Promise<ContextoFoliosDTO> {
  const cuenta  = await cuentaDe(user, await cargarDirectorio());
  const bloqueo = motivoBloqueo(cuenta);
  const alcance = alcanceDe(cuenta, user.rol === 'SUPERADMIN');
  return {
    nombre_sid:     cuenta?.nombre ?? null,
    rol_sid:        cuenta?.rol ?? null,
    oficina_sid:    cuenta?.oficina ?? null,
    formato:        cuenta ? formatoDeCuenta(cuenta) : null,
    ejemplo:        cuenta && !bloqueo ? armarFolio(cuenta, null, new Date()) : null,
    motivo_bloqueo: bloqueo,
    alcance,
    ve_historico:   veHistorico(alcance),
  };
}

// ── Consulta ─────────────────────────────────────────────────────────────────

/** Folios actuales, con las mismas columnas que el histórico para poder unirlos. */
function consultaActuales(sid: Knex): Knex.QueryBuilder {
  return sid('folios as f')
    .leftJoin('usuarios as u', 'u.usuario_id', 'f.usuario_id')
    .leftJoin('persona as p', 'p.persona_id', 'u.persona_id')
    .leftJoin('areas as a', 'a.area_id', 'u.area_id')
    .leftJoin('oficinas as o', 'o.oficina_id', 'a.oficina_id')
    .select(
      'f.folio_id', 'f.usuario_id', 'f.num_folio', 'f.folio_generado',
      sid.raw(`(f.fecha_hora AT TIME ZONE 'UTC') AS fecha_hora`),
      'f.destinatario', 'f.dependencia',
      sid.raw(`COALESCE(NULLIF(TRIM(CONCAT_WS(' ', p.nombre, p.ape_paterno, p.ape_materno)), ''), u.name) AS generado_por`),
      'a.area', 'o.oficina as delegacion',
      sid.raw(`'actual' AS origen`),
    );
}

function consultaHistorico(sid: Knex): Knex.QueryBuilder {
  return sid('registros as r').select(
    sid.raw('NULL::int AS folio_id'), sid.raw('NULL::int AS usuario_id'), sid.raw('NULL::int AS num_folio'),
    sid.raw(`REPLACE(r.folio, '-', '') AS folio_generado`),
    sid.raw(`(r.fecha::timestamp AT TIME ZONE 'America/Cancun') AS fecha_hora`),
    'r.para as destinatario', 'r.oficina as dependencia', 'r.generado_por',
    sid.raw('NULL::varchar AS area'), sid.raw('NULL::varchar AS delegacion'),
    sid.raw(`'historico' AS origen`),
  );
}

interface FilaFolio extends Omit<FolioOficioDTO, 'fecha_hora'> { fecha_hora: Date | null; usuario_id: number | null }

/** Completa con PRISMA: los datos de quien no está en SID y la delegación de todo usuario de PRISMA. */
function aDTO({ usuario_id, ...fila }: FilaFolio, directorio: DirectorioPrisma): FolioOficioDTO {
  const autor = directorio.deNumero(usuario_id);
  return {
    ...fila,
    fecha_hora: fila.fecha_hora ? fila.fecha_hora.toISOString() : null,
    ...(autor && fila.generado_por === null && { generado_por: autor.nombre, area: autor.unidad }),
    delegacion: autor?.oficina?.nombre ?? fila.delegacion,
  };
}

export async function listarFolios(user: AuthUser, filtros: FiltrosFolios): Promise<ListaFoliosDTO> {
  const page  = filtros.page ?? 1;
  const limit = Math.min(LIMITE_MAXIMO, filtros.limit ?? 20);
  const directorio = await cargarDirectorio();
  const cuenta  = await cuentaDe(user, directorio);
  const alcance = alcanceDe(cuenta, user.rol === 'SUPERADMIN');
  if (alcance === 'NINGUNO' || (filtros.soloMios && !cuenta)) return { data: [], total: 0, page, limit };

  const sid = conexionSidEscritura();
  const base = consultaActuales(sid);
  if (cuenta && (filtros.soloMios || alcance === 'PROPIOS')) {
    base.whereIn('f.usuario_id', cuenta.numeros);
  } else if (cuenta && alcance === 'GENERALES') {
    // Los de formato general son los de cinco partes: SEGOB/DGRPPC/0001/I/2027.
    base.where((w) => w.whereIn('f.usuario_id', cuenta.numeros)
      .orWhereRaw(`array_length(string_to_array(f.folio_generado, '/'), 1) = 5`));
  }
  if (!filtros.soloMios && veHistorico(alcance)) base.unionAll([consultaHistorico(sid)]);

  const consulta = sid.from(base.as('t'));
  if (filtros.busqueda) {
    const autores = directorio.numerosPorNombre(filtros.busqueda);
    const patron = `%${filtros.busqueda.replace(/[\\%_]/g, '\\$&')}%`;
    consulta.where((w) => w.whereILike('folio_generado', patron).orWhereILike('destinatario', patron)
      .orWhereILike('dependencia', patron).orWhereILike('generado_por', patron).orWhereIn('usuario_id', autores));
  }
  if (filtros.desde) consulta.whereRaw(`(fecha_hora AT TIME ZONE 'America/Cancun')::date >= ?::date`, [filtros.desde]);
  if (filtros.hasta) consulta.whereRaw(`(fecha_hora AT TIME ZONE 'America/Cancun')::date <= ?::date`, [filtros.hasta]);

  const [conteo, filas] = await Promise.all([
    consulta.clone().count<{ n: string }[]>('* as n'),
    consulta.clone().select<FilaFolio[]>('*')
      .orderByRaw('fecha_hora DESC NULLS LAST, num_folio DESC NULLS LAST, folio_generado DESC, destinatario')
      .limit(limit).offset((page - 1) * limit),
  ]);
  return { data: filas.map((f) => aDTO(f, directorio)), total: Number(conteo[0].n), page, limit };
}

/** Un folio actual por su número completo, o null si no está en SID. */
export async function buscarFolio(folio: string): Promise<FolioOficioDTO | null> {
  const [fila, directorio] = await Promise.all([
    consultaActuales(conexionSidEscritura()).where('f.folio_generado', folio).first<FilaFolio | undefined>(),
    cargarDirectorio(),
  ]);
  return fila ? aDTO(fila, directorio) : null;
}

/** Dependencias ya capturadas, de la más usada a la menos, para sugerirlas. */
export async function dependenciasSugeridas(): Promise<string[]> {
  const filas = await conexionSidEscritura()('folios')
    .select<{ nombre: string }[]>(conexionSidEscritura().raw('UPPER(TRIM(dependencia)) AS nombre'))
    .whereRaw(`TRIM(dependencia) <> ''`)
    .groupByRaw('1').orderByRaw('COUNT(*) DESC, 1').limit(300);
  return filas.map((f) => f.nombre);
}

// ── Generar ──────────────────────────────────────────────────────────────────

/** Genera y guarda el folio en SID. Si algo falla, el número no se consume. */
export async function generarFolio(user: AuthUser, datos: DatosNuevoFolio, ahora: Date = new Date()): Promise<FolioOficioDTO> {
  const directorio = await cargarDirectorio();
  const cuenta  = await cuentaDe(user, directorio);
  const bloqueo = motivoBloqueo(cuenta);
  if (!cuenta || bloqueo) throw new AppError(bloqueo ?? 'No se encontró tu cuenta de SID.', 403);

  const { anio } = periodoFolio(ahora);
  return conexionSidEscritura().transaction(async (trx) => {
    await trx.raw('LOCK TABLE folios IN SHARE ROW EXCLUSIVE MODE');
    const ultimo = await trx('folios').where('folio_generado', 'like', `%/${anio}`)
      .max<{ n: number | null }>('num_folio as n').first();
    const numero = Number(ultimo?.n ?? 0) + 1;
    const fechaUtc = ahora.toISOString().slice(0, 19).replace('T', ' ');

    const [{ folio_id }] = await trx('folios').insert({
      num_folio:      numero,
      usuario_id:     cuenta.sidId,
      fecha_hora:     fechaUtc,
      destinatario:   datos.destinatario,
      dependencia:    datos.dependencia,
      folio_generado: armarFolio(cuenta, numero, ahora),
      created_at:     fechaUtc,
      updated_at:     fechaUtc,
    }).returning<{ folio_id: number }[]>('folio_id');

    const fila = await consultaActuales(trx).where('f.folio_id', folio_id).first<FilaFolio>();
    return aDTO(fila, directorio);
  });
}
