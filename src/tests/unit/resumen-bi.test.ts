import { describe, expect, it, vi } from 'vitest';
import { crearLectorBi } from '../../modules/reportes-estadisticos/motor-bi-crudo';
import { calcularOrigenBi, crearServicioOrigenBi } from '../../modules/reportes-estadisticos/origen-bi';
import { crearResumenBi } from '../../modules/reportes-estadisticos/resumen-bi';
import type { ReporteBiId } from '../../modules/reportes-estadisticos/origen-bi';
import type { FilaBi } from '../../modules/reportes-estadisticos/motor-bi-crudo';
import type { MotorBi } from '../../modules/reportes-estadisticos/motor-bi';
const periodo = { desde: '2026-12-07', hasta: '2026-12-11' };
const casos: { id: ReporteBiId; fecha: string; identificador?: string; extras?: string[] }[] = [
  { id: 'ciudadano', fecha: 'fecha_registro' },
  { id: 'portal-notarios', fecha: 'Fecha de solicitud', identificador: 'Folio de la solicitud' },
  { id: 'notarios', fecha: 'fecha_firma', identificador: 'nci' },
  { id: 'vivienda', fecha: 'fecha_firma', identificador: 'nci' },
  { id: 'foraneos', fecha: 'fcingreso', identificador: 'nci', extras: ['total_por_actos'] },
  { id: 'alertas', fecha: 'fecha_solicitud', identificador: 'folio_solicitud', extras: ['curp'] },
];
for (const caso of casos) describe('Paridad por páginas: ' + caso.id, () => {
  const nombres = [caso.fecha, ...(caso.identificador ? [caso.identificador] : []), ...(caso.extras || [])];
  const columnas = nombres.map(nombre => ({ nombreColumna: nombre, etiquetaUi: nombre }));
  const fila = (f: string, id: string | number | null = '12', valor: string | number | null = 2): FilaBi => ({ [caso.fecha]: f, ...(caso.identificador ? { [caso.identificador]: id } : {}), ...(caso.id === 'foraneos' ? { total_por_actos: valor } : {}), ...(caso.id === 'alertas' ? { curp: valor } : {}) });
  const datos = [fila('2025-03-13T12:00:00'), fila('2025-03-14T00:00:00', 12, 'AB'), fila('2026-12-08T12:00:00', '0012', 'ab'), fila('2026-12-08T12:00:00', '0012', 'ab'), fila('2026-12-11T23:59:59.999999', 'privado-123', 2), fila('2026-12-12T00:00:00', null)];
  for (const [nombre, filas] of [
    ['valores, duplicados y otras semanas', datos],
    ['ID vacíos e inválidos', [...datos, fila('2026-12-07T00:00:00', null, null), fila('2026-12-07T00:00:00', -1, -1)]],
    ['fechas ambiguas', [...datos, fila('2026-12-07T12:00:00Z')]],
    ['sin filas', []],
  ] as [string, FilaBi[]][]) it(nombre, async () => {
    const motor: MotorBi = { esquema: async () => ({ columnas }), ejecutar: async q => filas.slice(q.offset, q.offset + Math.min(q.limit, 2)) };
    const esperado = calcularOrigenBi(caso.id, periodo, { columnas, filas, paginas: 0, huella: '' });
    const r = await crearServicioOrigenBi(crearLectorBi(motor), () => '2026-12-13').consultar(caso.id, periodo);
    expect(r.metricas).toEqual(esperado.metricas); expect(r.calidadIdentificadores).toEqual(esperado.calidadIdentificadores);
    expect(r.ventanaDatos).toEqual(esperado.ventanaDatos); expect(r.pendientes).toEqual(esperado.pendientes);
    expect(r.filasLeidas).toBe(filas.length); expect(JSON.stringify(r)).not.toContain('privado-123');
  });
});
describe('Volumen con memoria por indicador', () => {
  const columnas = [{ nombreColumna: 'nci', etiquetaUi: 'NCI' }, { nombreColumna: 'fecha_firma', etiquetaUi: 'Fecha' }];
  it('cuenta 100005 actos sin truncar a 50000 ni eliminar actos idénticos, conserva otras semanas', async () => {
    const total = 100005, consultas: number[] = [];
    const motor: MotorBi = { esquema: async () => ({ columnas }), ejecutar: async q => {
      consultas.push(q.offset); const n = Math.min(q.limit, Math.max(0, total - q.offset));
      return Array.from({ length: n }, (_, i) => ({ NCI: (q.offset + i) % 2345, Fecha: '2025-09-01T12:00:00' }));
    } };
    const lector = crearLectorBi(motor), leer = vi.spyOn(lector, 'leer');
    const r = await crearServicioOrigenBi(lector, () => '2026-12-13').consultar('notarios', periodo);
    expect(leer).not.toHaveBeenCalled(); expect(r.filasLeidas).toBe(total); expect(r.paginas).toBe(102);
    expect(r.metricas.map(m => m.valor)).toEqual([total, 2345]); expect(consultas).toHaveLength(204);
    expect(consultas.filter(offset => offset === total)).toHaveLength(2);
  });
  it('no publica un resumen si cambia la segunda pasada', async () => {
    let pasada = 0; const terminar = vi.fn(() => 42);
    const motor: MotorBi = { esquema: async () => ({ columnas }), ejecutar: async q => {
      if (q.offset === 0) { pasada++; return [{ NCI: pasada, Fecha: '2026-12-08T00:00:00' }]; } return [];
    } };
    await expect(crearLectorBi(motor).resumir!(16, () => ({ agregar() {}, terminar }))).rejects.toMatchObject({ statusCode: 409 });
    expect(terminar).not.toHaveBeenCalled();
  });
  it('mantiene cancelación y no publica el contador parcial', async () => {
    const c = new AbortController(), terminar = vi.fn(() => 42);
    const motor: MotorBi = { esquema: async () => ({ columnas }), ejecutar: async () => [{ NCI: 12, Fecha: '2026-12-08T00:00:00' }] };
    await expect(crearLectorBi(motor).resumir!(16, () => ({ agregar() { c.abort(); }, terminar }), c.signal)).rejects.toBeDefined();
    expect(terminar).not.toHaveBeenCalled();
  });
  it('mantiene presupuesto de transferencia y no publica datos truncados', async () => {
    const terminar = vi.fn(() => 42);
    const motor: MotorBi = { esquema: async () => ({ columnas }), ejecutar: async () => [{ NCI: 12, Fecha: '2026-12-08T00:00:00' }] };
    await expect(crearLectorBi(motor, { maxBytes: 100 }).resumir!(16, () => ({ agregar() {}, terminar }))).rejects.toThrow('límite');
    expect(terminar).not.toHaveBeenCalled();
  });
  it('limita el estado de identificadores sin retener filas completas', () => {
    const base = calcularOrigenBi('notarios', periodo, { columnas, filas: [], paginas: 0, huella: '' });
    const estado = crearResumenBi('notarios', periodo, columnas, base, v => String(v).slice(0, 10), 200);
    estado.agregar({ NCI: '1', Fecha: '2026-12-08' });
    expect(() => estado.agregar({ NCI: '2', Fecha: '2026-12-08' })).toThrow('memoria');
  });
});
