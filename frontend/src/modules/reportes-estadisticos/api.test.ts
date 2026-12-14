import { afterEach, describe, expect, it, vi } from 'vitest';
import { crearReportesEstadisticosApi } from '../../services/reportesEstadisticosApi';
import { ultimaSemanaCompleta } from './periodo';
import type { VistaPreviaReporte } from './types';

const vista: VistaPreviaReporte = { id: 'ciudadano', periodo: { desde:'2026-10-19',hasta:'2026-10-23' }, fuente:'dummy', titulo:'PORTAL CIUDADANO', svg:'<svg/>', huella:'a'.repeat(64) };
const storage = { getItem: vi.fn(() => 'sesion-local'), removeItem: vi.fn() };
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
describe('Cliente HTTP separado de Reportes', () => {
  it('si faltan datos al exportar conserva sin datos y no lo confunde con cambios de cifras', async () => {
    vi.stubGlobal('localStorage',storage);
    const pedir=vi.fn(async () => Response.json({ message:'Sin datos. Contacte al administrador.' },{status:409}));
    await expect(crearReportesEstadisticosApi(pedir).exportar(vista)).rejects.toMatchObject({status:409,message:'Sin datos. Contacte al administrador.'});
  });
  it('usa un mensaje sencillo sin exponer controles de consulta ni errores de la fuente', async () => {
    vi.stubGlobal('localStorage', storage);
    const pedir = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>()
      .mockResolvedValueOnce(Response.json({ message: 'Captura ausente: cargue datos' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ message: 'Motor BI HTTP 500 SQL servidor interno' }, { status: 502 }));
    const api = crearReportesEstadisticosApi(pedir);
    expect(api).not.toHaveProperty('origenBi');
    await expect(api.generar('ciudadano', vista.periodo)).rejects.toMatchObject({ status: 409, message: 'Sin datos. Contacte al administrador.' });
    await expect(api.generar('ciudadano', vista.periodo)).rejects.toMatchObject({ status: 502, message: 'Sin datos. Contacte al administrador.' });
  });
  it('envía sesión, período y cancelación; devuelve el documento del API', async () => {
    vi.stubGlobal('localStorage',storage);
    const pedir = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>().mockResolvedValue(new Response(JSON.stringify(vista),{headers:{'content-type':'application/json'}}));
    const api=crearReportesEstadisticosApi(pedir), ab=new AbortController();
    expect(await api.generar('ciudadano',vista.periodo,ab.signal)).toEqual(vista);
    expect(pedir.mock.calls[0][0]).toContain('/reportes-estadisticos/reportes/ciudadano?desde=2026-10-19&hasta=2026-10-23');
    expect(pedir.mock.calls[0][1]).toMatchObject({signal:ab.signal,headers:{Authorization:'Bearer sesion-local'},cache:'no-store'});
  });
  it('descarga el PDF del API con la huella de la vista previa', async () => {
    vi.stubGlobal('localStorage',storage);
    const pedir=vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>().mockResolvedValue(new Response('%PDF-1.4',{headers:{'content-type':'application/pdf'}}));
    const blob=await crearReportesEstadisticosApi(pedir).exportar(vista);
    expect(await blob.text()).toBe('%PDF-1.4');
    expect(pedir.mock.calls[0][0]).toContain('/ciudadano/pdf?');
    expect(pedir.mock.calls[0][0]).toContain('huella='+vista.huella);
  });
  it('presenta el error 409 y rechaza una página HTML en lugar de un PDF', async () => {
    vi.stubGlobal('localStorage',storage);
    const pedir=vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>().mockResolvedValueOnce(new Response(JSON.stringify({message:'Actualiza la vista previa'}),{status:409})).mockResolvedValueOnce(new Response('<html/>',{headers:{'content-type':'text/html'}}));
    const api=crearReportesEstadisticosApi(pedir);
    await expect(api.exportar(vista)).rejects.toThrow('Actualiza la vista previa');
    await expect(api.exportar(vista)).rejects.toThrow('PDF válido');
  });
  it('invalida la sesión ante un 401 y no fabrica datos de respaldo', async () => {
    vi.stubGlobal('localStorage',storage);vi.stubGlobal('window',{location:{href:''}});
    const pedir=vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>().mockResolvedValue(new Response(JSON.stringify({message:'Sesión vencida'}),{status:401}));
    await expect(crearReportesEstadisticosApi(pedir).generar('ciudadano',vista.periodo)).rejects.toThrow('Sesión vencida');
    expect(storage.removeItem).toHaveBeenCalledTimes(3);expect(window.location.href).toBe('/login');
  });
  it('consulta las 13 vistas y descarga el PDF completo con su huella', async () => {
    vi.stubGlobal('localStorage', storage);
    const completa = { periodo: vista.periodo, huella: 'b'.repeat(64), reportes: [vista] };
    const pedir = vi.fn<[RequestInfo | URL, RequestInit?], Promise<Response>>()
      .mockResolvedValueOnce(Response.json(completa)).mockResolvedValueOnce(new Response('%PDF-completo', { headers: { 'content-type': 'application/pdf' } }));
    const api = crearReportesEstadisticosApi(pedir), controller = new AbortController();
    expect(await api.generarTodos(vista.periodo, controller.signal)).toEqual(completa);
    expect(await (await api.exportarTodos(completa, controller.signal)).text()).toBe('%PDF-completo');
    expect(pedir.mock.calls[0][0]).toContain('/reportes-estadisticos/todos?'); expect(pedir.mock.calls[1][0]).toContain('/todos/pdf?');
    expect(pedir.mock.calls[1][0]).toContain('huella=' + completa.huella);
    expect(pedir.mock.calls[1][1]).toMatchObject({ signal: controller.signal, headers: { Authorization: 'Bearer sesion-local' }, cache: 'no-store' });
  });
  it('presenta sin datos al pedir un PDF completo que no puede completarse', async () => {
    vi.stubGlobal('localStorage', storage);
    const pedir = vi.fn(async () => Response.json({ message: 'Faltan datos: Portal Ciudadano' }, { status: 409 }));
    await expect(crearReportesEstadisticosApi(pedir).generarTodos(vista.periodo)).rejects.toThrow('Sin datos. Contacte al administrador.');
  });
  it('calcula semanas completas sin depender del código del backend', () => {
    expect(ultimaSemanaCompleta('2026-12-13')).toEqual({desde:'2026-12-07',hasta:'2026-12-11'});
  });
});
