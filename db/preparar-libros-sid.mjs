/**
 * Arma el archivo de carga de los LIBROS de las secciones I y II que el SID
 * guarda en `Libros_PDF`, para entrar al Visor como Proyecto 2009 (V_SID).
 *
 * El SID tiene sus libros en dos lugares. Los de las secciones III a VII están
 * en `visor_pdf_index` y ya los trae `db/cargar-visor-sid.sql`. Estos otros
 * viven en dos tablas: `tomos1` (un renglón por libro: sección, tomo, volumen,
 * rango de inscripciones) y `libroimagen` (un renglón por página).
 *
 * Solo LEE del SID y no copia archivos: se guarda la ruta en la 175. El CSV
 * sale con el formato de `db/preparar-libros-pemr.mjs`, así que lo carga el
 * mismo script: `db/cargar-visor-libros-pemr.sql`.
 *
 * Uso:
 *   (cd /mnt/direccion_tics/SID && find Libros_PDF -type f -iname '*.pdf') > /tmp/libros_pdf.lista
 *   SID_DATABASE_URL=postgres://.../sid node db/preparar-libros-sid.mjs \
 *     --lista   /tmp/libros_pdf.lista \
 *     --salida  /tmp/libros_sid.csv \
 *     --reporte /tmp/libros_sid_reporte.csv
 *   psql "$DATABASE_URL" -f db/cargar-visor-libros-pemr.sql < /tmp/libros_sid.csv
 *
 * Opcionales:
 *   --oficina 3          preparar una sola (número de oficina del SID).
 *   --con-sin-registro   agregar también los PDF que están en la carpeta del
 *                        libro pero el SID no tiene en `libroimagen`.
 *   --tomos-leidos F     preparar SOLO los libros de esa lista, que el SID no
 *                        tiene en `tomos1`, con el tomo leído en sus sellos de
 *                        registro. CSV con encabezado:
 *                        id_oficina,id_libro,seccion,tomo,volumen
 *
 * ── Archivo ───────────────────────────────────────────────────────────────
 * El SID registra `00381.TIF`, pero lo que hay en disco es el PDF convertido:
 * `Libros_PDF/{Oficina}/{id_libro}/00381.pdf`. Solo entra una página si está
 * registrada Y su PDF aparece en --lista.
 *
 * ── PDF sin registro (--con-sin-registro) ─────────────────────────────────
 * Son páginas que el SID no muestra porque le falta el renglón. Revisadas el
 * 18/12/2026: llenan justo los huecos de la numeración (el libro 2 de Playa
 * tiene registradas 0–355 y 998–1057, y en disco sin registro 356–997). Hay
 * además un libro completo sin registrar: Benito Juárez, sección II, tomo VI.
 * Solo entran los que se llaman con su número; las copias ("Copia de 00126",
 * "00136-1") y los que repiten una página registrada se quedan fuera.
 *
 * ── Número de página ──────────────────────────────────────────────────────
 * El SID casi siempre numera desde 0 y los PEMR desde 1. Si el libro tiene
 * página 0 se recorre todo en uno, para que la primera sea la 1 en ambos. Las
 * intercaladas conservan su letra (`00147B` → "148B") y el orden de su número.
 * OJO: que dos versiones coincidan en número NO garantiza que sea la misma
 * hoja. Comparando una muestra (18/12/2026), dentro de un mismo libro la
 * diferencia con PEMR cambia de una parte a otra; ningún ajuste fijo lo
 * resuelve.
 *
 * ── Lo que se deja fuera, y queda en --reporte ────────────────────────────
 *   · Libros con páginas que no existen en `tomos1`: sin tomo ni sección.
 *   · Mismo tomo y volumen en varios libros: sus páginas chocarían en número y
 *     alguien tiene que decidir cuál corresponde.
 *   · Páginas registradas sin PDF, y PDF sin registro que no se agregaron.
 * Las observaciones de `tomos1` describen el estado físico ("Tomo en buen
 * estado"), no son del proveedor, y el Visor las mostraría como suyas: van
 * solo en el reporte.
 */
import fs from 'fs';
import { once } from 'events';
import pg from 'pg';

function argumento(nombre, porOmision = null) {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  if (porOmision !== null) return porOmision;
  console.error(`❌ Falta --${nombre}`);
  process.exit(1);
}

