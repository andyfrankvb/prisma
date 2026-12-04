/**
 * Unit Tests: lectura del extracto de SIQROO (líneas de captura de RPP)
 * File: src/tests/unit/carga-datos.siqroo-archivo.test.ts
 *
 * Cubre lo que se ve en los extractos reales de sep/oct 2026:
 *  - fcfirma llega como texto con microsegundos ('2026-10-06 09:21:32.000000')
 *    o como fecha de Excel si alguien reabre el archivo: debe quedar la misma
 *    hora de pared, sin corrimiento de zona.
 *  - Las líneas de captura traen espacios sueltos (19 en sep/oct).
 *  - Hay ~1,500 filas idénticas repetidas que no deben contar dos veces.
 *  - La delegación sale de los dígitos 5-6 del NCI.
 *  - La herramienta que genera el extracto escribe <row> y <c> sin numerar,
 *    y ExcelJS lo rechaza ("Invalid row number in model").
 *
 * Runner: Vitest
 */

import { describe, it, expect } from 'vitest';
import {
  normalizarFechaFirma, normalizarFilaSiqroo, deduplicarFilasSiqroo, delegacionPorNci, numerarFilasYCeldas, FilaSiqroo,
} from '../../modules/carga-datos/siqroo-archivo';

function cruda(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    dsnci: '20260300000000134343',
    fcfirma: '2026-10-06 09:21:32.000000',
    nolineacaptura: '70028377339888673',
    importe_total: -1056,
    cantidadquemada: 1,
    cantidadbloqueda: null,
    preciounitario: -1056,
    cantidad_comprada_sin_quemar: 1,
    ...extra,
  };
}

describe('normalizarFechaFirma', () => {
  it('conserva la hora de pared del texto y quita los microsegundos', () => {
    expect(normalizarFechaFirma('2026-10-06 09:21:32.000000')).toBe('2026-10-06 09:21:32');
  });

  it('acepta el separador T', () => {
    expect(normalizarFechaFirma('2026-09-30T18:55:26')).toBe('2026-09-30 18:55:26');
  });

  it('una fecha de Excel (UTC que representa la hora de pared) no se corre de día', () => {
    expect(normalizarFechaFirma(new Date(Date.UTC(2026, 9, 30, 23, 30, 0)))).toBe('2026-10-30 23:30:00');
  });

  it('vacío o ilegible devuelve null', () => {
    expect(normalizarFechaFirma(null)).toBeNull();
    expect(normalizarFechaFirma('')).toBeNull();
    expect(normalizarFechaFirma('30/10/2026')).toBeNull();
  });
});

describe('normalizarFilaSiqroo', () => {
  it('limpia espacios de la línea de captura y conserva los códigos como texto', () => {
    const r = normalizarFilaSiqroo(cruda({ nolineacaptura: ' 70014831269794491 ' }));
    expect('fila' in r && r.fila.nolineacaptura).toBe('70014831269794491');
    expect('fila' in r && r.fila.dsnci).toBe('20260300000000134343');
  });

  it('sin fecha de firma se descarta con su motivo', () => {
    expect(normalizarFilaSiqroo(cruda({ fcfirma: null }))).toEqual({ descartada: 'sin_fecha_firma' });
  });

  it('sin dsnci, sin línea o sin importe es incompleta', () => {
    expect(normalizarFilaSiqroo(cruda({ dsnci: '' }))).toEqual({ descartada: 'incompleta' });
    expect(normalizarFilaSiqroo(cruda({ nolineacaptura: '  ' }))).toEqual({ descartada: 'incompleta' });
    expect(normalizarFilaSiqroo(cruda({ importe_total: 'abc' }))).toEqual({ descartada: 'incompleta' });
  });

  it('cantidades vacías quedan en null, no en 0', () => {
    const r = normalizarFilaSiqroo(cruda({ cantidadbloqueda: '' }));
    expect('fila' in r && r.fila.cantidadbloqueda).toBeNull();
  });
});

describe('deduplicarFilasSiqroo', () => {
  const base = (normalizarFilaSiqroo(cruda()) as { fila: FilaSiqroo }).fila;

  it('quita solo las filas idénticas en todas sus columnas', () => {
    const otraCantidad = { ...base, cantidad_comprada_sin_quemar: 2 };
    const { unicas, duplicadas } = deduplicarFilasSiqroo([base, { ...base }, otraCantidad]);
    expect(unicas).toHaveLength(2);
    expect(duplicadas).toBe(1);
  });

  it('un cargo y su subsidio (mismo trámite y línea, signo contrario) son dos filas distintas', () => {
    const { unicas } = deduplicarFilasSiqroo([base, { ...base, importe_total: 1056, preciounitario: 1056 }]);
    expect(unicas).toHaveLength(2);
  });
});

describe('numerarFilasYCeldas', () => {
  it('numera filas y celdas que vienen sin r, como en el extracto real', () => {
    const xml = '<sheetData><row><c t="s"><v>0</v></c><c t="s"><v>1</v></c></row>'
      + '<row><c t="n"><v>-1056.0</v></c><c/><c t="n"><v>1</v></c></row></sheetData>';
    expect(numerarFilasYCeldas(xml)).toBe(
      '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
      + '<row r="2"><c r="A2" t="n"><v>-1056.0</v></c><c r="B2"/><c r="C2" t="n"><v>1</v></c></row></sheetData>',
    );
  });

  it('respeta los números que ya existen y sigue a partir de ellos', () => {
    const xml = '<row r="5"><c r="C5"><v>1</v></c><c><v>2</v></c></row><row><c><v>3</v></c></row>';
    expect(numerarFilasYCeldas(xml)).toBe(
      '<row r="5"><c r="C5"><v>1</v></c><c r="D5"><v>2</v></c></row><row r="6"><c r="A6"><v>3</v></c></row>',
    );
  });

  it('pasa de Z a AA', () => {
    const celdas = Array.from({ length: 27 }, () => '<c/>').join('');
    expect(numerarFilasYCeldas(`<row>${celdas}</row>`)).toContain('<c r="AA1"/>');
  });

  it('un archivo ya numerado queda idéntico', () => {
    const xml = '<row r="1" spans="1:2"><c r="A1" s="1"><v>1</v></c><c r="B1"/></row><row r="2"/>';
    expect(numerarFilasYCeldas(xml)).toBe(xml);
  });

  it('no confunde <col> con una celda', () => {
    const xml = '<cols><col min="1" max="1"/></cols><row><c><v>1</v></c></row>';
    expect(numerarFilasYCeldas(xml)).toBe('<cols><col min="1" max="1"/></cols><row r="1"><c r="A1"><v>1</v></c></row>');
  });
});

describe('delegacionPorNci', () => {
  it('toma los dígitos 5-6 del NCI', () => {
    expect(delegacionPorNci('20260100000000012345')).toBe('Othón P Blanco');
    expect(delegacionPorNci('20260200000000126381')).toBe('Benito Juárez');
    expect(delegacionPorNci('20260300000000134343')).toBe('Playa del Carmen');
    expect(delegacionPorNci('20260400000000135405')).toBe('Cozumel');
  });

  it('una clave desconocida no inventa delegación', () => {
    expect(delegacionPorNci('20262000000000000001')).toBeNull();
  });
});
