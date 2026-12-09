/**
 * Arma el archivo de carga de los LIBROS de una campaña PEMR: una página por
 * renglón, con el comentario del proveedor sobre el libro al que pertenece.
 *
 * Hermano de `db/preparar-listados-pemr.mjs`, que hace lo mismo para las
 * inscripciones. Los libros llegan distinto y por eso tienen su propio paso:
 *
 *   · En disco: `Libro/{Municipio}/Sección N/{carpeta}/00001.pdf`, una carpeta
 *     por volumen de tomo (`0001_I_01_02`, `0002a_IIa_01_04`, `207_CCVII_01_02`) y un PDF por
 *     página. No hay asignación: la identidad es tomo + volumen + página.
 *
 *   · En Excel: el "Listado General de Secciones - {Municipio}.xlsx", que
 *     viene en la carpeta `Listados` de Inscripciones. Tiene un renglón por
 *     CARPETA (no por página) con el rango de inscripciones que abarca y las
 *     observaciones del proveedor sobre el libro físico ("EMPASTADO EN
 *     DESORDEN", "SUBDIVISIÓN"…). El Excel no enumera las páginas: esas salen
 *     del disco.
 *
 * Uso:
 *   node db/preparar-libros-pemr.mjs \
 *     --listados "/ruta/Listados pem2025"            (busca "Listado General*.xlsx" adentro, recursivo)
 *     --acervo   "/mnt/direccion_tics/SID/VISOR/PEM2025/Libro" \
 *     --prefijo  "/visor_sid/VISOR/PEM2025/Libro" \
 *     --campania V_PEMR2025 \
 *     --salida   /tmp/libros_pemr2025.csv
 *
 * Opcionales:
 *   --lista   archivo con una ruta por renglón (un `find` ya hecho), relativa a
 *             --acervo o absoluta bajo él, en vez de recorrer desde aquí.
 *   --montaje carpeta donde está montado el prefijo (`/app/storage` en el
 *             contenedor de la API). Con ella cada carpeta de sección se
 *             resuelve contra el disco en su forma Unicode real.
 *
 * ── Por qué --montaje ─────────────────────────────────────────────────────
 * En la 175 los nombres con acento NO son uniformes. En la rama de libros de
 * PEMR 2025 todas las carpetas "Sección …" y "Othón P. Blanco" están en NFD
 * (letra + acento combinante), incluso dentro de Cozumel; un montaje CIFS
 * compara byte a byte y una ruta en NFC no abre. Los nombres de carpeta de
 * tomo y de página son ASCII, así que basta resolver UNA vez cada carpeta de
 * sección (unas diez comprobaciones, no 668 mil). En el servidor de Linux,
 * recorriendo con --acervo, los nombres ya salen con sus bytes reales.
 *
 * ── Cancelaciones ─────────────────────────────────────────────────────────
 * `Libro/Cozumel/Cancelaciones` no es una sección registral, pero el Visor
 * organiza todo por `visor_secciones`: entra en el renglón "Cancelaciones",
 * que en pantalla no lleva número (ver la migración
 * 2026-12-09_visor_seccion_cancelaciones.sql). Sus carpetas no
 * llevan número romano sino consecutivo y año (`0002_01_07_1993`): el tomo es
 * el consecutivo sin ceros ("2") y el volumen el de siempre. El comentario del
 * Listado es el periodo que cubre el libro ("Marzo 1993 - Junio 1993").
 *
 * ── Número de foja ────────────────────────────────────────────────────────
 * La foja es el número de página, como en el SID ("211"). Cuando el nombre no
 * es un número limpio, o dos archivos darían el mismo número, se guarda el
 * nombre literal sin extensión para no perder ninguno: en Cancelaciones hay
 * `00211 (1).pdf`, `(2)` y `(3)` —tres páginas distintas— y `0607.pdf` junto
 * a `00607.pdf`, también distintos. El orden sí es el número, así quedan
 * junto a su página.
 *
 * Columnas del CSV, en este orden:
 *   campania, municipio, seccion_num, tomo, volumen, carpeta, numero_foja,
 *   orden, inscripcion_inicial, inscripcion_final, observaciones, ruta_storage
 */
