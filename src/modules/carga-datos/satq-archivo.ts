/**
 * Lectura del Excel de SATQ (ingresos) — reglas de columnas y de limpieza.
 * File: src/modules/carga-datos/satq-archivo.ts
 *
 * Aquí viven las reglas que comparten las dos formas de leer el reporte:
 *  - la carga en una sola petición (`postSatqIngresos`, ExcelJS `load`), y
 *  - la carga en segundo plano (`satq-trabajos.service.ts`), que lee el
 *    archivo por partes con el lector en streaming de ExcelJS y no necesita
 *    tenerlo completo en memoria (450 mil filas: ~330 MB en vez de ~1.7 GB).
 *
 * Así una regla —como quitar los ceros a la izquierda del No_Operacion— se
 * cambia en un solo lugar.
 */

import { FilaSatqParseada } from './carga-datos.types';

/** Columnas que debe traer una hoja para leerse (encabezados normalizados). */
export const COLUMNAS_REQUERIDAS_SATQ = [
  'referencia', 'nooperacion', 'fechacontable', 'municipio',
  'idconcepto', 'concepto', 'importe', 'totalreferencia',
] as const;

export type ColumnaSatq = typeof COLUMNAS_REQUERIDAS_SATQ[number];

/** Número de columna (1-based) de cada campo dentro de la hoja. */
export type IndiceColumnasSatq = Record<ColumnaSatq, number>;

/** Lo mínimo que se usa de una celda de ExcelJS (cargada o en streaming). */
export interface CeldaExcel {
  readonly text:  string;
  readonly value: unknown;
}

/** Lo mínimo que se usa de una fila de ExcelJS (cargada o en streaming). */
export interface FilaExcel {
  getCell(columna: number): CeldaExcel;
}

/** "No_Operacion" → "nooperacion": sin espacios, guiones bajos ni mayúsculas. */
export function normalizarEncabezado(v: unknown): string {
  return String(v ?? '').trim().toLowerCase().replace(/[\s_]+/g, '');
}

/**
 * Ubica las columnas a partir de los valores del encabezado.
 *
 * @param encabezados valores de la fila 1, por número de columna (el índice 0
 *                    se ignora, como en `row.values` de ExcelJS).
 * @returns los índices, o `null` si falta alguna columna (la hoja se omite).
 */
export function ubicarColumnasSatq(encabezados: ReadonlyArray<unknown>): IndiceColumnasSatq | null {
  const indice = new Map<string, number>();
  encabezados.forEach((valor, columna) => {
    if (columna === 0) return;
    const clave = normalizarEncabezado(valor);
    if (clave && !indice.has(clave)) indice.set(clave, columna);
  });

  const resultado = {} as IndiceColumnasSatq;
  for (const c of COLUMNAS_REQUERIDAS_SATQ) {
    const n = indice.get(c);
    if (!n) return null;
    resultado[c] = n;
  }
  return resultado;
}

/** Fecha contable como 'AAAA-MM-DD' (la celda puede venir como fecha o como texto). */
function fechaContable(celda: CeldaExcel): string {
  if (celda.value instanceof Date) return celda.value.toISOString().slice(0, 10);
  const texto = celda.text?.trim() ?? '';
  const parsed = new Date(texto);
  return isNaN(parsed.getTime()) ? texto.slice(0, 10) : parsed.toISOString().slice(0, 10);
}

/**
 * Convierte una fila del Excel en una fila de `satq_ingresos`.
 *
 * Referencia y No_Operacion se leen como TEXTO (`cell.text`), no como número:
 * son códigos de 14 a 17+ dígitos, más allá de los 2^53 que un number de JS
 * representa sin perder precisión.
 *
 * El No_Operacion va sin ceros a la izquierda: según el formato de celda, SATQ
 * manda el mismo número como '08010141738344' o '8010141738344', y eso
 * duplicaba el ingreso al no chocar con la llave (no_operacion, id_concepto).
 *
 * @returns la fila limpia, o `null` si es una fila vacía o de relleno.
 */
