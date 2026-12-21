/**
 * Arma los archivos de carga de una campaña PEMR que llegó SIN listados del
 * proveedor: PEMR 2023 y PEMR 2024. La campaña la dice la CARPETA de la 175
 * (`VISOR/PEM2023`, `VISOR/PEM2024`), no una base de datos: SID nunca registró
 * estos proyectos.
 *
 * Hermano de `preparar-listados-pemr.mjs` (inscripciones) y
 * `preparar-libros-pemr.mjs` (libros), que hacen lo mismo para PEMR 2025 a
 * partir de sus Excel. Aquí no hay Excel: todo sale de rutas y nombres, y por
 * eso no hay estatus ni observaciones del proveedor. Escribe los MISMOS dos
 * CSV que aquéllos, así que se cargan con los mismos cargadores:
 *
 *   --salida-inscripciones → db/cargar-visor-pemr.sql
 *   --salida-libros        → db/cargar-visor-libros-pemr.sql
 *
 * ── Cómo vienen las carpetas ─────────────────────────────────────────────
 *   PEM2023/{CHETUMAL|COZUMEL}/INSCRIPCIONES/Sección I/XXII-01-01-01_01-0001_0643/XXII-01-01-01_01-0193.pdf
 *   PEM2023/{CHETUMAL|COZUMEL}/LIBRO/Sección I/XL-01-01-01_01-0001_0731/00173.pdf
 *   PEM2024/Benito Juárez/Inscripciones/CCXCVII-01-02-01_01-0071.pdf
 *   PEM2024/Benito Juárez/Libros/XVa-01-02-01_01-0184.pdf
 *
 * Un archivo cuyo nombre es una asignación (`TOMO-SS-OO-VV_VV-INSC`) es una
 * INSCRIPCIÓN, esté en la carpeta que esté: la de `PEM2024/…/Libros` no trae
 * páginas sino inscripciones con su nombre, y ninguna se repite con las de
 * `Inscripciones`. Un archivo de solo dígitos dentro de una carpeta de tomo
 * (`XL-01-01-01_01-0001_0731/00173.pdf`) es una PÁGINA de libro.
 *
 * ── Volumen: manda el NOMBRE del archivo ──────────────────────────────────
 * En PEMR 2025 mandaba la carpeta porque cada carpeta era un volumen. Aquí no:
 * `XLVIIa-01-01-01_07-0001_1864` guarda los siete volúmenes del tomo, y sus
 * archivos dicen cuál es cada uno (`XLVIIa-01-01-05_07-1254`). De 52,128
 * inscripciones, 80 tienen la carpeta distinta del nombre; el nombre es el
 * documento.
 *
 * Uso (en el servidor, donde `find` lee la 175 con sus bytes reales):
 *   find /mnt/direccion_tics/SID/VISOR/PEM2023 /mnt/direccion_tics/SID/VISOR/PEM2024 \
 *        -type f -iname '*.pdf' > /tmp/pem2324.txt
 *   node db/preparar-carpetas-pem.mjs \
 *     --lista   /tmp/pem2324.txt \
 *     --acervo  /mnt/direccion_tics/SID/VISOR \
 *     --prefijo /visor_sid/VISOR \
 *     --salida-inscripciones /tmp/pem2324_inscripciones.csv \
 *     --salida-libros        /tmp/pem2324_libros.csv
 *
 * `--lista` lleva una ruta por renglón, absoluta bajo `--acervo` o ya relativa
 * a él (`PEM2023/…`). Solo lee: no toca la base ni los archivos.
 */
import fs   from 'fs';
import path from 'path';

function argumento(nombre, porOmision = null) {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  if (porOmision !== null) return porOmision;
  console.error(`❌ Falta --${nombre}`);
  process.exit(1);
}

const LISTA       = argumento('lista');
const DIR_ACERVO  = argumento('acervo', '').replace(/\/+$/, '');
const PREFIJO     = argumento('prefijo').replace(/\/+$/, '');
const SALIDA_INSC = argumento('salida-inscripciones');
const SALIDA_LIB  = argumento('salida-libros');

/** Carpeta de la 175 → clave en `visor_campanias`. PEMR 2025 va por sus Excel. */
const CAMPANIAS = { PEM2023: 'V_PEM2023', PEM2024: 'V_PEM2024' };

/**
 * `XXII-01-01-01_01-0193` → { tomo, volumen }. También acepta el volumen
 * escrito con guion (`IV-01-02-01-01-0233`, uno solo en PEMR 2024) y lo
 * devuelve ya corregido en la asignación.
 */
function partirAsignacion(base) {
  const m = base.match(/^(.+?)-(\d{2})-(\d{2})-(\d{2})[_-](\d{2})-(.+)$/);
  if (!m) return null;
  const volumen = `${m[4]}_${m[5]}`;
  return { tomo: m[1].trim(), volumen, asignacion: `${m[1]}-${m[2]}-${m[3]}-${volumen}-${m[6]}` };
}

/** `XL-01-01-01_01-0001_0731` / `I-02-04-01_01_0001_0074` / `IIIV-01-01-01_01-0365-0737`. */
function partirCarpetaLibro(nombre) {
  const m = nombre.normalize('NFC').trim().match(/^(.+?)-(\d{2})-(\d{2})-(\d{2})_(\d{2})[-_](\d+)[-_](\d+)$/);
  if (!m) return null;
  return {
    tomo: m[1], seccion: parseInt(m[2], 10), volumen: `${m[4]}_${m[5]}`,
    inicial: parseInt(m[6], 10), final: parseInt(m[7], 10),
  };
}

const escapar = (v) => `"${String(v).replace(/"/g, '""')}"`;