import fs   from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';

function argumento(nombre, porOmision = null) {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  if (porOmision !== null) return porOmision;
  console.error(`❌ Falta --${nombre}`);
  process.exit(1);
}

const DIR_LISTADOS = argumento('listados');
const DIR_ACERVO   = argumento('acervo');
const PREFIJO      = argumento('prefijo').replace(/\/+$/, '');
const CAMPANIA     = argumento('campania');
const SALIDA       = argumento('salida');
const LISTA        = argumento('lista', '');
const MONTAJE      = argumento('montaje', '');
/**
 * Opcional: CSV con los libros del Listado General que no tienen páginas
 * ("FÍSICAMENTE NO SE ENCONTRÓ EL TOMO"), para mostrar el dictamen aunque no
 * haya qué abrir. Lo carga `db/cargar-visor-pemr-sin-archivo.sql`, con
 * tipo = 'libro' y el mismo formato que el de inscripciones.
 */
const SALIDA_SIN_ARCHIVO = argumento('salida-sin-archivo', '');

const ROMANOS = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7 };

/**
 * `visor_secciones.numero` de "Cancelaciones": clave interna, no se muestra
 * (ver la migración 2026-12-09_visor_seccion_cancelaciones.sql).
 */
const SECCION_CANCELACIONES = 99;

/** "Sección IV" / "Seccion V" / "Cancelaciones" → 4 / 5 / 99. Otra cosa → null. */
function numeroSeccion(nombre) {
  const n = nombre.normalize('NFC').trim();
  if (/^cancelaciones$/i.test(n)) return SECCION_CANCELACIONES;
  const m = n.match(/^secci[oó]n\s+([IVX]+)$/i);
  return m ? (ROMANOS[m[1].toUpperCase()] ?? null) : null;
}

/**
 * `0001_I_01_02` / `207_CCVII_01_02` → { tomo, volumen }.
 * Acepta guion en el volumen: en Cozumel hay una carpeta `0020_XX_01-02`
 * (272 páginas) que el Listado registra como `0020_XX_01_02`.
 */
function partirCarpeta(nombre, seccion) {
  const c = nombre.normalize('NFC').trim();
  if (seccion === SECCION_CANCELACIONES) {
    // `0002_01_07_1993`, `0014_01_01_ 1998 - 1999`: consecutivo, volumen, año.
    const m = c.match(/^(\d+)_(\d{2})_(\d{2})_/);
    return m ? { tomo: String(parseInt(m[1], 10)), volumen: `${m[2]}_${m[3]}` } : null;
  }
  const m = c.match(/^\d+[A-Za-z]*_(.+)_(\d{2})[_-](\d{2})$/);
  return m ? { tomo: m[1], volumen: `${m[2]}_${m[3]}` } : null;
}

/**
 * Llave carpeta ↔ renglón del Listado: municipio, sección, tomo y volumen ya
 * leídos de la carpeta. Así no estorban las diferencias de captura entre disco
 * y Excel: guion en el volumen, ceros a la izquierda del arábigo (`0001_I_01_01`
 * contra `1_I_01_01`) o espacios en el año de Cancelaciones (`1998-1999`
 * contra ` 1998 - 1999`).
 */
const clave = (municipio, seccion, tv) =>
  `${municipio.normalize('NFC').toLowerCase()}|${seccion}|${tv.tomo.toUpperCase()}|${tv.volumen}`;

/** Texto de celda, ya sea valor simple, fórmula o texto enriquecido. */
function texto(celda) {
  const v = celda?.value;
  if (v == null) return '';
  if (typeof v === 'object' && Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('').trim();
  if (typeof v === 'object' && v.result !== undefined) return String(v.result).trim();
  return String(v).trim();
}

function buscarListadosGenerales(dir) {
  const encontrados = [];
  (function recorrer(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) recorrer(p);
      else if (/^Listado General.*\.xlsx$/i.test(e.name.normalize('NFC')) && !e.name.startsWith('~$')) encontrados.push(p);
    }
  })(dir);
  return encontrados.sort();
}

