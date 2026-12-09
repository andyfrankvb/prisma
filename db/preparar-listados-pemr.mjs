/**
 * Arma el archivo de carga de una campaña PEMR, a partir de lo que entrega el
 * proveedor: unos libros de Excel y una carpeta de PDF.
 *
 * Uso:
 *   node db/preparar-listados-pemr.mjs \
 *     --listados "/ruta/a/Listados cozumel" \
 *     --acervo   "/Volumes/direccion_tics/SID/VISOR/PEM2025" \
 *     --prefijo  "/visor_sid/VISOR/PEM2025" \
 *     --campania V_PEMR2025 \
 *     --salida   /tmp/pemr2025.csv
 *
 * ── Por qué hace falta un paso previo ──────────────────────────────────────
 * A diferencia del acervo del SID, aquí no hay catálogo en una base: hay libros
 * de Excel con varias hojas cada uno y una carpeta de archivos. Este script los
 * concilia y deja un CSV plano que `db/cargar-visor-pemr.sql` carga de un solo
 * golpe.
 *
 * ── Qué concilia ──────────────────────────────────────────────────────────
 * El listado dice qué inscripciones debería haber; el disco dice cuáles
 * llegaron. Solo se exportan las que tienen archivo, y al final se reporta el
 * resto separando dos casos muy distintos:
 *
 *   · Las que el proveedor marcó INEXISTENTE no son un error: documentó que ese
 *     registro no está en el archivo digital.
 *   · Cualquier otra ausencia sí es un hueco que hay que reclamar o volver a
 *     copiar.
 *
 * ── Lo que NO hace: copiar archivos ───────────────────────────────────────
 * Solo lee nombres y arma rutas relativas al punto de montaje. Los PDF se
 * quedan donde están.
 */
import fs   from 'fs';
import path from 'path';
import ExcelJS from 'exceljs';

/** Columnas del listado detallado del proveedor, en su orden. */
const COLUMNAS = ['TOMO', 'VOLUMEN', 'ASIGNACIÓN', 'ESTATUS', 'OBSERVACIONES'];

/** Celdas que Excel dejó rotas: una fórmula que perdió su referencia. */
const CELDA_ROTA = '#REF!';

function argumento(nombre, porOmision = null) {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  if (porOmision !== null) return porOmision;
  console.error(`❌ Falta --${nombre}`);
  process.exit(1);
}

const DIR_LISTADOS = argumento('listados');
const DIR_ACERVO   = argumento('acervo');
const PREFIJO      = argumento('prefijo');
const SALIDA       = argumento('salida');
/**
 * Opcional: segundo CSV con los renglones del listado que NO tienen archivo
 * (INEXISTENTE, no entregados…), para `db/cargar-visor-pemr-sin-archivo.sql`.
 * Sin archivo no hay imagen, pero el dictamen del proveedor sí se muestra.
 * Mismo formato que el de libros (`preparar-libros-pemr.mjs`), con
 * tipo = 'inscripcion': tipo, campania, municipio, seccion_num, asignacion,
 * tomo, volumen, estatus, observaciones, inscripcion_inicial, inscripcion_final.
 */
const SALIDA_SIN_ARCHIVO = argumento('salida-sin-archivo', '');
/** Opcional: un `find` ya hecho, en vez de recorrer el acervo desde aquí. */
const LISTA_ARCHIVOS = argumento('lista', '');
/**
 * Clave de la campaña, tal como está en `visor_campanias.clave`.
 *
 * Viaja como primera columna del CSV y no como variable de psql (`-v`): zsh se
 * come los argumentos con `=` y el cargador se quedaba sin saber qué campaña
 * estaba cargando, fallando de forma muy opaca.
 */
const CAMPANIA = argumento('campania');

/**
 * Opcional: carpeta donde está montado el prefijo de las rutas (por ejemplo
 * `/app/storage` dentro del contenedor de la API, que monta `/visor_sid`).
 *
 * Con ella, cada ruta se comprueba en disco y se guarda en la forma Unicode
 * que el disco tiene de verdad. Hace falta porque el acervo NO es uniforme:
 * en PEMR 2025 la rama de Cozumel tiene los acentos compuestos y la de Othón
 * P. Blanco los tiene descompuestos ("Otho" + U+0301 + "n", y lo mismo en
 * "Sección"). Un montaje CIFS compara byte a byte, así que forzar NFC dejaba
 * sin imagen las 70,307 inscripciones de Chetumal.
 */
