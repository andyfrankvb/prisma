/**
 * Lectura del extracto de SIQROO (líneas de captura de RPP) en Excel.
 * File: src/modules/carga-datos/siqroo-archivo.ts
 *
 * Mientras SIQROO no entregue su API (ver src/integraciones/siqroo.sync.ts),
 * el hueco de `satq_lineas_captura` se llena subiendo el extracto que ellos
 * mandan: una hoja con las mismas columnas que la tabla —
 * dsnci, fcfirma, nolineacaptura, importe_total, cantidadquemada,
 * cantidadbloqueda, preciounitario, cantidad_comprada_sin_quemar.
 *
 * Aquí solo vive lo que no toca la base (leer, normalizar, deduplicar), para
 * poder probarlo sin Postgres. La escritura está en carga-datos.controller.ts.
 */

/** Fila del extracto, ya normalizada y lista para `satq_lineas_captura`. */
export interface FilaSiqroo {
  dsnci:                        string;
  /** 'YYYY-MM-DD HH:MM:SS', hora local de RPP: se guarda tal cual en un `timestamp` sin zona. */
  fcfirma:                      string;
  nolineacaptura:               string;
  importe_total:                number;
  cantidadquemada:              number | null;
  cantidadbloqueda:             number | null;
  preciounitario:               number | null;
  cantidad_comprada_sin_quemar: number | null;
}

export interface LecturaSiqroo {
  filas:            FilaSiqroo[];
  hojasProcesadas:  string[];
  hojasOmitidas:    string[];
  /** Filas idénticas en todas sus columnas: el extracto las trae repetidas y se cuentan una vez. */
  duplicadas:       number;
  /** Filas sin fecha de firma: no se puede afirmar que el trámite llegó a Entrega, se descartan. */
  sinFechaFirma:    number;
  /** Filas sin dsnci o sin línea de captura (relleno, totales al pie, etc.). */
  incompletas:      number;
}

export const COLUMNAS_SIQROO = [
  'dsnci', 'fcfirma', 'nolineacaptura', 'importe_total',
  'cantidadquemada', 'cantidadbloqueda', 'preciounitario', 'cantidad_comprada_sin_quemar',
] as const;

/**
 * Delegación de RPP según el número de trámite: dígitos 5-6 del NCI
 * (`2026 02 …` → Benito Juárez). Es la misma correspondencia que ya tienen
 * las 775 mil filas del volcado original en `satq_lineas_captura`.
 */
const DELEGACION_POR_CLAVE: Record<string, string> = {
  '01': 'Othón P Blanco',
  '02': 'Benito Juárez',
  '03': 'Playa del Carmen',
  '04': 'Cozumel',
};

export function delegacionPorNci(dsnci: string): string | null {
  return DELEGACION_POR_CLAVE[dsnci.slice(4, 6)] ?? null;
}

function normalizarEncabezado(v: unknown): string {
  return String(v ?? '').trim().toLowerCase();
}

function numeroONulo(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Fecha de firma como texto 'YYYY-MM-DD HH:MM:SS'. El extracto la trae como
 * texto ('2026-10-06 09:21:32.000000'); si alguien lo reabre y guarda en
 * Excel, llega como fecha. En ambos casos se conserva la hora de pared tal
 * cual, sin convertir de zona: la columna es `timestamp` sin zona.
 */
export function normalizarFechaFirma(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) {
    // ExcelJS entrega las fechas de Excel como UTC que representa la hora de pared.
    return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 19).replace('T', ' ');
  }
  const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/);
  return m ? `${m[1]} ${m[2]}` : null;
}

/**
 * Convierte una fila cruda (valores por nombre de columna) en `FilaSiqroo`.
 * Devuelve el motivo cuando no sirve, para contarlo en la vista previa.
 */
export function normalizarFilaSiqroo(
  cruda: Record<string, unknown>,
): { fila: FilaSiqroo } | { descartada: 'incompleta' | 'sin_fecha_firma' } {
  const dsnci = String(cruda.dsnci ?? '').trim();
  const nolineacaptura = String(cruda.nolineacaptura ?? '').trim();
  const importe = numeroONulo(cruda.importe_total);
  if (!dsnci || !nolineacaptura || importe === null) return { descartada: 'incompleta' };

  const fcfirma = normalizarFechaFirma(cruda.fcfirma);
  if (!fcfirma) return { descartada: 'sin_fecha_firma' };

  return {
    fila: {
      dsnci,
      fcfirma,
      nolineacaptura,
      importe_total:                importe,
      cantidadquemada:              numeroONulo(cruda.cantidadquemada),
      cantidadbloqueda:             numeroONulo(cruda.cantidadbloqueda),
      preciounitario:               numeroONulo(cruda.preciounitario),
      cantidad_comprada_sin_quemar: numeroONulo(cruda.cantidad_comprada_sin_quemar),
    },
  };
}

