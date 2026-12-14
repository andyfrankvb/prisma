import { describe, expect, it, vi } from 'vitest';
import { crearMotorBi, ConsultaBi } from '../../modules/reportes-estadisticos/motor-bi';
const config = { url: 'http://10.1.100.135:30516', token: 'token-ficticio-solo-servidor' };
const consulta: ConsultaBi = { datasetId: 57, dimensions: [], metrics: [], filters: [], sorts: [{ column: 'nci', direction: 'ASC' }], limit: 1000, offset: 0 };
describe('Transporte Motor BI según documentación', () => {
  it('consulta metadata y extrae registros sin pedir cálculos al Motor BI', async () => {
    const pedir = vi.fn(async (_url: string, _init: RequestInit) => Response.json([{ NCI: 'prueba-12' }]));
    const bi = crearMotorBi(pedir, config); await bi.esquema(57); await bi.ejecutar(consulta);
    expect(pedir.mock.calls[0][0]).toBe(config.url + '/api/report/dataset/57'); expect(pedir.mock.calls[1][0]).toBe(config.url + '/api/report/execute');
    expect(pedir.mock.calls[1][1]).toMatchObject({ method: 'POST', body: JSON.stringify(consulta), redirect: 'error', headers: { Authorization: 'Bearer ' + config.token } });
  });
  it('rechaza datasets ajenos antes de pedir', async () => {
    const pedir = vi.fn(); await expect(crearMotorBi(pedir, config).esquema(1)).rejects.toMatchObject({ statusCode: 400 }); expect(pedir).not.toHaveBeenCalled();
  });
  it.each([Response.json({}, { status: 401 }), new Response('<html>Acceso</html>', { headers: { 'content-type': 'text/html' } }), new Response('{mal}', { headers: { 'content-type': 'application/json' } }), Response.json({ texto: 'x'.repeat(8 * 1024 * 1024) })])('rechaza errores y respuestas inválidas', async r => {
    await expect(crearMotorBi(vi.fn(async () => r), config).esquema(16)).rejects.toMatchObject({ statusCode: 502 });
  });
  it('admite el dataset de apoyo 28 y el filtro categórico documentado', async () => {
    const pedir = vi.fn(async () => Response.json([])), bi = crearMotorBi(pedir, config);
    await bi.esquema(28); await bi.ejecutar({ ...consulta, filters: [{ column: 'estatus', value: 'Solicitud firmada' }] });
    expect(JSON.parse(pedir.mock.calls[1][1].body as string).filters).toEqual([{ column: 'estatus', value: 'Solicitud firmada' }]);
  });
  it('rechaza URL con credenciales', async () => {
    const pedir = vi.fn(); await expect(crearMotorBi(pedir, { url: 'http://u:p@host', token: '' }).esquema(16)).rejects.toMatchObject({ statusCode: 503 }); expect(pedir).not.toHaveBeenCalled();
  });
  it('cancela y limita la espera a diez segundos', async () => {
    const pedir: typeof fetch = vi.fn((_url, init) => new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('abort')), { once: true })));
    const bi = crearMotorBi(pedir, config), c = new AbortController(), p = bi.esquema(16, c.signal); c.abort(); await expect(p).rejects.toBeDefined();
    vi.useFakeTimers(); const timeout = bi.esquema(16), resultado = expect(timeout).rejects.toMatchObject({ statusCode: 502 }); await vi.advanceTimersByTimeAsync(10000); await resultado; vi.useRealTimers();
  });
});
