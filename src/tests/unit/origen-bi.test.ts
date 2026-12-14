import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearLectorBi, ExtraccionBi } from '../../modules/reportes-estadisticos/motor-bi-crudo';
import { calcularOrigenBi, crearServicioOrigenBi, ReporteBiId } from '../../modules/reportes-estadisticos/origen-bi';
import type { JsonBi, MotorBi } from '../../modules/reportes-estadisticos/motor-bi';
import { exigirIdentificadoresBi, identificarBi, revisarIdentificadoresBi } from '../../modules/reportes-estadisticos/identificadores-bi';
const periodo = { desde: '2026-12-07', hasta: '2026-12-11' };
const columnas = [
  { nombreColumna: 'nci', etiquetaUi: 'NCI' }, { nombreColumna: 'actos', etiquetaUi: 'Actos' },
  { nombreColumna: 'total_por_actos', etiquetaUi: 'Total Por Actos' }, { nombreColumna: 'fcingreso', etiquetaUi: 'Fecha De Ingreso' },
];
const filas = [
  { NCI: 'A', Actos: 'BI14 | BI62', 'Total Por Actos': '3', 'Fecha De Ingreso': '2026-12-07T00:00:00' },
  { NCI: 'B', Actos: 'BI62', 'Total Por Actos': 2, 'Fecha De Ingreso': '2026-12-11T23:59:59.999999' },
  { NCI: 'C', Actos: 'BI14', 'Total Por Actos': '8', 'Fecha De Ingreso': '2026-12-12T00:00:00' },
];
function motor(datos: JsonBi[] = filas): MotorBi {
  return { esquema: vi.fn(async () => ({ columnas })), ejecutar: vi.fn(async q => datos.slice(q.offset, q.offset + q.limit)) };
}
function origen(datos: Record<string, string | number | null>[], mapa: Record<string, string>): ExtraccionBi {
  return { filas: datos, columnas: Object.entries(mapa).map(([nombreColumna, etiquetaUi]) => ({ nombreColumna, etiquetaUi })), paginas: 1, huella: 'h' };
}
afterEach(() => vi.useRealTimers());
describe('Extracción cruda paginada', () => {
  it('lee hasta la página vacía, comprueba dos pasadas y usa identificadores técnicos para ordenar', async () => {
    const bi = motor(), r = await crearLectorBi(bi, { tamanoPagina: 2 }).leer(57);
    expect(r.filas).toEqual(filas); expect(r.paginas).toBe(3);
    expect(vi.mocked(bi.ejecutar).mock.calls.map(([q]) => q.offset)).toEqual([0, 2, 3, 0, 2, 3]);
    for (const [q] of vi.mocked(bi.ejecutar).mock.calls) {
      expect(q).toMatchObject({ dimensions: [], metrics: [], filters: [], sorts: [{ column: 'nci', direction: 'ASC' }, { column: 'actos', direction: 'ASC' }, { column: 'total_por_actos', direction: 'ASC' }, { column: 'fcingreso', direction: 'ASC' }] });
      expect(q).not.toHaveProperty('timeFilter');
    }
  });
  it('no trunca si el servidor devuelve páginas menores al límite solicitado', async () => {
    const bi = motor(); vi.mocked(bi.ejecutar).mockImplementation(async q => filas.slice(q.offset, q.offset + 1));
    const r = await crearLectorBi(bi).leer(57); expect(r.filas).toHaveLength(3);
    expect(vi.mocked(bi.ejecutar).mock.calls.map(([q]) => q.offset)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
  });
  it.each([{ rows: filas }, [[filas[0]]], [null], [{ NCI: 'A' }], [{ ...filas[0], Actos: {} }]])('rechaza envolturas y filas incompatibles con el contrato', async respuesta => {
    const bi = motor(); vi.mocked(bi.ejecutar).mockResolvedValue(respuesta as JsonBi);
    await expect(crearLectorBi(bi).leer(57)).rejects.toMatchObject({ statusCode: 502 });
  });
  it('rechaza etiquetas ambiguas sin consultar registros', async () => {
    const bi = motor(); vi.mocked(bi.esquema).mockResolvedValue({ columnas: [columnas[0], { nombreColumna: 'otra', etiquetaUi: 'nci' }] });
    await expect(crearLectorBi(bi).leer(57)).rejects.toMatchObject({ statusCode: 502 }); expect(bi.ejecutar).not.toHaveBeenCalled();
  });
  it('conserva actos idénticos del dataset 16 sin deduplicarlos por NCI', async () => {
    const bi = motor([filas[0], filas[0]]); const r = await crearLectorBi(bi).leer(16); expect(r.filas).toHaveLength(2);
  });
  it('extrae NCI repetidos y numéricos para validarlos por indicador, sin bloquear todo el reporte', async () => {
    const datos = [{ ...filas[0], NCI: 12 }, { ...filas[0], NCI: 12 }];
    const r = await crearLectorBi(motor(datos), { tamanoPagina: 1 }).leer(57);
    expect(r.filas).toEqual(datos);
    const calculado = calcularOrigenBi('foraneos', periodo, r);
    expect(calculado.metricas.map(m => m.valor)).toEqual([1, 3]);
    expect(calculado.calidadIdentificadores?.find(c => c.alcance === 'acumulado')).toMatchObject({ numericos: 2, filasRepetidas: 1, vacios: 0, invalidos: 0 });
  });
  it('limita un servidor que ignora offset sin devolver un total parcial', async () => {
    const bi = motor(); vi.mocked(bi.ejecutar).mockResolvedValue([filas[0]]);
    await expect(crearLectorBi(bi, { maxFilas: 3 }).leer(16)).rejects.toThrow('límite');
  });
  it('conserva páginas idénticas legítimas de actos y de cruces de pagos', async () => {
    for (const dataset of [16, 58]) {
      const bi = motor([filas[0], filas[0]]);
      const cs = dataset === 58 ? columnas.map((c, i) => i === 0 ? { ...c, nombreColumna: 'folio_solicitud' } : c) : columnas;
      vi.mocked(bi.esquema).mockResolvedValue({ columnas: cs });
      expect((await crearLectorBi(bi, { tamanoPagina: 1 }).leer(dataset)).filas).toHaveLength(2);
    }
  });
  it.each([{ maxFilas: 1 }, { maxBytes: 10 }])('rechaza extracciones que exceden límites %j', async opciones => {
    await expect(crearLectorBi(motor(), opciones).leer(57)).rejects.toThrow('límite');
  });
  it('rechaza páginas mayores al límite', async () => {
    const bi = motor(); vi.mocked(bi.ejecutar).mockResolvedValue(filas);
    await expect(crearLectorBi(bi, { tamanoPagina: 2 }).leer(57)).rejects.toThrow('tamaño de página');
  });
  it('detecta cambios entre pasadas incluso con el mismo número de registros', async () => {
    const bi = motor(); let pasadas = 0;
    vi.mocked(bi.ejecutar).mockImplementation(async q => {
      if (q.offset === 0) pasadas++;
      return q.offset ? [] : [{ ...filas[0], 'Total Por Actos': pasadas }];
    });
    await expect(crearLectorBi(bi).leer(57)).rejects.toMatchObject({ statusCode: 409 });
  });
  it('cancela la extracción completa y libera el lector', async () => {
    const bi = motor(); vi.mocked(bi.esquema).mockImplementation(async (_id, signal) => new Promise((_r, reject) => signal!.addEventListener('abort', () => reject(new Error('cancelado')), { once: true })));
    const lector = crearLectorBi(bi), c = new AbortController(), tarea = lector.leer(57, c.signal);
    await expect(lector.leer(57)).rejects.toMatchObject({ statusCode: 429 });
    c.abort(); await expect(tarea).rejects.toBeDefined();
    vi.mocked(bi.esquema).mockResolvedValue({ columnas }); await expect(lector.leer(57)).resolves.toMatchObject({ filas });
  });
  it('aplica un tiempo máximo a toda la extracción', async () => {
    vi.useFakeTimers(); const bi = motor();
    vi.mocked(bi.esquema).mockImplementation(async (_id, signal) => new Promise((_r, reject) => signal!.addEventListener('abort', () => reject(new Error('tiempo')), { once: true })));
    const resultado = expect(crearLectorBi(bi, { esperaMs: 20 }).leer(57)).rejects.toMatchObject({ statusCode: 504 });
    await vi.advanceTimersByTimeAsync(20); await resultado;
  });
});
describe('Cálculos de PRISMA sobre registros crudos', () => {
  it('acumula usuarios desde el 14 de marzo de 2025, sin CURP y sin depender del lunes seleccionado', () => {
    const datos = [
      { Fecha: '2025-03-13T23:59:59.999999' }, { Fecha: '2025-03-14T00:00:00' },
      { Fecha: '2025-09-30T12:00:00' }, { Fecha: '2026-12-06T12:00:00' },
      { Fecha: '2026-12-07T00:00:00' }, { Fecha: '2026-12-11T23:59:59.999999' }, { Fecha: '2026-12-12T00:00:00' },
    ];
    const fuente = origen(datos, { fecha_registro: 'Fecha' });
    for (const desde of ['2026-12-07', '2026-12-08', '2026-01-01']) {
      const r = calcularOrigenBi('ciudadano', { desde, hasta: '2026-12-11' }, fuente);
      expect(r.metricas.map(m => m.valor)).toEqual([5]); expect(r.metricas[0].clave).toBe('usuariosAlCorte');
      expect(r.ventanaDatos).toEqual({ tipo: 'acumulado', desde: '2025-03-14', hasta: '2026-12-11' });
      expect(r.calidadIdentificadores).toBeUndefined();
    }
    expect(calcularOrigenBi('ciudadano', { desde: '2026-12-01', hasta: '2026-12-04' }, fuente).metricas[0].valor).toBe(2);
    expect(calcularOrigenBi('ciudadano', { desde: '2025-03-01', hasta: '2025-03-13' }, fuente).metricas[0].valor).toBe(0);
  });
  it('extrae el padrón de usuarios aunque el esquema no incluya CURP ni correo', async () => {
    const bi: MotorBi = { esquema: vi.fn(async () => ({ columnas: [{ nombreColumna: 'fecha_registro', etiquetaUi: 'Fecha' }] })),
      ejecutar: vi.fn(async q => [{ Fecha: '2025-03-14T00:00:00' }, { Fecha: '2026-12-11T23:59:59.999999' }].slice(q.offset, q.offset + q.limit)) };
    const r = await crearServicioOrigenBi(crearLectorBi(bi), () => '2026-12-13').consultar('ciudadano', periodo);
    expect(r.metricas.map(m => m.valor)).toEqual([2]);
    expect(vi.mocked(bi.ejecutar).mock.calls[0][0].sorts).toEqual([{ column: 'fecha_registro', direction: 'ASC' }]);
  });
  it('incluye solicitudes y actos de semanas anteriores en los acumulados de las otras fuentes', () => {
    const fechas = ['2025-12-01T12:00:00', '2026-12-09T12:00:00', '2026-12-12T00:00:00'];
    const portal = origen(fechas.map((Fecha, i) => ({ Fecha, Folio: String(i) })), { 'Fecha de solicitud': 'Fecha', 'Folio de la solicitud': 'Folio' });
    expect(calcularOrigenBi('portal-notarios', periodo, portal).metricas[0].valor).toBe(2);
    const actos = origen(fechas.map((Fecha, i) => ({ Fecha, NCI: String(i) })), { fecha_firma: 'Fecha', nci: 'NCI' });
    for (const id of ['notarios', 'vivienda'] as const) expect(calcularOrigenBi(id, periodo, actos).metricas.map(m => m.valor)).toEqual([2, 2]);
    const foraneos = { columnas, filas: filas.map((f, i) => ({ ...f, 'Fecha De Ingreso': fechas[i] })), paginas: 1, huella: 'h' };
    expect(calcularOrigenBi('foraneos', periodo, foraneos).metricas.map(m => m.valor)).toEqual([2, 5]);
  });
  it('cuenta una solicitud y sus actos una vez con copias idénticas, incluso mezclando NCI numérico y textual', () => {
    const datos = [{ ...filas[0], NCI: 12025 }, { ...filas[0], NCI: '12025' }, filas[1]];
    const r = calcularOrigenBi('foraneos', periodo, { columnas, filas: datos, paginas: 1, huella: 'h' });
    expect(r.metricas.map(m => m.valor)).toEqual([2, 5]);
    expect(r.calidadIdentificadores?.find(c => c.alcance === 'acumulado')).toMatchObject({ filas: 3, unicos: 2, filasRepetidas: 1, entidadesConDatosDistintos: 0, numericos: 1 });
    expect(JSON.stringify(r)).not.toContain('12025');
  });
  it('cuenta NCI distintos pero no suma actos si las filas de una solicitud se contradicen', () => {
    const r = calcularOrigenBi('foraneos', periodo, { columnas, filas: [filas[0], { ...filas[0], 'Total Por Actos': 40 }], paginas: 1, huella: 'h' });
    expect(r.metricas.map(m => m.valor)).toEqual([1, null]);
    expect(r.metricas[1].pendiente).toContain('1 NCI repetidos tienen datos diferentes');
    expect(r.calidadIdentificadores?.[0]).toMatchObject({ entidadesConDatosDistintos: 1, filasRepetidas: 1 });
  });
  it('no bloquea el período por un NCI vacío en registros de otra fecha', () => {
    const datos = [filas[0], { ...filas[2], NCI: null }];
    const r = calcularOrigenBi('foraneos', periodo, { columnas, filas: datos, paginas: 1, huella: 'h' });
    expect(r.metricas.map(m => m.valor)).toEqual([1, 3]);
    expect(r.calidadIdentificadores?.map(c => c.vacios)).toEqual([1, 0]);
  });
  it('distingue NCI vacíos e inválidos del período sin descartar filas ni inventar totales', () => {
    const r = calcularOrigenBi('foraneos', periodo, { columnas, filas: [{ ...filas[0], NCI: null }, { ...filas[1], NCI: 1.5 }], paginas: 1, huella: 'h' });
    expect(r.metricas.map(m => m.valor)).toEqual([null, null]);
    expect(r.metricas[0].pendiente).toContain('1 identificadores vacíos y 1 inválidos');
    expect(r.calidadIdentificadores?.find(c => c.alcance === 'acumulado')).toMatchObject({ vacios: 1, invalidos: 1, filas: 2 });
  });
  it('suma actos de solicitudes ingresadas sin repartirlos entre conceptos', () => {
    const r = calcularOrigenBi('foraneos', periodo, { columnas, filas, paginas: 1, huella: 'h' });
    expect(r.metricas.map(m => m.valor)).toEqual([2, 5]); expect(r).not.toHaveProperty('tramites');
    expect(r.pendientes.join(' ')).toContain('pleca');
    expect(JSON.stringify(r)).not.toContain('BI14'); expect(JSON.stringify(r)).not.toContain('"NCI":"A"');
  });
  it.each(['2026-12-07T00:00:00Z', '2026-12-07T00:00:00-05:00', '2026-02-30T00:00:00', '2026-12-07T24:00:00', null])('deja pendientes las fechas inválidas o ambiguas %j sin convertirlas en cero', fecha => {
    const r = calcularOrigenBi('foraneos', periodo, { columnas, filas: [{ ...filas[0], 'Fecha De Ingreso': fecha }], paginas: 1, huella: 'h' });
    expect(r.metricas.every(m => m.valor === null && !!m.pendiente)).toBe(true);
  });
  it.each([null, '', '2.5', '-1', '9007199254740993'])('no suma cantidades de actos inválidas %j', valor => {
    const r = calcularOrigenBi('foraneos', periodo, { columnas, filas: [{ ...filas[0], 'Total Por Actos': valor }], paginas: 1, huella: 'h' });
    expect(r.metricas[0].valor).toBe(1); expect(r.metricas[1].valor).toBeNull();
  });
  it('cuenta actos por fila y solicitudes por NCI en lugar de usar una sola regla DISTINCT', () => {
    const r = calcularOrigenBi('notarios', periodo, origen([
      { Nci: 'A', Firma: '2026-12-08T12:00:00' }, { Nci: 'A', Firma: '2026-12-08T12:00:00' }, { Nci: 'B', Firma: '2026-12-12T00:00:00' },
    ], { nci: 'Nci', fecha_firma: 'Firma' }));
    expect(r.metricas.map(m => m.valor)).toEqual([2, 1]);
  });
  it('deduplica inscripciones y CURP sin sumar pagos ni inferir vigencia', () => {
    const fila = { Folio: 'A', Curp: 'C-PRUEBA', Fecha: '2026-12-01T12:00:00', Monto: 500 };
    const r = calcularOrigenBi('alertas', periodo, origen([fila, fila, { ...fila, Folio: 'B' }], { folio_solicitud: 'Folio', curp: 'Curp', fecha_solicitud: 'Fecha', monto: 'Monto' }));
    expect(r.metricas.map(m => m.valor)).toEqual([2, 1]); expect(r.metricas.some(m => /monto|activas/i.test(m.clave))).toBe(false);
  });
  it('cuenta cada perfil acumulado sin deduplicarlo por CURP ni recortarlo a la semana', () => {
    const r = calcularOrigenBi('ciudadano', periodo, origen([
      { Curp: 'curp-prueba', Fecha: '2026-12-01' }, { Curp: ' CURP-PRUEBA ', Fecha: '2026-12-08' }, { Curp: 'otra', Fecha: '2026-12-12' },
    ], { curp: 'Curp', fecha_registro: 'Fecha' }));
    expect(r.metricas.map(m => m.valor)).toEqual([2]); expect(JSON.stringify(r)).not.toContain('CURP');
  });
  it('cuenta un usuario aunque su CURP esté vacía', () => {
    const r = calcularOrigenBi('ciudadano', periodo, origen([{ Curp: '', Fecha: '2026-12-08' }], { curp: 'Curp', fecha_registro: 'Fecha' }));
    expect(r.metricas.map(m => m.valor)).toEqual([1]);
  });
  it('respeta columnas técnicas y etiquetas con espacios y acentos en Portal Notarios', () => {
    const r = calcularOrigenBi('portal-notarios', periodo, origen([{ Folio: 'A', Fecha: '2026-12-09T11:11:11' }], { 'Folio de la solicitud': 'Folio', 'Fecha de solicitud': 'Fecha' }));
    expect(r.metricas[0].valor).toBe(1);
  });
  it('devuelve cero sólo para una extracción vacía con esquema válido', () => {
    const r = calcularOrigenBi('foraneos', periodo, { columnas, filas: [], paginas: 1, huella: 'h' }); expect(r.metricas.map(m => m.valor)).toEqual([0, 0]);
    expect(calcularOrigenBi('foraneos', periodo, { columnas: [], filas: [], paginas: 1, huella: 'h' }).metricas.map(m => m.valor)).toEqual([null, null]);
  });
  it('valida permisos de dataset y fechas antes de extraer y no devuelve filas personales', async () => {
    const lector = { leer: vi.fn(async () => ({ columnas, filas, paginas: 1, huella: 'h' })) }, servicio = crearServicioOrigenBi(lector, () => '2026-12-13');
    await expect(servicio.consultar('ajeno', periodo)).rejects.toMatchObject({ statusCode: 404 });
    await expect(servicio.consultar('foraneos', { ...periodo, hasta: '2026-02-30' })).rejects.toMatchObject({ statusCode: 400 });
    expect(lector.leer).not.toHaveBeenCalled();
    const r = await servicio.consultar('foraneos', periodo); expect(r).toMatchObject({ datasetId: 57, filasLeidas: 3 }); expect(r).not.toHaveProperty('filas');
  });
});
describe('Normalización y revisión de identificadores', () => {
  it.each([0, 123, Number.MAX_SAFE_INTEGER])('acepta el entero JSON seguro %s', valor => {
    expect(identificarBi(valor)).toEqual({ tipo: 'numero', clave: String(valor) });
  });
  it.each([-1, 1.5, Number.MAX_SAFE_INTEGER + 1, true, {}, Infinity, NaN])('no transforma en identificador el valor inválido %j', valor => {
    expect(identificarBi(valor).tipo).toBe('invalido');
  });
  it('conserva ceros iniciales y no sustituye una CURP por un número', () => {
    expect(exigirIdentificadoresBi([{ NCI: '0012' }, { NCI: 12 }], 'NCI')).toEqual(['0012', '12']);
    expect(() => exigirIdentificadoresBi([{ CURP: 12 }], 'CURP', false)).toThrow('1 inválidos');
  });
  it('compara contenido sin depender del orden de las propiedades y publica sólo cantidades', () => {
    const r = revisarIdentificadoresBi([{ NCI: '123456789', Actos: 'A' }, { Actos: 'A', NCI: '123456789' }], 'NCI', 'periodo');
    expect(r.calidad).toMatchObject({ filasRepetidas: 1, entidadesConDatosDistintos: 0 });
    expect(JSON.stringify(r.calidad)).not.toContain('123456789');
    expect(r.filasUnicas).toHaveLength(1);
  });
});

describe('Cantidades equivalentes al formulario', () => {
  it('ofrece usuarios como campo sin depender de CURP y no inventa correspondencias para otros reportes', async () => {
    const datos = origen([{ Fecha: '2025-03-14T00:00:00' }, { Fecha: '2026-12-11T23:59:59' }], { fecha_registro: 'Fecha' });
    const lector = { leer: vi.fn(async () => datos) };
    const r = await crearServicioOrigenBi(lector, () => '2026-12-13').consultar('ciudadano', periodo);
    expect(r.valoresCaptura).toEqual([{ campo: 'usuarios', valor: '2' }]);
    const otro = await crearServicioOrigenBi(crearLectorBi(motor()), () => '2026-12-13').consultar('foraneos', periodo);
    expect(otro.valoresCaptura).toEqual([]);
  });
});
