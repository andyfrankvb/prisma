/**
 * Pruebas: lectura del Excel de SATQ (satq-archivo.ts)
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import ExcelJS from 'exceljs';
import { promises as fs } from 'fs';
import os from 'os';
import path from 'path';
import {
  ubicarColumnasSatq,
  filaSatqDesdeExcel,
  leerSatqPorPartes,
  CeldaExcel,
  FilaExcel,
  IndiceColumnasSatq,
} from '../../modules/carga-datos/satq-archivo';
import { FilaSatqParseada } from '../../modules/carga-datos/carga-datos.types';

const ENCABEZADO = ['Referencia', 'No_Operacion', 'Fecha_Contable', 'Municipio', 'id_Concepto', 'Concepto', 'Importe', 'Total_Referencia'];

/** Fila falsa: cada celda con su texto y su valor. */
function fila(celdas: Array<{ text: string; value: unknown }>): FilaExcel {
  return { getCell: (n: number): CeldaExcel => celdas[n - 1] ?? { text: '', value: null } };
}
const t = (v: string | number) => ({ text: String(v), value: v });

describe('ubicarColumnasSatq', () => {
  it('encuentra las columnas sin importar mayúsculas, espacios o guiones bajos', () => {
    const c = ubicarColumnasSatq([null, 'REFERENCIA', 'No Operacion', 'fecha_contable', 'Municipio', 'ID_CONCEPTO', 'Concepto', 'Importe', 'Total Referencia']);
    expect(c).toEqual({
      referencia: 1, nooperacion: 2, fechacontable: 3, municipio: 4,
      idconcepto: 5, concepto: 6, importe: 7, totalreferencia: 8,
    });
  });

  it('respeta columnas en otro orden o con columnas extra', () => {
    const c = ubicarColumnasSatq([null, 'Extra', ...[...ENCABEZADO].reverse()]);
    expect(c?.referencia).toBe(9);
    expect(c?.totalreferencia).toBe(2);
  });

  it('devuelve null si falta una columna (la hoja se omite)', () => {
    expect(ubicarColumnasSatq([null, ...ENCABEZADO.slice(0, 7)])).toBeNull();
    expect(ubicarColumnasSatq([])).toBeNull();
  });
});

describe('filaSatqDesdeExcel', () => {
  const c = ubicarColumnasSatq([null, ...ENCABEZADO]) as IndiceColumnasSatq;

  it('limpia la fila y quita ceros a la izquierda del No_Operacion', () => {
    const r = filaSatqDesdeExcel(fila([
      t(' 70027370119764459 '), t('0012020114784644'), { text: '', value: new Date('2026-03-25T00:00:00Z') },
      t(' Othón P. Blanco '), t(1380), t(' Inscripción '), t(1234.5), t(1500),
    ]), c);
    expect(r).toEqual<FilaSatqParseada>({
      referencia: '70027370119764459', no_operacion: '12020114784644', fecha_contable: '2026-03-25',
      municipio: 'Othón P. Blanco', id_concepto: 1380, concepto: 'Inscripción', importe: 1234.5, total_referencia: 1500,
    });
  });

  it('deja un No_Operacion que es solo cero', () => {
    const r = filaSatqDesdeExcel(fila([t('R1'), t('000'), t('2026-01-02'), t('X'), t(1), t('C'), t(1), t(1)]), c);
    expect(r?.no_operacion).toBe('0');
  });

  it('acepta la fecha como texto', () => {
    const r = filaSatqDesdeExcel(fila([t('R1'), t('1'), t('2026-01-02'), t('X'), t(1), t('C'), t(1), t(1)]), c);
    expect(r?.fecha_contable).toBe('2026-01-02');
  });

  it('ignora filas sin referencia o sin No_Operacion', () => {
    expect(filaSatqDesdeExcel(fila([t(''), t('1')]), c)).toBeNull();
    expect(filaSatqDesdeExcel(fila([t('R1'), t('  ')]), c)).toBeNull();
  });
});

describe('leerSatqPorPartes', () => {
  let dir: string;
  let ruta: string;

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'satq-prueba-'));
    ruta = path.join(dir, 'satq.xlsx');

    const wb = new ExcelJS.Workbook();
    const enero = wb.addWorksheet('ENERO 2026');
    enero.addRow(ENCABEZADO);
    for (let i = 1; i <= 5; i++) {
      enero.addRow([`R${i}`, `0${1000 + i}`, new Date(Date.UTC(2026, 0, i)), 'Cozumel', 100, 'Concepto', i * 10, i * 10]);
    }
    enero.addRow([]); // fila de relleno

    const resumen = wb.addWorksheet('RESUMEN');
    resumen.addRow(['Mes', 'Total']);
    resumen.addRow(['Enero', 150]);

    const febrero = wb.addWorksheet('FEBRERO 2026');
    febrero.addRow(ENCABEZADO);
    febrero.addRow(['R9', '9009', new Date(Date.UTC(2026, 1, 1)), 'Cozumel', 200, 'Otro', 7, 7]);

    await wb.xlsx.writeFile(ruta);
  });

  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('lee todas las hojas válidas en lotes y omite las que no tienen las columnas', async () => {
    const lotes: FilaSatqParseada[][] = [];
    const r = await leerSatqPorPartes(ruta, { onLote: async (f) => { lotes.push(f); } }, 2);

    // Un .xlsx escrito por ExcelJS trae el índice del libro al final, así que
    // el lector en streaming no conoce los nombres (ver satq-archivo.ts): se
    // comprueba qué hojas se procesaron por su posición.
    expect(r.filas_leidas).toBe(6);
    expect(r.hojas_procesadas).toEqual(['Sheet1', 'Sheet3']);
    expect(r.hojas_omitidas).toEqual(['Sheet2']);
    expect(lotes.map((l) => l.length)).toEqual([2, 2, 2]);

    const filas = lotes.flat();
    expect(filas[0]).toEqual<FilaSatqParseada>({
      referencia: 'R1', no_operacion: '1001', fecha_contable: '2026-01-01',
      municipio: 'Cozumel', id_concepto: 100, concepto: 'Concepto', importe: 10, total_referencia: 10,
    });
    expect(filas[5].no_operacion).toBe('9009');
    expect(filas[5].fecha_contable).toBe('2026-02-01');
  });
});