export function filaSatqDesdeExcel(fila: FilaExcel, c: IndiceColumnasSatq): FilaSatqParseada | null {
  const referencia  = fila.getCell(c.referencia).text?.trim();
  const noOperacion = fila.getCell(c.nooperacion).text?.trim().replace(/^0+(?=\d)/, '');
  if (!referencia || !noOperacion) return null;

  return {
    referencia,
    no_operacion:     noOperacion,
    fecha_contable:   fechaContable(fila.getCell(c.fechacontable)),
    municipio:        String(fila.getCell(c.municipio).value ?? '').trim(),
    id_concepto:      Number(fila.getCell(c.idconcepto).value),
    concepto:         String(fila.getCell(c.concepto).value ?? '').trim(),
    importe:          Number(fila.getCell(c.importe).value),
    total_referencia: Number(fila.getCell(c.totalreferencia).value),
  };
}

/** Avisos de la lectura por partes. */
export interface EventosLecturaSatq {
  /** Un lote de filas listo para guardarse en la tabla temporal. */
  onLote(filas: FilaSatqParseada[]): Promise<void>;
  /** Se terminó (o se omitió) una hoja. */
  onHoja?(nombre: string, procesada: boolean): void;
}

export interface ResultadoLecturaSatq {
  filas_leidas:     number;
  hojas_procesadas: string[];
  hojas_omitidas:   string[];
}

/**
 * Lee el Excel de SATQ por partes, sin cargarlo completo en memoria, y entrega
 * las filas en lotes de `tamanoLote`. Una hoja sin las columnas esperadas se
 * omite (igual que la carga en una sola petición).
 */
export async function leerSatqPorPartes(
  rutaArchivo: string,
  eventos: EventosLecturaSatq,
  tamanoLote = 2000,
): Promise<ResultadoLecturaSatq> {
  const ExcelJS = (await import('exceljs')).default;
  const lector = new ExcelJS.stream.xlsx.WorkbookReader(rutaArchivo, {
    sharedStrings: 'cache',
    styles:        'cache',   // sin estilos las fechas llegarían como número
    hyperlinks:    'ignore',
    worksheets:    'emit',
    entries:       'emit',
  });

  // ExcelJS 4.4 asume que el índice del libro (xl/workbook.xml) viene antes
  // que las hojas dentro del .xlsx. Excel lo escribe así, pero otras
  // herramientas (el propio ExcelJS, por ejemplo) no, y el lector truena con
  // "Cannot read properties of undefined (reading 'sheets')". Con estos
  // valores por omisión sigue leyendo todas las filas; solo que esas hojas
  // salen con el nombre genérico de ExcelJS ("Sheet1") y las fechas usan el
  // sistema 1900 (el normal). Los reportes de SATQ traen el índice primero.
  const interno = lector as unknown as { model?: { sheets: unknown[] }; properties?: object };
  interno.model      ??= { sheets: [] };
  interno.properties ??= {};

  const resultado: ResultadoLecturaSatq = { filas_leidas: 0, hojas_procesadas: [], hojas_omitidas: [] };
  let lote: FilaSatqParseada[] = [];

  for await (const hoja of lector) {
    const nombre = (hoja as unknown as { name?: string }).name ?? `Hoja ${resultado.hojas_procesadas.length + resultado.hojas_omitidas.length + 1}`;
    let columnas: IndiceColumnasSatq | null | undefined;

    for await (const fila of hoja) {
      if (columnas === undefined) {
        // Primera fila con datos = encabezado.
        columnas = ubicarColumnasSatq(fila.values as unknown[]);
        continue;
      }
      // Hoja sin las columnas esperadas: se recorre sin leer (cortar el
      // recorrido a la mitad deja atorado al lector en streaming).
      if (!columnas) continue;
      const limpia = filaSatqDesdeExcel(fila as unknown as FilaExcel, columnas);
      if (!limpia) continue;
      lote.push(limpia);
      resultado.filas_leidas++;
      if (lote.length >= tamanoLote) {
        await eventos.onLote(lote);
        lote = [];
      }
    }

    const procesada = Boolean(columnas);
    (procesada ? resultado.hojas_procesadas : resultado.hojas_omitidas).push(nombre);
    eventos.onHoja?.(nombre, procesada);
  }

  if (lote.length > 0) await eventos.onLote(lote);
  return resultado;
}