const MONTAJE = argumento('montaje', '');

/**
 * Opcional: exportar también los PDF que están en disco y ningún renglón del
 * listado menciona, sin estatus ni observaciones. Son documentos que el
 * proveedor sí entregó: en PEMR 2025, 149 inscripciones del tomo LXIII de
 * Cozumel (0002–0036, 1054–1132…) que su Excel omite; 58 de ellas también
 * están en el SID.
 */
const INCLUIR_SIN_LISTAR = process.argv.includes('--incluir-sin-listar');

/**
 * Llave de respaldo para emparejar renglón y archivo cuando el nombre exacto
 * no coincide: sin distinguir mayúsculas, sin puntos sobrantes y con el
 * volumen que manda (el de la carpeta en el disco, la columna VOLUMEN en el
 * Excel) en lugar del que trae escrito el nombre. Cubre las erratas reales de
 * PEMR 2025: `…-0056..pdf`, `0125b` contra `0125B`, y nombres con `01_01`
 * dentro de una carpeta `01_02`.
 */
function llaveFlexible(asignacion, volumen) {
  const a = asignacion.toLowerCase().replace(/\.+$/, '');
  return volumen ? a.replace(/-[0-9]{2}_[0-9]{2}-/, `-${volumen}-`) : a;
}

/** La ruta tal como existe en el montaje: primero NFC, luego NFD. */
function rutaEnDisco(ruta) {
  if (!MONTAJE) return ruta;
  for (const forma of [ruta.normalize('NFC'), ruta.normalize('NFD')]) {
    if (fs.existsSync(path.join(MONTAJE, forma))) return forma;
  }
  return null;
}

/** Texto de celda, ya sea valor simple o texto enriquecido. */
function texto(celda) {
  const v = celda?.value;
  if (v == null) return '';
  if (typeof v === 'object' && Array.isArray(v.richText)) {
    return v.richText.map((t) => t.text).join('').trim();
  }
  if (typeof v === 'object' && v.result !== undefined) {
    // Fórmula rota: ExcelJS da `{ error: '#REF!' }`, que como texto sería
    // "[object Object]" y se colaba como si fuera una asignación.
    if (v.result && typeof v.result === 'object') return String(v.result.error ?? CELDA_ROTA).trim();
    return String(v.result).trim();
  }
  return String(v).trim();
}

/**
 * Reconstruye las asignaciones de celdas `#REF!` por su posición en la hoja.
 *
 * En "01. Cozumel - Sección I" hay 155 renglones del tomo LXIII cuya fórmula
 * `CONCATENATE(#REF!, "-01-04-", …)` perdió la referencia: la asignación sale
 * rota, pero el renglón conserva tomo, volumen, estatus y observaciones. Los
 * renglones van en orden de inscripción, así que un bloque de rotos entre
 * `…-0001` y `…-0037` son la 0002 a la 0036. Se reconstruyen solo cuando el
 * hueco numérico mide exactamente lo que el bloque, o cuando el siguiente
 * renglón ya es otro tomo (el bloque cierra el tomo y se numera de corrido).
 * Verificado contra disco: de los 155, los 149 con archivo coinciden uno a
 * uno; los 6 restantes son los que el proveedor marcó INEXISTENTE.
 */
function reconstruirRotos(filas) {
  const numeros = (a) => {
    const m = a.match(/-(\d+)(?:_(\d+))?$/);
    return m ? { desde: Number(m[1]), hasta: Number(m[2] ?? m[1]), ancho: m[1].length } : null;
  };
  const prefijo = (a) => a.match(/^(.+-[0-9]{2}-[0-9]{2})-[0-9]{2}_[0-9]{2}-[^-]+$/)?.[1] ?? null;
  let reconstruidas = 0;
  for (let i = 0; i < filas.length; i++) {
    if (filas[i].asignacion !== CELDA_ROTA) continue;
    let j = i;
    while (j < filas.length && filas[j].asignacion === CELDA_ROTA) j++;
    const prev = filas[i - 1], sig = filas[j];
    const p = prev ? numeros(prev.asignacion) : null;
    const pre = prev ? prefijo(prev.asignacion) : null;
    const mismoTomo = (f) => f && f.tomo.toUpperCase() === filas[i].tomo.toUpperCase();
    if (p && pre && mismoTomo(prev) && filas.slice(i, j).every(mismoTomo)) {
      const q = sig && mismoTomo(sig) ? numeros(sig.asignacion) : null;
      if (!q || q.desde - p.hasta - 1 === j - i) {
        for (let k = i; k < j; k++) {
          const n = String(p.hasta + 1 + (k - i)).padStart(p.ancho, '0');
          filas[k].asignacion = `${pre}-${filas[k].volumen}-${n}`;
          filas[k].reconstruida = true;
          reconstruidas++;
        }
      }
    }
    i = j;
  }
  return reconstruidas;
}

