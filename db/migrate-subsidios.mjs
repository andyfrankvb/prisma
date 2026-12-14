/** Migración dirigida de Subsidios. Solo usa DATABASE_URL de la API.
 * node db/migrate-subsidios.mjs --check  (predeterminado, solo lectura)
 * node db/migrate-subsidios.mjs --apply
 * No ejecuta baseline, semillas, migraciones ajenas ni asignaciones de usuarios. */
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import pg from 'pg';

export const MIGRACIONES = ['2026-12-11_subsidios_constancias.sql', '2026-12-14_subsidios_cancelaciones.sql'];
const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../infra/postgres/migrations');
const REQUIRED = {
  usuarios: ['id'],
  modulos: ['id', 'clave', 'nombre_display', 'descripcion', 'activo', 'orden'],
  usuario_modulos: ['usuario_id', 'modulo_id'],
};
async function inspeccionar(client) {
  const { rows } = await client.query(`SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema='public' AND table_name=ANY($1::text[])`, [Object.keys(REQUIRED)]);
  for (const [tabla, columnas] of Object.entries(REQUIRED)) for (const col of columnas)
    if (!rows.some(r => r.table_name === tabla && r.column_name === col)) throw new Error(`Falta ${tabla}.${col}; se requiere la base principal de PRISMA ya instalada.`);
  const ledger = (await client.query("SELECT to_regclass('public.schema_migrations') AS tabla")).rows[0].tabla;
  const applied = ledger ? (await client.query('SELECT filename FROM public.schema_migrations WHERE filename=ANY($1::text[])', [MIGRACIONES])).rows.map(r => r.filename) : [];
  if (applied.includes(MIGRACIONES[1]) && !applied.includes(MIGRACIONES[0])) throw new Error('Registro de migraciones inconsistente: cancelaciones sin constancias. Requiere revisión.');
  return { aplicadas: applied, pendientes: MIGRACIONES.filter(f => !applied.includes(f)) };
}
export async function migrarSubsidios(client, { aplicar = false } = {}) {
  // Leer y verificar los dos archivos ANTES de abrir cualquier transacción con cambios.
  const sql = new Map(MIGRACIONES.map(f => [f, readFileSync(path.join(dir, f), 'utf8')]));
  await client.query('BEGIN');
  try {
    if (aplicar) {
      await client.query("SET LOCAL lock_timeout='15s'");
      await client.query("SET LOCAL statement_timeout='120s'");
      await client.query('SELECT pg_advisory_xact_lock(26121108)');
    } else await client.query('SET TRANSACTION READ ONLY');
    await client.query('SET LOCAL search_path TO public');
    const estado = await inspeccionar(client);
    if (aplicar && estado.pendientes.length) {
      await client.query(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
        filename text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
      for (const nombre of estado.pendientes) {
        await client.query(sql.get(nombre));
        await client.query('INSERT INTO public.schema_migrations(filename) VALUES ($1)', [nombre]);
      }
    }
    // Si el registro afirma que ya se aplicaron, confirmar que existe la estructura.
    if (aplicar || !estado.pendientes.length) {
      for (const tabla of ['subsidios_estado','subsidios_cargas','subsidios_solicitudes','subsidios_procedencia']) {
        if (!(await client.query('SELECT to_regclass($1) AS tabla', [`public.${tabla}`])).rows[0].tabla)
          throw new Error(`El registro de migraciones no coincide: falta ${tabla}.`);
      }
      const cols = (await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='subsidios_solicitudes'")).rows.map(r => r.column_name);
      if (!cols.includes('codigo_acto') || !cols.includes('detalle_referencias')) throw new Error('La estructura de cancelaciones está incompleta.');
    }
    await client.query('COMMIT');
    return { modo: aplicar ? 'aplicar' : 'verificar', ...estado, pendientes: aplicar ? [] : estado.pendientes,
      aplicadas_ahora: aplicar ? estado.pendientes : [] };
  } catch (e) { await client.query('ROLLBACK'); throw e; }
}
async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some(a => !['--check', '--apply'].includes(a))) throw new Error('Uso: node db/migrate-subsidios.mjs [--check|--apply]');
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL de la API. No se ejecutó ninguna migración.');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 10000 });
  await client.connect();
  try {
    const result = await migrarSubsidios(client, { aplicar: args.includes('--apply') });
    console.log(JSON.stringify(result, null, 2));
  } finally { await client.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => { console.error('No se completó la migración de Subsidios. Revisa los prerrequisitos y permisos de la base principal. No se muestran credenciales ni cadenas de conexión.'); process.exitCode = 1; });
}
