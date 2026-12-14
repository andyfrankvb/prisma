import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearCargaReportesApi, ErrorCargaReportes } from '../../services/cargaReportesApi';
import type { GuardarCaptura } from './types';
const storage = { getItem: vi.fn(() => 'sesion-captura'), removeItem: vi.fn() };
const datos: GuardarCaptura = { periodo: { desde: '2026-12-07', hasta: '2026-12-11' }, baseVersion: 2, fuente: 'Área responsable', observaciones: 'Corrección', captura: { cancelaciones: '15' } };
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe('Cliente de captura independiente', () => {
  it('obtiene el responsable del servidor con la sesión autenticada', async () => {
    vi.stubGlobal('localStorage', storage);
    const pedir = vi.fn(async () => Response.json({ id: 7, nombre: 'Responsable local' })), c = new AbortController();
    expect(await crearCargaReportesApi(pedir).responsable(c.signal)).toEqual({ id: 7, nombre: 'Responsable local' });
    expect(pedir.mock.calls[0]).toBeDefined();
    expect(pedir).toHaveBeenCalledWith(expect.stringContaining('/responsable'), expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer sesion-captura' }), signal: c.signal, cache: 'no-store' }));
  });
  it('solicita cantidades calculadas al backend sin contactar directamente al Motor BI', async () => {
    vi.stubGlobal('localStorage', storage);
    const pedir = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>().mockImplementation(async () => Response.json({ id: '12345678-1234-1234-1234-123456789012', estado: 'completada', resultado: { metricas: [] }, progreso: null }));
    const c = new AbortController(); await crearCargaReportesApi(pedir).origenBi!('foraneos', datos.periodo, c.signal);
    expect(pedir.mock.calls[0][0]).toContain('/carga-reportes-estadisticos/foraneos/origen-bi/tareas');
    expect(pedir.mock.calls[0][1]).toMatchObject({ method: 'POST', body: JSON.stringify(datos.periodo), signal: c.signal, cache: 'no-store', headers: { Authorization: 'Bearer sesion-captura' } });
    expect(pedir.mock.calls[0][0]).not.toContain('10.1.100.135');
  });
  it('consulta progreso sin mantener una petición abierta y entrega sólo el resultado final', async () => {
    vi.useFakeTimers(); vi.stubGlobal('localStorage', storage);
    const id = '12345678-1234-1234-1234-123456789012', progreso = vi.fn();
    const pedir = vi.fn().mockResolvedValueOnce(Response.json({ id, estado: 'procesando', progreso: { pasada: 1, paginas: 5, filasLeidas: 5000 } }))
      .mockResolvedValueOnce(Response.json({ id, estado: 'procesando', progreso: { pasada: 2, paginas: 5, filasLeidas: 5000 } }))
      .mockResolvedValueOnce(Response.json({ id, estado: 'completada', progreso: null, resultado: { metricas: [{ valor: 100005 }] } }));
    const tarea = crearCargaReportesApi(pedir).origenBi!('notarios', datos.periodo, undefined, progreso);
    await vi.advanceTimersByTimeAsync(3000); expect(await tarea).toEqual({ metricas: [{ valor: 100005 }] });
    expect(pedir.mock.calls.map(([, init]) => init.method)).toEqual(['POST', 'GET', 'GET']);
    expect(progreso).toHaveBeenCalledWith({ pasada: 2, paginas: 5, filasLeidas: 5000 });
  });
  it('envía cancelación al servidor al abandonar el sondeo', async () => {
    vi.useFakeTimers(); vi.stubGlobal('localStorage', storage);
    const id = '12345678-1234-1234-1234-123456789012', pedir = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>(async () => Response.json({ id, estado: 'procesando', progreso: null }));
    const c = new AbortController(), tarea = crearCargaReportesApi(pedir).origenBi!('notarios', datos.periodo, c.signal), rechazo = expect(tarea).rejects.toBeDefined();
    await vi.advanceTimersByTimeAsync(0); c.abort(); await rechazo; await vi.advanceTimersByTimeAsync(0);
    expect(pedir.mock.calls).toHaveLength(2); expect(pedir.mock.calls[1][1]).toMatchObject({ method: 'DELETE' }); expect(pedir.mock.calls[1][0]).toContain(id);
  });
  it('presenta el fallo de una tarea sin devolver métricas incompletas', async () => {
    vi.stubGlobal('localStorage', storage);
    const pedir = vi.fn(async () => Response.json({ id: '12345678-1234-1234-1234-123456789012', estado: 'fallida', error: 'La fuente cambió.', progreso: null }));
    await expect(crearCargaReportesApi(pedir).origenBi!('notarios', datos.periodo)).rejects.toMatchObject({ message: 'La fuente cambió.' });
    expect(pedir).toHaveBeenCalledTimes(1);
  });
  it('consulta formulario e historial del período exacto con sesión y cancelación', async () => {
    vi.stubGlobal('localStorage', storage);
    const pedir = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>().mockImplementation(async () => Response.json({ versiones: [], ultimaVersion: 0 }));
    const c = new AbortController(), api = crearCargaReportesApi(pedir); await api.formularios(c.signal); await api.historial('infonavit', datos.periodo, c.signal);
    expect(pedir.mock.calls[0][0]).toContain('/carga-reportes-estadisticos/formularios');
    expect(pedir.mock.calls[1][0]).toContain('/infonavit?desde=2026-12-07&hasta=2026-12-11');
    expect(pedir.mock.calls[1][1]).toMatchObject({ headers: { Authorization: 'Bearer sesion-captura' }, cache: 'no-store', signal: c.signal });
  });
  it('previsualiza y guarda sin convertir textos ni calcular cifras en frontend', async () => {
    vi.stubGlobal('localStorage', storage);
    const pedir = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>().mockImplementation(async () => Response.json({}));
    const api = crearCargaReportesApi(pedir); await api.previsualizar('infonavit', datos); await api.guardar('infonavit', datos);
    expect(pedir.mock.calls[0][0]).toContain('/infonavit/vista-previa'); expect(pedir.mock.calls[1][0]).toContain('/infonavit/versiones');
    expect(pedir.mock.calls[1][1]).toMatchObject({ method: 'POST', body: JSON.stringify(datos), headers: { 'Content-Type': 'application/json' } });
  });
  it('conserva el estado 409 para resolver conflictos de edición', async () => {
    vi.stubGlobal('localStorage', storage);
    const pedir = vi.fn(async () => Response.json({ message: 'Otra persona guardó' }, { status: 409 }));
    await expect(crearCargaReportesApi(pedir).guardar('infonavit', datos)).rejects.toMatchObject({ status: 409, message: 'Otra persona guardó' });
  });
  it('rechaza HTML e invalida la sesión vencida', async () => {
    vi.stubGlobal('localStorage', storage); vi.stubGlobal('window', { location: { href: '' } });
    const pedir = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>()
      .mockResolvedValueOnce(new Response('<html/>', { headers: { 'content-type': 'text/html' } })).mockResolvedValueOnce(Response.json({}, { status: 401 }));
    const api = crearCargaReportesApi(pedir); await expect(api.formularios()).rejects.toBeInstanceOf(ErrorCargaReportes); await expect(api.formularios()).rejects.toMatchObject({ status: 401 });
    expect(storage.removeItem).toHaveBeenCalledTimes(3); expect(window.location.href).toBe('/login');
  });
});