/** Quita filas idénticas en todas sus columnas, conservando el orden. */
export function deduplicarFilasSiqroo(filas: FilaSiqroo[]): { unicas: FilaSiqroo[]; duplicadas: number } {
  const vistas = new Set<string>();
  const unicas: FilaSiqroo[] = [];
  for (const f of filas) {
    const llave = COLUMNAS_SIQROO.map((c) => String(f[c] ?? '')).join('|');
    if (vistas.has(llave)) continue;
    vistas.add(llave);
    unicas.push(f);
  }
  return { unicas, duplicadas: filas.length - unicas.length };
}

function letrasDeColumna(n: number): string {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/**
 * Agrega a una hoja (XML de SpreadsheetML) los números de fila (`<row r="…">`)
 * y las referencias de celda (`<c r="A1">`) que falten.
 *
 * El extracto de SIQROO sale de una herramienta de base de datos que escribe
 * `<row>` y `<c>` sin numerar. El estándar lo permite (se numeran por
 * posición), pero ExcelJS lo rechaza con "Invalid row number in model". Las
 * filas o celdas que ya traen número se respetan y marcan la posición.
 */
export function numerarFilasYCeldas(xml: string): string {
  let fila = 0;
  return xml.replace(/<row\b([^>]*?)(\/>|>([\s\S]*?)<\/row>)/g, (_m, attrs: string, cierre: string, cuerpo: string | undefined) => {
    const rExistente = attrs.match(/\br="(\d+)"/);
    fila = rExistente ? Number(rExistente[1]) : fila + 1;
    const attrsFila = rExistente ? attrs : `${attrs} r="${fila}"`;
    if (cuerpo === undefined) return `<row${attrsFila}${cierre}`;

    let col = 0;
    const celdas = cuerpo.replace(/<c\b([^>]*?)(\/>|>[\s\S]*?<\/c>)/g, (_c, cattrs: string, resto: string) => {
      const ref = cattrs.match(/\br="([A-Z]+)\d+"/);
      if (ref) {
        col = ref[1].split('').reduce((acc, ch) => acc * 26 + ch.charCodeAt(0) - 64, 0);
        return `<c${cattrs}${resto}`;
      }
      col++;
      return `<c r="${letrasDeColumna(col)}${fila}"${cattrs}${resto}`;
    });
    return `<row${attrsFila}>${celdas}</row>`;
  });
}

/** Devuelve el .xlsx con todas sus hojas numeradas (ver `numerarFilasYCeldas`). */
async function prepararXlsx(buffer: Buffer): Promise<Buffer> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(buffer);
  const hojas = Object.keys(zip.files).filter((p) => /^xl\/worksheets\/[^/]+\.xml$/.test(p));
  let cambio = false;
  for (const ruta of hojas) {
    const xml = await zip.file(ruta)!.async('string');
    const numerado = numerarFilasYCeldas(xml);
    if (numerado !== xml) { zip.file(ruta, numerado); cambio = true; }
  }
  return cambio ? zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) : buffer;
}

/**
 * Lee el Excel completo. `dsnci` y `nolineacaptura` se toman como texto
 * (`cell.text`): son códigos de 17 a 20 dígitos y un `number` de JS los
 * corrompería sin avisar.
 */
export async function leerWorkbookSiqroo(buffer: Buffer): Promise<LecturaSiqroo> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await prepararXlsx(buffer)) as any);

  const crudas: FilaSiqroo[] = [];
  const hojasProcesadas: string[] = [];
  const hojasOmitidas: string[] = [];
  let sinFechaFirma = 0;
  let incompletas = 0;

  for (const ws of wb.worksheets) {
    const colIndex: Record<string, number> = {};
    ws.getRow(1).eachCell((cell, colNumber) => { colIndex[normalizarEncabezado(cell.value)] = colNumber; });

    if (COLUMNAS_SIQROO.some((c) => !colIndex[c])) {
      hojasOmitidas.push(ws.name);
      continue;
    }
    hojasProcesadas.push(ws.name);

    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const cruda: Record<string, unknown> = {
        dsnci:          row.getCell(colIndex.dsnci).text,
        nolineacaptura: row.getCell(colIndex.nolineacaptura).text,
        fcfirma:        row.getCell(colIndex.fcfirma).value,
      };
      for (const c of ['importe_total', 'cantidadquemada', 'cantidadbloqueda', 'preciounitario', 'cantidad_comprada_sin_quemar'] as const) {
        cruda[c] = row.getCell(colIndex[c]).value;
      }
      const r = normalizarFilaSiqroo(cruda);
      if ('fila' in r) crudas.push(r.fila);
      else if (r.descartada === 'sin_fecha_firma') sinFechaFirma++;
      else incompletas++;
    });
  }

  const { unicas, duplicadas } = deduplicarFilasSiqroo(crudas);
  return { filas: unicas, hojasProcesadas, hojasOmitidas, duplicadas, sinFechaFirma, incompletas };
}