function main() {
  const rutas = fs.readFileSync(LISTA, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
    .map((r) => (DIR_ACERVO && r.startsWith(`${DIR_ACERVO}/`) ? r.slice(DIR_ACERVO.length + 1) : r));
  console.log(`📂 ${rutas.length.toLocaleString('es-MX')} archivos en ${LISTA}`);

  const inscripciones = [];
  const paginas = [];
  const raros = [];
  const otrasCampanias = new Map();
  const asignacionesVistas = new Map();
  const repetidas = [];

  for (const rel of rutas) {
    const partes = rel.split('/');
    const campania = CAMPANIAS[partes[0]];
    if (!campania) { otrasCampanias.set(partes[0], (otrasCampanias.get(partes[0]) ?? 0) + 1); continue; }
    const municipio = partes[1]?.normalize('NFC') ?? '';
    const archivo = partes[partes.length - 1];
    if (!/\.pdf$/i.test(archivo) || partes.length < 4) { raros.push(rel); continue; }
    const base = archivo.replace(/\.pdf$/i, '');
    const ruta = `${PREFIJO}/${rel}`;

    const insc = partirAsignacion(base);
    if (insc) {
      const clave = `${campania}|${insc.asignacion.toLowerCase()}`;
      // Mismo formato que preparar-listados-pemr.mjs; sin dictamen del proveedor.
      const fila = [campania, insc.asignacion, insc.tomo, insc.volumen, '', '', ruta];
      const previa = asignacionesVistas.get(clave);
      if (previa) {
        // Dos archivos con la misma asignación: se queda el que ya se llama
        // así (`IV-01-02-01_01-0233` le gana a `IV-01-02-01-01-0233`).
        const bienNombrado = (r) => path.basename(r).replace(/\.pdf$/i, '') === insc.asignacion;
        if (bienNombrado(rel) && !bienNombrado(previa.rel)) {
          repetidas.push(`${rel}  (se descarta ${previa.rel})`);
          inscripciones[previa.indice] = fila;
          asignacionesVistas.set(clave, { rel, indice: previa.indice });
        } else {
          repetidas.push(`${previa.rel}  (se descarta ${rel})`);
        }
        continue;
      }
      asignacionesVistas.set(clave, { rel, indice: inscripciones.length });
      inscripciones.push(fila);
      continue;
    }

    const pag = base.match(/^(\d+)(.*)$/);
    const carpeta = partes[partes.length - 2];
    const libro = partirCarpetaLibro(carpeta);
    if (pag && libro) {
      paginas.push({
        fila: [campania, municipio, libro.seccion, libro.tomo, libro.volumen, carpeta],
        grupo: `${campania}|${municipio}|${carpeta}`,
        orden: parseInt(pag[1], 10),
        limpio: pag[2] === '' ? pag[1] : null,
        literal: base,
        resto: [libro.inicial, libro.final, '', ruta],
      });
      continue;
    }
    raros.push(rel);
  }

  // Número de foja: como en preparar-libros-pemr.mjs, el número de página; si
  // dos archivos caen en el mismo número, el de solo dígitos más largo se lo
  // queda y los demás van con su nombre literal, para no perder ninguno.
  const grupos = new Map();
  for (const p of paginas) {
    const g = `${p.grupo}|${p.orden}`;
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(p);
  }
  const literales = [];
  for (const grupo of grupos.values()) {
    const dueno = grupo.filter((p) => p.limpio).sort((a, b) => b.limpio.length - a.limpio.length)[0];
    for (const p of grupo) {
      p.foja = p === dueno ? String(p.orden) : p.literal;
      if (p !== dueno) literales.push(`${p.fila[5]}/${p.literal}`);
    }
  }

  fs.writeFileSync(SALIDA_INSC, inscripciones.map((f) => f.map(escapar).join(',')).join('\n') + '\n');
  fs.writeFileSync(SALIDA_LIB, paginas
    .map((p) => [...p.fila, p.foja, p.orden, ...p.resto].map(escapar).join(','))
    .join('\n') + '\n');

  const contar = (filas, campo) => filas.reduce((m, f) => m.set(campo(f), (m.get(campo(f)) ?? 0) + 1), new Map());
  console.log('─'.repeat(66));
  console.log(`✅ Inscripciones : ${inscripciones.length.toLocaleString('es-MX')}  → ${SALIDA_INSC}`);
  for (const [k, n] of contar(inscripciones, (f) => `${f[0]} · ${f[6].split('/')[3]}`)) console.log(`     ${k}: ${n.toLocaleString('es-MX')}`);
  console.log(`✅ Páginas       : ${paginas.length.toLocaleString('es-MX')}  → ${SALIDA_LIB}`);
  for (const [k, n] of contar(paginas, (p) => `${p.fila[0]} · ${p.fila[1]} · sección ${p.fila[2]}`)) console.log(`     ${k}: ${n.toLocaleString('es-MX')}`);
  console.log(`   Volúmenes de libro: ${new Set(paginas.map((p) => `${p.fila[0]}|${p.fila[1]}|${p.fila[2]}|${p.fila[3]}|${p.fila[4]}`)).size}`);
  if (literales.length) console.log(`   Fojas con nombre literal: ${literales.length}  (${literales.slice(0, 8).join(', ')}${literales.length > 8 ? ', …' : ''})`);
  if (repetidas.length) console.log(`   Asignación repetida en la campaña: ${repetidas.length}  ← se carga una`);
  for (const r of repetidas.slice(0, 10)) console.log(`     · ${r}`);
  for (const [c, n] of otrasCampanias) console.log(`   Omitido, carpeta sin campaña: ${c}  (${n.toLocaleString('es-MX')})`);
  if (raros.length) console.log(`   Nombres fuera de patrón: ${raros.length}  ← no se cargan`);
  for (const r of raros.slice(0, 15)) console.log(`     · ${r}`);
}

main();