/** Carpeta → { inicial, final, observaciones }, de todos los Listados Generales. */
async function leerListados() {
  const porCarpeta = new Map();
  const archivos = buscarListadosGenerales(DIR_LISTADOS);
  if (!archivos.length) {
    console.error(`❌ No hay "Listado General*.xlsx" bajo ${DIR_LISTADOS}`);
    process.exit(1);
  }
  for (const archivo of archivos) {
    const municipio = path.basename(archivo).normalize('NFC').match(/-\s*(.+)\.xlsx$/i)?.[1]?.trim();
    if (!municipio) { console.warn(`⚠️  No se reconoce el municipio en ${archivo}`); continue; }
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(archivo);
    for (const hoja of wb.worksheets) {
      const seccion = numeroSeccion(hoja.name);
      if (!seccion) continue;
      const enc = hoja.getRow(1).values.map((c) => String(c ?? '').normalize('NFC').trim().toUpperCase());
      const col = (re) => enc.findIndex((c) => re.test(c));
      const cCarpeta = col(/^CARPETA/), cIni = col(/INICIAL$/), cFin = col(/FINAL$/), cObs = col(/^OBSERVACIONES/);
      if (cCarpeta < 0) { console.warn(`⚠️  ${path.basename(archivo)} · "${hoja.name}": sin columna CARPETA, se omite`); continue; }
      hoja.eachRow((fila, n) => {
        if (n === 1) return;
        const carpeta = texto(fila.getCell(cCarpeta));
        if (!carpeta) return;
        const tv = partirCarpeta(carpeta, seccion);
        if (!tv) { console.warn(`⚠️  ${path.basename(archivo)} · "${hoja.name}": carpeta ilegible "${carpeta}"`); return; }
        const k = clave(municipio, seccion, tv);
        const entero = (c) => { const v = parseInt(texto(fila.getCell(c)), 10); return Number.isInteger(v) ? v : ''; };
        const info = {
          municipio, seccion, carpeta, tv,
          inicial: cIni >= 0 ? entero(cIni) : '',
          final:   cFin >= 0 ? entero(cFin) : '',
          observaciones: cObs >= 0 ? texto(fila.getCell(cObs)) : '',
        };
        // Cuando varios volúmenes físicos quedaron en UNA carpeta digital
        // (Othón CCCI y CCCII: 4 volúmenes; CCLXXXII: 3; CDXV: 2), el Listado
        // repite la misma carpeta en un renglón por volumen físico, con el
        // mismo rango y comentario. Solo se avisa si los repetidos difieren.
        const previo = porCarpeta.get(k);
        if (previo && (previo.inicial !== info.inicial || previo.final !== info.final || previo.observaciones !== info.observaciones)) {
          console.warn(`⚠️  ${path.basename(archivo)} · "${hoja.name}": "${carpeta}" aparece varias veces con datos distintos; se toma el último`);
        }
        porCarpeta.set(k, info);
      });
    }
  }
  console.log(`📑 ${porCarpeta.size.toLocaleString('es-MX')} carpetas en ${archivos.length} Listado(s) General(es).`);
  return porCarpeta;
}