const LISTA    = argumento('lista');
const SALIDA   = argumento('salida');
const REPORTE  = argumento('reporte');
const PREFIJO  = argumento('prefijo', '/visor_sid').replace(/\/+$/, '');
const CAMPANIA = argumento('campania', 'V_SID');
const OFICINA  = argumento('oficina', '');
const CON_SIN_REGISTRO = process.argv.includes('--con-sin-registro');
const TOMOS_LEIDOS = argumento('tomos-leidos', '');
const SID_DATABASE_URL = process.env.SID_DATABASE_URL;
if (!SID_DATABASE_URL) { console.error('❌ Falta SID_DATABASE_URL (origen, SID).'); process.exit(1); }

/** `id_oficina` del SID → carpeta en `Libros_PDF`. La delegación oficial la pone el cargador. */
const CARPETAS = { 1: 'Chetumal', 2: 'Cancun', 3: 'Playa', 4: 'Cozumel' };
const OFICIALES = { 1: 'Chetumal', 2: 'Cancun', 3: 'Playa del Carmen', 4: 'Cozumel' };

const celda   = (v) => (/[",\n\r]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
const renglon = (...c) => c.map(celda).join(',') + '\n';
const sinExtension = (n) => n.replace(/\.[^.]*$/, '').toUpperCase();

// ── 1. Lo que hay en disco ─────────────────────────────────────────────────
/** "Cancun/284" → Map(nombre sin extensión en mayúsculas → nombre real). */
const disco = new Map();
let ajenos = 0;
for (const linea of fs.readFileSync(LISTA, 'utf8').split('\n')) {
  if (!linea) continue;
  const m = linea.match(/Libros_PDF\/([^/]+)\/(\d+)\/([^/]+\.pdf)$/i);
  if (!m) { ajenos++; continue; }
  const k = `${m[1]}/${m[2]}`;
  if (!disco.has(k)) disco.set(k, new Map());
  disco.get(k).set(sinExtension(m[3]), m[3]);
}
if (!disco.size) { console.error('❌ --lista no trae ningún PDF de Libros_PDF.'); process.exit(1); }

// ── 2. Lo que registra el SID ──────────────────────────────────────────────
const sid = new pg.Client({ connectionString: SID_DATABASE_URL });
await sid.connect();
await sid.query('SET default_transaction_read_only = on');
const { rows: catalogo } = await sid.query(`
  SELECT id_oficina, id_libro, coalesce(l.paginas, '{}') AS paginas, t.seccion, btrim(t.tomo) AS tomo, btrim(t.volumen) AS volumen,
         t.foja_inicial AS inicial, t.foja_final AS final, t.observaciones
    FROM (SELECT id_oficina, id_libro, array_agg(nombre_archivo ORDER BY nombre_archivo) AS paginas
            FROM libroimagen GROUP BY 1, 2) l
    FULL JOIN tomos1 t USING (id_libro, id_oficina)
   WHERE (l.paginas IS NOT NULL OR t.seccion IN (1, 2))
     AND ($1 = '' OR id_oficina::text = $1)
   ORDER BY 1, 2`, [OFICINA]);
await sid.end();

// Tomos leídos en los sellos: completan al SID, nunca lo contradicen.
const leidos = new Set();
if (TOMOS_LEIDOS) {
  const porLibro = new Map(catalogo.map((l) => [`${l.id_oficina}|${l.id_libro}`, l]));
  for (const linea of fs.readFileSync(TOMOS_LEIDOS, 'utf8').trim().split(/\r?\n/).slice(1)) {
    const [oficina, libro, seccion, tomo, volumen] = linea.split(',').map((c) => c.trim());
    const l = porLibro.get(`${oficina}|${libro}`);
    if (!l || l.tomo || !/^[12]$/.test(seccion) || !tomo || !/^\d{2}_\d{2}$/.test(volumen)) {
      console.error(`❌ --tomos-leidos: renglón no válido o libro que ya tiene tomo en el SID: ${linea}`);
      process.exit(1);
    }
    Object.assign(l, { seccion: Number(seccion), tomo, volumen });
    leidos.add(l);
  }
}

// Un libro sin ninguna página registrada solo cuenta si se piden los PDF sin
// registro y su carpeta tiene alguno.
const libros = catalogo.filter((l) => l.paginas.length
  || (CON_SIN_REGISTRO && disco.get(`${CARPETAS[l.id_oficina]}/${l.id_libro}`)?.size));

const llave = (l) => `${l.id_oficina}|${l.seccion}|${l.tomo.toUpperCase()}|${l.volumen}`;
const veces = new Map();
for (const l of libros) if (l.tomo) veces.set(llave(l), (veces.get(llave(l)) ?? 0) + 1);

// ── 3. Salida ──────────────────────────────────────────────────────────────
const salida  = fs.createWriteStream(SALIDA);
const reporte = fs.createWriteStream(REPORTE);
reporte.write('﻿' + renglon('resultado', 'oficina', 'id_libro', 'seccion', 'tomo', 'volumen',
  'paginas_registradas', 'paginas_cargables', 'registradas_sin_pdf', 'agregadas_sin_registro', 'pdf_sin_registro_fuera', 'observaciones_sid'));

const total = {};
let paginas = 0, nuevas = 0, sinPdf = 0, sinRegistro = 0;
for (const l of libros) {
  if (TOMOS_LEIDOS && !leidos.has(l)) continue;
  const carpeta  = CARPETAS[l.id_oficina];
  const archivos = disco.get(`${carpeta}/${l.id_libro}`) ?? new Map();
  const nombres  = l.paginas.map(sinExtension);
  const conPdf   = nombres.filter((n) => archivos.has(n));
  const registrados = new Set(nombres);
  const sinRegistrar = [...archivos.keys()].filter((n) => !registrados.has(n));
  // "000349" y "00349" son la misma página: se comparan sin ceros. Solo contra
  // las que sí tienen PDF, para que un archivo mal nombrado cubra a la que no.
  const sinCeros = (n) => n.replace(/^0+(?=\d)/, '');
  const usadas   = new Set(conPdf.map(sinCeros));
  const agregadas = CON_SIN_REGISTRO
    ? sinRegistrar.sort().filter((n) => /^\d+[A-Z]?$/.test(n) && !usadas.has(sinCeros(n)) && usadas.add(sinCeros(n)))
    : [];
  const huerfanos = sinRegistrar.length - agregadas.length;

  let resultado = 'CARGABLE';
  if (!carpeta)                       resultado = 'OFICINA DESCONOCIDA';
  else if (!l.tomo)                   resultado = 'SIN TOMO EN SID';
  else if (veces.get(llave(l)) > 1)   resultado = 'TOMO REPETIDO';
  else if (!conPdf.length && !agregadas.length) resultado = 'SIN ARCHIVOS';

  let escritas = 0;
  if (resultado === 'CARGABLE') {
    const partes = [...conPdf, ...agregadas].map((n) => ({ n, m: n.match(/^(\d+)([A-Z]?)$/) }));
    // Se decide con lo registrado, no con lo que tiene PDF: si justo falta el
    // archivo de la página 0, las demás no deben cambiar de número.
    const recorrido = (nombres.length ? nombres : agregadas).some((n) => /^0+$/.test(n)) ? 1 : 0;
    let bloque = '';
    for (const { n, m } of partes) {
      if (!m) { console.warn(`⚠️  ${carpeta}/${l.id_libro}: nombre ilegible "${n}", se omite`); continue; }
      const numero = Number(m[1]) + recorrido;
      bloque += renglon(CAMPANIA, OFICIALES[l.id_oficina], l.seccion, l.tomo, l.volumen, l.id_libro,
        `${numero}${m[2]}`, numero, l.inicial, l.final, '',
        `${PREFIJO}/Libros_PDF/${carpeta}/${l.id_libro}/${archivos.get(n)}`);
      escritas++;
    }
    if (!salida.write(bloque)) await once(salida, 'drain');
    paginas += escritas; nuevas += agregadas.length; sinPdf += nombres.length - conPdf.length; sinRegistro += huerfanos;
  }
  const t = (total[resultado] ??= { libros: 0, paginas: 0 });
  t.libros++; t.paginas += nombres.length;
  reporte.write(renglon(resultado, carpeta ?? l.id_oficina, l.id_libro, l.seccion, l.tomo, l.volumen,
    nombres.length, escritas, nombres.length - conPdf.length,
    resultado === 'CARGABLE' ? agregadas.length : 0,
    resultado === 'CARGABLE' ? huerfanos : sinRegistrar.length, l.observaciones?.trim()));
}
await Promise.all([salida, reporte].map((s) => { s.end(); return once(s, 'finish'); }));

console.table(total);
console.log(`✅ ${paginas.toLocaleString('es-MX')} páginas en ${SALIDA}`);
if (CON_SIN_REGISTRO) console.log(`   De ellas, ${nuevas.toLocaleString('es-MX')} no están registradas en el SID.`);
console.log(`   Fuera, en los libros cargables: ${sinPdf.toLocaleString('es-MX')} registradas sin PDF y ${sinRegistro.toLocaleString('es-MX')} PDF sin registro.`);
if (ajenos) console.log(`   ${ajenos} renglones de --lista no son páginas de Libros_PDF.`);