/**
 * Nombre de archivo → ruta relativa al montaje.
 *
 * El recorrido puede venir de dos lados. Con `--acervo` lo hace este script;
 * con `--lista` se lee un archivo de texto con una ruta por renglón, como el
 * que deja un `find`. La segunda forma existe porque **Docker Desktop no lista
 * de forma confiable un recurso de red montado en la Mac**: sobre el mismo
 * acervo, el contenedor veía 2,396 archivos donde el sistema veía 3,127. El
 * recorrido se hace donde el montaje es de verdad y aquí solo se lee el
 * resultado.
 *
 * En ambos casos los nombres se toman tal como vienen del sistema de archivos
 * y nunca se escriben a mano: en el acervo los acentos están descompuestos
 * ("Seccio" + acento + "n") y un montaje CIFS sobre Linux compara byte a byte.
 */
function indexarAcervo({ raiz, lista }) {
  const encontrados = new Map();

  const registrar = (relativa) => {
    const nombre = path.basename(relativa);
    if (!/\.pdf$/i.test(nombre)) return;
    // Normalizar a NFC es obligatorio, no cosmético.
    //
    // macOS entrega los nombres con los acentos DESCOMPUESTOS ("Seccio" + U+0301
    // + "n") y normaliza al comparar, así que en la Mac todo funciona. El
    // montaje CIFS del servidor los presenta COMPUESTOS (un solo "ó") y compara
    // byte a byte: una ruta guardada en la forma de macOS no encuentra el
    // archivo en producción, aunque en pantalla se lea idéntica.
    //
    // Pasó: las 3,127 rutas de PEMR 2025 se cargaron descompuestas y en
    // producción daban "Archivo de imagen no encontrado en el servidor".
    const ruta = `${PREFIJO}/${relativa.split(path.sep).join('/')}`.normalize('NFC');
    encontrados.set(nombre.replace(/\.pdf$/i, '').normalize('NFC'), ruta);
  };

  if (lista) {
    for (const linea of fs.readFileSync(lista, 'utf8').split('\n')) {
      const ruta = linea.trim();
      if (!ruta) continue;
      // Las rutas del listado son absolutas; se recortan contra la raíz para
      // dejarlas relativas al punto de montaje.
      registrar(raiz && ruta.startsWith(raiz) ? path.relative(raiz, ruta) : ruta);
    }
    return encontrados;
  }

  (function recorrer(dir) {
    for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
      const completa = path.join(dir, entrada.name);
      if (entrada.isDirectory()) { recorrer(completa); continue; }
      registrar(path.relative(raiz, completa));
    }
  })(raiz);
  return encontrados;
}

