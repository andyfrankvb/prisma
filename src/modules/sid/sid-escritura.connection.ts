/**
 * Conexión: base de datos de SID, con escritura
 * File: src/modules/sid/sid-escritura.connection.ts
 *
 * Los módulos que nacieron en SID (Tickets, Folios de SID, Consultas,
 * Solicitudes, Turnos, Máquinas, Incidentes) se operan desde PRISMA pero sus
 * datos viven en la base de SID: PRISMA lee, inserta y edita ahí, igual que la
 * aplicación de SID. Lo que nace en PRISMA sigue en la base de PRISMA.
 *
 * Es una conexión aparte de la de solo lectura del Visor, con su propio
 * usuario de base: ese usuario debe tener SELECT, INSERT y UPDATE solo en las
 * tablas de los módulos que se pasan a SID (nunca DELETE ni permisos de dueño).
 *
 * Variables (del entorno o, fuera de producción, del archivo `.env.sid`):
 *   · `SID_ESCRITURA_DATABASE_URL`: la base de SID con el usuario de escritura.
 *   · `SID_ESCRITURA_ESQUEMA`: el esquema donde están las tablas de SID. Vacía es
 *     `public`; en BD_CONSULTAS, donde PRISMA y SID comparten base, es `sid`.
 *   · `SID_ESCRITURA_SOLO_LECTURA=si`: la base rechaza cualquier cambio. Es para
 *     consultar datos reales desde un equipo de desarrollo sin riesgo de escribir.
 *
 * Tickets y Folios de Oficios solo existen en SID: sin esta conexión responden
 * 503, nunca caen a tablas de PRISMA.
 */
import knex, { Knex } from 'knex';
import { readFileSync, existsSync } from 'fs';
import path from 'path';
import { AppError } from '../../utils/AppError';

/** Variables que lee esta conexión. */
export type VariableSidEscritura =
  'SID_ESCRITURA_DATABASE_URL' | 'SID_ESCRITURA_ESQUEMA' | 'SID_ESCRITURA_SOLO_LECTURA';

/** Entorno del que se leen las variables; inyectable para las pruebas. */
export type EntornoSidEscritura = Partial<Record<VariableSidEscritura | 'NODE_ENV', string>>;

const VARIABLES: readonly VariableSidEscritura[] = [
  'SID_ESCRITURA_DATABASE_URL', 'SID_ESCRITURA_ESQUEMA', 'SID_ESCRITURA_SOLO_LECTURA',
];

/** Lee las variables del entorno y, fuera de producción, completa con `.env.sid`. */
function entornoSidEscritura(): EntornoSidEscritura {
  const entorno: EntornoSidEscritura = { NODE_ENV: process.env.NODE_ENV };
  for (const nombre of VARIABLES) entorno[nombre] = process.env[nombre];
  if (process.env.NODE_ENV === 'production') return entorno;

  const archivo = path.resolve(process.cwd(), '.env.sid');
  if (!existsSync(archivo)) return entorno;
  for (const linea of readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const [, nombre, valor] = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(linea) ?? [];
    if (!nombre || !(VARIABLES as readonly string[]).includes(nombre)) continue;
    // Lo que venga del entorno manda sobre el archivo.
    if (!entorno[nombre as VariableSidEscritura]?.trim()) entorno[nombre as VariableSidEscritura] = valor;
  }
  return entorno;
}

/** Convierte la URL en la configuración de `pg`. */
export function configurarSidEscritura(valor: string, soloLectura = false): Knex.PgConnectionConfig {
  try {
    const u = new URL(valor);
    const port = Number(u.port || 5432);
    const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
    if (!['postgres:', 'postgresql:'].includes(u.protocol) || !u.hostname
      || port < 1 || port > 65535 || !database || database.includes('/')
      || !u.username || u.search || u.hash) throw new Error();
    return {
      host: u.hostname.replace(/^\[|\]$/g, ''), port, database,
      user: decodeURIComponent(u.username), password: decodeURIComponent(u.password),
      application_name: 'PRISMA-sid-escritura',
      connectionTimeoutMillis: 5000,
      options: `-c jit=off -c statement_timeout=30000 -c lock_timeout=10000${soloLectura ? ' -c default_transaction_read_only=on' : ''}`,
    };
  } catch {
    throw new AppError('La conexión de escritura a la base de SID no está bien configurada (SID_ESCRITURA_DATABASE_URL).', 503);
  }
}

/**
 * Esquema de las tablas de SID. Es el único de la ruta de búsqueda: si faltara
 * una tabla, la consulta falla en vez de caer en la de PRISMA del mismo nombre.
 */
export function esquemaSidEscritura(entorno: EntornoSidEscritura = entornoSidEscritura()): string {
  const esquema = entorno.SID_ESCRITURA_ESQUEMA?.trim() || 'public';
  if (!/^[a-z_][a-z0-9_]*$/.test(esquema)) {
    throw new AppError('El esquema de la base de SID no es válido (SID_ESCRITURA_ESQUEMA).', 503);
  }
  return esquema;
}

let pool: Knex | undefined;

/** Pool de lectura y escritura a la base de SID. Lanza 503 si no está configurada. */
export function conexionSidEscritura(): Knex {
  if (pool) return pool;
  const entorno = entornoSidEscritura();
  const url = entorno.SID_ESCRITURA_DATABASE_URL?.trim();
  if (!url) throw new AppError('No hay conexión de escritura configurada a la base de SID.', 503);
  pool = knex({
    client: 'pg',
    connection: configurarSidEscritura(url, entorno.SID_ESCRITURA_SOLO_LECTURA?.trim().toLowerCase() === 'si'),
    searchPath: [esquemaSidEscritura()],
    pool: { min: 0, max: 5 },
    acquireConnectionTimeout: 10000,
    compileSqlOnError: false,
  });
  return pool;
}