/** Rutas relativas a --acervo de cada PDF: `{municipio}/{sección}/{carpeta}/{página}.pdf`. */
function listarPaginas() {
  if (LISTA) {
    return fs.readFileSync(LISTA, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
      .map((r) => (r.startsWith(DIR_ACERVO) ? path.relative(DIR_ACERVO, r) : r));
  }
  const rutas = [];
  for (const m of fs.readdirSync(DIR_ACERVO, { withFileTypes: true })) {
    if (!m.isDirectory()) continue;
    for (const s of fs.readdirSync(path.join(DIR_ACERVO, m.name), { withFileTypes: true })) {
      if (!s.isDirectory() || !numeroSeccion(s.name)) continue;
      const dirSeccion = path.join(DIR_ACERVO, m.name, s.name);
      for (const c of fs.readdirSync(dirSeccion, { withFileTypes: true })) {
        if (!c.isDirectory()) continue;
        for (const p of fs.readdirSync(path.join(dirSeccion, c.name))) {
          rutas.push([m.name, s.name, c.name, p].join('/'));
        }
      }
    }
  }
  return rutas;
}

/** Cache por carpeta de sección: el prefijo `{municipio}/{sección}` tal como está en disco. */
const formaSeccion = new Map();
function seccionEnDisco(municipio, seccion) {
  const k = `${municipio}/${seccion}`;
  if (formaSeccion.has(k)) return formaSeccion.get(k);
  let resuelta = k;
  if (MONTAJE) {
    const base = path.join(MONTAJE, PREFIJO);
    resuelta = [k.normalize('NFC'), k.normalize('NFD')].find((f) => fs.existsSync(path.join(base, f))) ?? null;
  }
  formaSeccion.set(k, resuelta);
  return resuelta;
}

async function main() {
  if (!LISTA && !fs.existsSync(DIR_ACERVO)) {
    console.error(`❌ No existe el acervo: ${DIR_ACERVO}  (¿está montada la 175?)`);
    process.exit(1);
  }
  const listados = await leerListados();

  console.log(LISTA ? `📂 Leyendo ${LISTA} …` : `📂 Recorriendo ${DIR_ACERVO} …`);
  const rutas = listarPaginas();
  console.log(`   ${rutas.length.toLocaleString('es-MX')} archivos.`);

  // Respaldo por tomo: si la carpeta no coincide en volumen con ningún
  // renglón, pero el tomo tiene UN solo renglón en el Listado, es ese. Pasa
  // en Othón CCLXXXII: tres volúmenes físicos en la carpeta `…_01_01` que el
  // Listado anotó como `…_01_03`.
  const porTomo = new Map();
  for (const [k, v] of listados) {
    const t = k.slice(0, k.lastIndexOf('|'));
    porTomo.set(t, [...(porTomo.get(t) ?? []), k]);
  }
  const usadas = new Set();
  const porRespaldo = new Set();

  const renglones = [];
  const sinSeccion = new Map();   // carpetas que no son sección ni Cancelaciones
  const raros = [];               // nombres que no siguen el patrón
  const sinListar = new Set();    // carpetas en disco que el Listado no menciona
  const conPaginas = new Set();
  const seccionPerdida = new Set();

  for (const rel of rutas) {
    const partes = rel.split('/');
    if (partes.length !== 4) { raros.push(rel); continue; }
    const [municipio, dirSeccion, carpeta, archivo] = partes;
    const seccion = numeroSeccion(dirSeccion);
    if (!seccion) { sinSeccion.set(`${municipio}/${dirSeccion}`, (sinSeccion.get(`${municipio}/${dirSeccion}`) ?? 0) + 1); continue; }
    const tv  = partirCarpeta(carpeta, seccion);
    const pag = archivo.match(/^(\d+)(.*)\.pdf$/i);
    if (!tv || !pag) { raros.push(rel); continue; }

    const enDisco = seccionEnDisco(municipio, dirSeccion);
    if (!enDisco) { seccionPerdida.add(`${municipio}/${dirSeccion}`); continue; }

    const k = clave(municipio, seccion, tv);
    let info = listados.get(k);
    if (info) usadas.add(k);
    else {
      const candidatas = porTomo.get(k.slice(0, k.lastIndexOf('|'))) ?? [];
      if (candidatas.length === 1) {
        info = listados.get(candidatas[0]);
        usadas.add(candidatas[0]);
        porRespaldo.add(`${municipio}/${dirSeccion}/${carpeta} ↔ ${info.carpeta}`.normalize('NFC'));
      } else {
        sinListar.add(`${municipio}/${dirSeccion}/${carpeta}`.normalize('NFC'));
      }
    }
    conPaginas.add(k);

    renglones.push({
      fila: [CAMPANIA, municipio.normalize('NFC'), seccion, tv.tomo, tv.volumen, carpeta],
      volumen: `${k}|${carpeta}`,
      orden: parseInt(pag[1], 10),
      limpio: pag[2] === '' ? pag[1] : null,   // solo dígitos
      literal: archivo.replace(/\.pdf$/i, ''),
      resto: [info?.inicial ?? '', info?.final ?? '', info?.observaciones ?? '', `${PREFIJO}/${enDisco}/${carpeta}/${archivo}`],
    });
  }

  // Número de foja (ver encabezado). Por carpeta y número de página, el nombre
  // de solo dígitos más largo —el de 5 cifras del proveedor— se queda con el
  // número; cualquier otro que caiga en el mismo número va con su nombre.
  const grupos = new Map();
  for (const r of renglones) {
    const g = `${r.volumen}|${r.orden}`;
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(r);
  }
  const literales = [];
  for (const grupo of grupos.values()) {
    const dueno = grupo.filter((r) => r.limpio).sort((a, b) => b.limpio.length - a.limpio.length)[0];
    for (const r of grupo) {
      r.foja = r === dueno ? String(r.orden) : r.literal;
      if (r !== dueno) literales.push(`${r.fila[5]}/${r.literal}`);
    }
  }

  const escapar = (v) => `"${String(v).replace(/"/g, '""')}"`;
  fs.writeFileSync(SALIDA, renglones
    .map((r) => [...r.fila, r.foja, r.orden, ...r.resto].map(escapar).join(','))
    .join('\n') + '\n');

  const sinEntregar = [...listados.entries()].filter(([k]) => !usadas.has(k)).map(([, v]) => v);
  if (SALIDA_SIN_ARCHIVO) {
    fs.writeFileSync(SALIDA_SIN_ARCHIVO, sinEntregar
      .map((v) => ['libro', CAMPANIA, v.municipio, v.seccion, '', v.tv.tomo, v.tv.volumen, '', v.observaciones, v.inicial, v.final].map(escapar).join(','))
      .join('\n') + '\n');
  }
  const conComentario = new Set(renglones.filter((r) => r.resto[2]).map((r) => r.volumen));
  const porSeccion = new Map();
  for (const r of renglones) porSeccion.set(r.fila[2], (porSeccion.get(r.fila[2]) ?? 0) + 1);

  console.log('─'.repeat(66));
  console.log(`✅ Páginas para cargar       : ${renglones.length.toLocaleString('es-MX')}  → ${SALIDA}`);
  console.log(`   Carpetas (volúmenes)      : ${conPaginas.size.toLocaleString('es-MX')}  (${conComentario.size} con comentario del proveedor)`);
  for (const [sec, n] of [...porSeccion].sort((a, b) => a[0] - b[0])) {
    console.log(`     ${sec === SECCION_CANCELACIONES ? 'Cancelaciones' : `sección ${sec}`}: ${n.toLocaleString('es-MX')}`);
  }
  if (literales.length)    console.log(`   Fojas con nombre literal  : ${literales.length}  (${literales.slice(0, 10).join(', ')}${literales.length > 10 ? ', …' : ''})`);
  for (const [k, n] of sinSeccion) console.log(`   Omitido, sin sección      : ${k}  (${n.toLocaleString('es-MX')} archivos)`);
  for (const c of porRespaldo) console.log(`   Emparejada por tomo       : ${c}`);
  if (sinListar.size)      console.log(`   En disco y no en Listado  : ${sinListar.size}  ← se cargan sin comentario`);
  for (const c of [...sinListar].slice(0, 10)) console.log(`     · ${c}`);
  if (sinEntregar.length)  console.log(`   En Listado y sin páginas  : ${sinEntregar.length}`);
  for (const v of sinEntregar.slice(0, 15)) console.log(`     · ${v.municipio} S${v.seccion} ${v.carpeta}${v.observaciones ? `  [${v.observaciones}]` : ''}`);
  if (raros.length)        console.log(`   Nombres fuera de patrón   : ${raros.length}  ← no se cargan`);
  for (const r of raros.slice(0, 10)) console.log(`     · ${r}`);
  if (seccionPerdida.size) console.log(`   Sección no hallada en el montaje: ${[...seccionPerdida].join(', ')}  ← no se cargan`);
}

main().catch((e) => { console.error('❌ ' + (e.message ?? e)); process.exit(1); });
