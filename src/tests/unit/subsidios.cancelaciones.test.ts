import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { ENCABEZADOS, ENCABEZADOS_CANCELACIONES, leerCancelaciones, leerConstancias, normalizarCancelacion } from '../../modules/subsidios/subsidios.excel';

const nci = '00000000000000000001', folio = '00000000000000001001', ref = '00000000000000001';
const base = (over: any = {}) => ({ delegacion: 'Benito Juárez', nci, folio_registral_electronico: folio,
  acto: 'BI38', descripcion_acto: 'Cancelación de gravamen', fecha_ingreso: '2026-01-05 08:00:00',
  fecha_resuelto: '2026-01-12 09:00:00', dias_diferencia: 7, referencia: ref, concepto_encontrado: '19.8 Subsidio', ...over });
async function libro(rows: any[], headers: readonly string[] = ENCABEZADOS_CANCELACIONES) {
  const w = new ExcelJS.Workbook(), s = w.addWorksheet('Cancelaciones'); s.addRow([...headers]);
  for (const r of rows) s.addRow(headers.map(h => r[h]));
  return Buffer.from(await w.xlsx.writeBuffer());
}
describe('Cancelaciones: contrato y conteo provisional por NCI', () => {
  it('conserva NCI y folio como texto y no inventa llacto o llsolicitud', async () => {
    const r = await leerCancelaciones(await libro([base()]));
    expect(r.valido).toBe(true); expect(r.solicitudes).toHaveLength(1);
    expect(r.solicitudes[0]).toMatchObject({ nci, llsolicitud: null, llacto: null, codigo_acto: 'BI38', folio_real_electronico: folio });
  });
  it('cuenta un NCI y conserva ambas referencias con advertencia', async () => {
    const r = await leerCancelaciones(await libro([base(), base({ referencia: '00000000000000002' })]));
    expect(r.valido).toBe(true); expect(r.solicitudes).toHaveLength(1);
    expect(r.variantes).toBe(1); expect(r.duplicadas).toBe(0);
    expect(r.solicitudes[0].detalle_referencias).toHaveLength(2);
    expect(r.solicitudes[0].alertas).toContain('varias_referencias'); expect(r.solicitudes[0].filas).toEqual([2, 3]);
  });
  it.each([true, false])('absorbe la fila sin folio sin depender del orden (%s)', async reverse => {
    const rows = [base(), base({ folio_registral_electronico: null })];
    const r = await leerCancelaciones(await libro(reverse ? rows.reverse() : rows));
    expect(r.valido).toBe(true); expect(r.duplicadas).toBe(1); expect(r.variantes).toBe(0);
    expect(r.solicitudes[0].detalle_referencias).toHaveLength(1);
    expect(r.solicitudes[0].folio_real_electronico).toBe(folio);
    expect(r.solicitudes[0].alertas).toContain('duplicado_sin_folio'); expect(r.solicitudes[0].alertas).not.toContain('sin_fre');
  });
  it('conserva una fila sin folio que no tenga pareja', async () => {
    const r = await leerCancelaciones(await libro([base({ folio_registral_electronico: null })]));
    expect(r.solicitudes).toHaveLength(1); expect(r.solicitudes[0].detalle_referencias).toHaveLength(1);
    expect(r.solicitudes[0].alertas).toContain('sin_fre'); expect(r.duplicadas).toBe(0);
  });
  it('dos referencias sin folio siguen contando un NCI y se muestran ambas', async () => {
    const r = await leerCancelaciones(await libro([base({ folio_registral_electronico: null }), base({ folio_registral_electronico: null, referencia: '00000000000000002' })]));
    expect(r.solicitudes).toHaveLength(1); expect(r.solicitudes[0].detalle_referencias).toHaveLength(2);
    expect(r.solicitudes[0].alertas).toEqual(expect.arrayContaining(['sin_fre', 'varias_referencias']));
  });
  it('conserva y señala dos folios informados en un mismo NCI, sin elegir uno arbitrariamente', async () => {
    const r = await leerCancelaciones(await libro([base(), base({ folio_registral_electronico: '00000000000000001002' })]));
    expect(r.valido).toBe(true); expect(r.solicitudes).toHaveLength(1);
    expect(r.solicitudes[0].detalle_referencias).toHaveLength(2); expect(r.solicitudes[0].alertas).toContain('varios_folios');
  });
  it('no combina NCI iguales de delegaciones distintas', async () => {
    const r = await leerCancelaciones(await libro([base(), base({ delegacion: 'Cozumel' })]));
    expect(r.solicitudes).toHaveLength(2);
  });
  it('quita espacios de referencias sin perder dígitos y elimina repeticiones', async () => {
    const r = await leerCancelaciones(await libro([base(), base({ referencia: ref + ' ' })]));
    expect(r.solicitudes[0].referencias).toEqual([ref]); expect(r.duplicadas).toBe(1);
  });
  it('rechaza celdas numéricas para identificadores y encabezados de otra pestaña', async () => {
    expect((await leerCancelaciones(await libro([base({ nci: 12345678901234567890 })]))).valido).toBe(false);
    expect((await leerCancelaciones(await libro([base()], ENCABEZADOS))).valido).toBe(false);
    expect((await leerConstancias(await libro([base()]))).valido).toBe(false);
    expect((await leerCancelaciones(await libro([base({ acto: 'BI39' })]))).valido).toBe(false);
  });
  it('rechaza fechas contradictorias dentro del mismo NCI', async () => {
    const r = await leerCancelaciones(await libro([base(), base({ fecha_ingreso: '2026-01-06 08:00:00' })]));
    expect(r.valido).toBe(false); expect(r.errores[0].campo).toBe('solicitud');
  });
  it('una carga posterior completa el folio de la misma referencia sin inventar otro trámite', async () => {
    const anterior = (await leerCancelaciones(await libro([base({ folio_registral_electronico: null })]))).solicitudes[0];
    const nuevo = (await leerCancelaciones(await libro([base()]))).solicitudes[0];
    const r = normalizarCancelacion(nuevo, anterior);
    expect(r.detalle_referencias).toHaveLength(1); expect(r.folio_real_electronico).toBe(folio);
    expect(normalizarCancelacion(r, r)).toEqual(r);
  });
});