async function main() {
  if (!LISTA_ARCHIVOS && !fs.existsSync(DIR_ACERVO)) {
    console.error(`❌ No existe el acervo: ${DIR_ACERVO}`);
    console.error('   ¿Está montado el recurso compartido?');
    process.exit(1);
  }

  console.log(LISTA_ARCHIVOS
    ? `📂 Leyendo el recorrido ya hecho: ${LISTA_ARCHIVOS}`
    : `📂 Recorriendo el acervo en ${DIR_ACERVO} …`);
  const archivos = indexarAcervo({ raiz: DIR_ACERVO, lista: LISTA_ARCHIVOS });
  console.log(`   ${archivos.size.toLocaleString('es-MX')} PDF encontrados.`);

  const libros = fs.readdirSync(DIR_LISTADOS)
    .filter((f) => /\.xlsx$/i.test(f) && !f.startsWith('~$'))
    // El "Listado General" es el índice por tomo, con otra estructura de
    // columnas; aquí solo se leen los detallados, que van por inscripción.
    .filter((f) => !/^Listado General/i.test(f))
    .sort();

  const renglones = [];
  let leidos = 0;

  for (const libro of libros) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(DIR_LISTADOS, libro));
    for (const hoja of wb.worksheets) {
      const encabezado = hoja.getRow(1).values.slice(1).map((c) => String(c ?? '').trim());
      if (!COLUMNAS.every((c, i) => encabezado[i] === c)) {
        console.warn(`⚠️  ${libro} · hoja "${hoja.name}": encabezado inesperado, se omite`);
        console.warn(`    esperado: ${COLUMNAS.join(', ')}`);
        console.warn(`    recibido: ${encabezado.join(', ')}`);
        continue;
      }
      hoja.eachRow((fila, n) => {
        if (n === 1) return;
        // En algunos listados el proveedor escribió el nombre del archivo y no
        // la asignación: "CCLXI-01-01-01_02-0001.tif". Pasa en el 04 de Othón
        // P. Blanco (6,380 renglones, tomos CCLXI–CCLXXX) y sin quitarle la
        // extensión ninguno encuentra su PDF. Se normaliza igual que los
        // nombres del disco.
        let asignacion = texto(fila.getCell(3)).replace(/\.(tiff?|pdf)$/i, '').normalize('NFC');
        // "N / A" en la columna de asignación (Cozumel Sección IV, IX registro
        // 57, INEXISTENTE) es una celda sin nombre: se reconstruye igual que
        // un #REF!, por su posición.
        if (/^N\s*\/\s*A$/i.test(asignacion)) asignacion = CELDA_ROTA;
        if (!asignacion) return;
        leidos++;
        renglones.push({
          libro,
          // "04. Othón P. Blanco - Sección I (CCLXI - CCLXXX).xlsx" → "Othón P. Blanco".
          // Hace falta para los renglones sin archivo, que no tienen ruta de
          // la que sacar la delegación.
          municipio: libro.normalize('NFC').match(/^\d+\.\s*(.+?)\s+-\s+Secci/i)?.[1] ?? '',
          hoja: hoja.name,
          tomo:       texto(fila.getCell(1)),
          volumen:    texto(fila.getCell(2)),
          asignacion,
          estatus:    texto(fila.getCell(4)),
          observaciones: texto(fila.getCell(5)),
        });
      });
    }
  }
  console.log(`📑 ${leidos.toLocaleString('es-MX')} renglones en ${libros.length} libros de Excel.`);

  // Reconstrucción de #REF!, hoja por hoja (el orden de los renglones importa).
  let reconstruidas = 0;
  const porHoja = new Map();
  for (const r of renglones) {
    const k = `${r.libro}|${r.hoja}`;
    if (!porHoja.has(k)) porHoja.set(k, []);
    porHoja.get(k).push(r);
  }
  for (const filas of porHoja.values()) reconstruidas += reconstruirRotos(filas);

  const rotos      = renglones.filter((r) => r.asignacion === CELDA_ROTA);
  const utiles     = renglones.filter((r) => r.asignacion !== CELDA_ROTA);
  const vistos     = new Set();
  const conArchivo = [];
  const sinArchivo = [];

  // Índice de respaldo: llave flexible → nombres en disco que caen en ella.
  const flexibles = new Map();
  for (const [nombre, ruta] of archivos) {
    const vol = ruta.split('/').slice(-2, -1)[0]?.match(/_([0-9]{2}_[0-9]{2})$/)?.[1] ?? '';
    const k = llaveFlexible(nombre, vol);
    flexibles.set(k, [...(flexibles.get(k) ?? []), nombre]);
  }
  const exactos = new Set(utiles.map((r) => r.asignacion));
  const usados = new Set();
  const porRespaldo = [];

  for (const r of utiles) {
    if (vistos.has(r.asignacion)) continue;   // el listado repite algunos renglones
    vistos.add(r.asignacion);
    let nombre = archivos.has(r.asignacion) ? r.asignacion : null;
    if (!nombre) {
      // Solo si el respaldo da UN archivo, que nadie más del listado reclama.
      const c = (flexibles.get(llaveFlexible(r.asignacion, r.volumen)) ?? [])
        .filter((n) => !exactos.has(n) && !usados.has(n));
      if (c.length === 1) { nombre = c[0]; porRespaldo.push(`${r.asignacion} ↔ ${nombre}`); }
    }
    if (nombre) usados.add(nombre);
    const ruta = nombre ? archivos.get(nombre) : null;
    const enDisco = ruta ? rutaEnDisco(ruta) : null;
    if (enDisco) conArchivo.push({ ...r, ruta: enDisco });
    else      sinArchivo.push(r);
  }

  // Lo que está en disco y nadie listó: se reporta y, con
  // --incluir-sin-listar, se carga sin estatus ni observaciones.
  const huerfanos = [...archivos.keys()].filter((a) => !usados.has(a));
  if (INCLUIR_SIN_LISTAR) {
    for (const a of huerfanos) {
      const ruta = rutaEnDisco(archivos.get(a));
      if (!ruta) continue;
      const vol = ruta.split('/').slice(-2, -1)[0]?.match(/_([0-9]{2}_[0-9]{2})$/)?.[1] ?? '';
      conArchivo.push({ asignacion: a, tomo: a.split('-')[0].trim(), volumen: vol, estatus: '', observaciones: '', ruta });
    }
  }

  const escapar = (v) => `"${String(v).replace(/"/g, '""')}"`;
  fs.writeFileSync(SALIDA, conArchivo
    .map((r) => [CAMPANIA, r.asignacion, r.tomo, r.volumen, r.estatus, r.observaciones, r.ruta].map(escapar).join(','))
    .join('\n') + '\n');

  // Los listados cubren TODA la delegación, pero el acervo se entrega por
  // partes. Comparar lo copiado contra el listado completo diría que faltan
  // decenas de miles de documentos que simplemente no han llegado todavía.
  //
  // Así que "faltante" se mide solo dentro de los tomos que sí se entregaron:
  // un tomo con 80 de sus 81 documentos tiene un hueco real; uno del que no
  // llegó nada es, sencillamente, una entrega pendiente.
  const clave = (r) => `${r.tomo.toUpperCase()}|${r.volumen}|${r.asignacion.split('-')[1] ?? ''}`;
  const entregados = new Set(conArchivo.map(clave));

  const enTomosEntregados = sinArchivo.filter((r) => entregados.has(clave(r)));
  const porEntregar       = sinArchivo.length - enTomosEntregados.length;

  if (SALIDA_SIN_ARCHIVO) {
    fs.writeFileSync(SALIDA_SIN_ARCHIVO, sinArchivo
      .map((r) => ['inscripcion', CAMPANIA, r.municipio, '', r.asignacion, r.tomo, r.volumen, r.estatus, r.observaciones, '', ''].map(escapar).join(','))
      .join('\n') + '\n');
  }
  const inexistentes = enTomosEntregados.filter((r) => /INEXISTENTE/i.test(r.estatus));
  const huecos       = enTomosEntregados.filter((r) => !/INEXISTENTE/i.test(r.estatus));

  console.log('─'.repeat(66));
  console.log(`✅ Listas para cargar : ${conArchivo.length.toLocaleString('es-MX')}  → ${SALIDA}`);
  console.log(`   Tomos entregados   : ${entregados.size.toLocaleString('es-MX')}`);
  console.log('');
  console.log('   Dentro de esos tomos, sin archivo:');
  console.log(`     · marcadas INEXISTENTE por el proveedor : ${inexistentes.length.toLocaleString('es-MX')}  (documentado, no es un error)`);
  console.log(`     · sin explicación                       : ${huecos.length.toLocaleString('es-MX')}${huecos.length ? '  ← revisar' : ''}`);
  console.log('');
  console.log(`   En tomos que aún no se entregan : ${porEntregar.toLocaleString('es-MX')}`);
  if (SALIDA_SIN_ARCHIVO) console.log(`   Sin archivo, con su dictamen    : ${sinArchivo.length.toLocaleString('es-MX')}  → ${SALIDA_SIN_ARCHIVO}`);
  if (reconstruidas)     console.log(`   #REF! reconstruidas por posición : ${reconstruidas}`);
  if (rotos.length)     console.log(`   Celdas #REF! en el Excel        : ${rotos.length} (el proveedor debe corregirlas)`);
  if (porRespaldo.length) console.log(`   Emparejadas con errata          : ${porRespaldo.length}  (${porRespaldo.join('; ')})`);
  if (huerfanos.length) console.log(`   En disco y sin listar           : ${huerfanos.length}${INCLUIR_SIN_LISTAR ? '  → incluidas, sin comentario' : '  ← revisar (o --incluir-sin-listar)'}`);

  for (const h of huecos.slice(0, 30))     console.log(`     falta: ${h.asignacion}  [${h.estatus}]`);
  for (const h of huerfanos.slice(0, 10))  console.log(`     sin listar: ${h}`);
}

main().catch((e) => { console.error('❌ ' + (e.message ?? e)); process.exit(1); });
