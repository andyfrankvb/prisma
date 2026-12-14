import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { ENCABEZADOS, fechaCivil, leerConstancias } from '../../modules/subsidios/subsidios.excel';
import { validarFiltros, validarMetadata } from '../../modules/subsidios/subsidios.service';

const row = () => [1, 27, 'Othón P Blanco', '00001234567890123456', null, 'Constancia de Propiedad',
  new Date('2026-12-10T09:00:00.156Z'), new Date('2026-12-10T10:00:00.156Z'), 0, '00123456789012345', 'Concepto 7'];
async function libro(rows: any[][], headers: any[] = [...ENCABEZADOS], second = false, date1904 = false) {
  const wb = new ExcelJS.Workbook(); wb.properties.date1904 = date1904;
  const ws = wb.addWorksheet('Constancias'); ws.addRow(headers); rows.forEach(r => ws.addRow(r));
  if (second) { wb.addWorksheet('Otra').addRow(['Datos']); }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
describe('Carga de constancias: contrato y unidad de conteo', () => {
  it('colapsa filas idénticas y mantiene referencias distintas en una solicitud', async () => {
    const b = row(); b[9] = '00123456789012346';
    const r = await leerConstancias(await libro([row(), row(), b]));
    expect(r.valido).toBe(true); expect(r.filas).toBe(3); expect(r.duplicadas).toBe(1);
    expect(r.variantes).toBe(1); expect(r.solicitudes).toHaveLength(1);
    expect(r.solicitudes[0].referencias).toHaveLength(2);
    expect(r.solicitudes[0].nci).toBe('00001234567890123456');
    expect(r.solicitudes[0].filas).toEqual([2, 3, 4]);
  });
  it('lee por nombre de encabezado aunque las columnas cambien de orden', async () => {
    const r = await leerConstancias(await libro([row().reverse()], [...ENCABEZADOS].reverse()));
    expect(r.valido).toBe(true); expect(r.solicitudes[0].llsolicitud).toBe(1);
  });
  it.each(['faltante', 'duplicado', 'extra', 'mayúscula'])('rechaza encabezado %s', async tipo => {
    const h: string[] = [...ENCABEZADOS];
    if (tipo === 'faltante') h.pop(); if (tipo === 'duplicado') h[1] = h[0];
    if (tipo === 'extra') h.push('otra'); if (tipo === 'mayúscula') h[0] = 'Llsolicitud';
    const r = await leerConstancias(await libro([row()], h)); expect(r.valido).toBe(false); expect(r.errores_total).toBeGreaterThan(0);
  });
  it('no admite datos escondidos en una columna sin encabezado', async () => {
    const r = await leerConstancias(await libro([[...row(), 'extra']])); expect(r.valido).toBe(false);
  });
  it.each([3, 9])('rechaza identificadores numéricos en columna %i', async index => {
    const r = row(); r[index] = 12345678901234567890;
    const result = await leerConstancias(await libro([r])); expect(result.valido).toBe(false);
  });
  it('rechaza fórmulas aun cuando tengan resultado guardado', async () => {
    const r = row(); r[3] = { formula: '1+1', result: 2 } as any;
    expect((await leerConstancias(await libro([r]))).valido).toBe(false);
  });
  it('detiene una solicitud con fechas contradictorias entre filas', async () => {
    const r = row(); r[6] = new Date('2026-12-09T09:00:00Z');
    const out = await leerConstancias(await libro([row(), r])); expect(out.valido).toBe(false); expect(out.errores[0].campo).toBe('solicitud');
  });
  it('no mezcla cancelaciones con constancias', async () => {
    const r = row(); r[1] = 28; r[5] = 'Cancelación';
    expect((await leerConstancias(await libro([r]))).valido).toBe(false);
  });
  it('conserva solicitudes sin resolución, concepto, referencia o F.R.E.', async () => {
    const r = row(); r[7] = null; r[8] = null; r[9] = null; r[10] = null;
    const out = await leerConstancias(await libro([r])); expect(out.valido).toBe(true);
    expect(out.solicitudes[0].alertas).toEqual(['sin_concepto', 'sin_fre', 'sin_referencia', 'sin_resolucion']);
  });
  it('preserva los ingresos con resolución anterior y los señala', async () => {
    const r = row(); r[7] = new Date('2026-12-10T08:00:00Z');
    const out = await leerConstancias(await libro([r])); expect(out.valido).toBe(true); expect(out.observaciones.resolucion_anterior).toBe(1);
  });
  it('mantiene el ingreso aunque una inconsistencia temporal produzca días negativos', async () => {
    const r = row(); r[7] = new Date('2026-12-09T08:00:00Z'); r[8] = -1;
    const out = await leerConstancias(await libro([r])); expect(out.valido).toBe(true); expect(out.observaciones.resolucion_anterior).toBe(1);
  });
  it('cuenta días calendario y conserva milisegundos sin cambio horario', async () => {
    const r = row(); r[6] = new Date('2026-12-09T23:59:00.156Z'); r[7] = new Date('2026-12-10T00:01:00.156Z'); r[8] = 1;
    const out = await leerConstancias(await libro([r])); expect(out.valido).toBe(true);
    expect(out.solicitudes[0].fecha_ingreso).toBe('2026-12-09T23:59:00.156'); expect(out.observaciones.dias_no_coinciden).toBeUndefined();
  });
  it('respeta la época de fechas 1904 del libro', async () => {
    const out = await leerConstancias(await libro([row()], [...ENCABEZADOS], false, true));
    expect(out.solicitudes[0].fecha_ingreso.slice(0, 10)).toBe('2026-12-10');
  });
  it('pide seleccionar hoja cuando hay varias', async () => {
    const b = await libro([row()], [...ENCABEZADOS], true);
    expect((await leerConstancias(b)).requiere_hoja).toBe(true);
    expect((await leerConstancias(b, 'Constancias')).valido).toBe(true);
  });
  it('rechaza libro corrupto y hoja vacía', async () => {
    expect((await leerConstancias(Buffer.from('esto no es un excel'))).valido).toBe(false);
    expect((await leerConstancias(await libro([]))).valido).toBe(false);
  });
  it('rechaza fechas ambiguas, imposibles y rangos invertidos', () => {
    expect(() => fechaCivil('10/12/2026')).toThrow(); expect(() => fechaCivil('2026-02-30')).toThrow();
    expect(() => validarFiltros({ desde: '2026-12-10', hasta: '2026-12-01' })).toThrow();
    expect(() => validarFiltros({ desde: '2026-02-30' })).toThrow();
    expect(fechaCivil('2026-12-10 09:01:02.5')).toBe('2026-12-10T09:01:02.500');
  });
  it('registra la fuente subsidiada confirmada sin pedir configuraciones al usuario', () => {
    expect(validarMetadata({})).toMatchObject({ alcance: 'confirmado', programa: null, cobertura: 'no_confirmada' });
    expect(validarMetadata({ programa: 'CONAVI', cobertura: 'todos_ingresos' })).toEqual(validarMetadata({}));
  });
  it('valida mes y años y evita combinar mes con rango de fechas', () => {
    expect(validarFiltros({ mes: '02', anios: '2026,2024,2026' })).toMatchObject({ mes: 2, anios: [2024, 2026] });
    for (const f of [{ mes: '13', anios: '2026' }, { mes: '0', anios: '2026' }, { mes: '2' },
      { anios: '2026' }, { mes: '2', anios: '2026;2024' }, { mes: '2', anios: ['2024', '2026'] },
      { mes: '2', anios: '2026', desde: '2026-02-01' }]) expect(() => validarFiltros(f)).toThrow();
  });
});
