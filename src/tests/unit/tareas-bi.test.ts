import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../db', () => ({ db: () => { const q = { where: () => q, select: () => q, join: () => q, andWhere: () => q, first: async () => ({ activo: true, password_debe_cambiar: false }) }; return q; } }));
import { AppError } from '../../utils/AppError';
import { crearGestorTareasBi } from '../../modules/carga-reportes/tareas-bi';
import { crearRouterCargaReportes } from '../../modules/carga-reportes/carga.routes';
import { crearLectorBi } from '../../modules/reportes-estadisticos/motor-bi-crudo';
import { crearServicioOrigenBi } from '../../modules/reportes-estadisticos/origen-bi';
import type { ResultadoOrigenBi } from '../../modules/reportes-estadisticos/origen-bi';
import type { RepositorioCapturas } from '../../modules/carga-reportes/types';
const periodo = { desde: '2026-12-07', hasta: '2026-12-11' };
const resultado: ResultadoOrigenBi = { reporte: 'notarios', periodo, datasetId: 16, consultadoEn: '2026-12-13T00:00:00Z', filasLeidas: 10, paginas: 11, huella: 'h', metricas: [], pendientes: [], advertencias: [], ventanaDatos: { tipo: 'acumulado', hasta: periodo.hasta } };
const turno = () => new Promise<void>(resolve => setImmediate(resolve));
const esperaCancelable = (_id: string, _periodo: unknown, signal: AbortSignal) => new Promise<ResultadoOrigenBi>((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('cancelado')), { once: true }));
afterEach(() => vi.useRealTimers());
describe('Extracciones administrativas en segundo plano', () => {
  it('devuelve identificador y progreso, sin cantidades parciales, y publica sólo al terminar', async () => {
    let completar: (r: ResultadoOrigenBi) => void;
    const ejecutar = vi.fn(async (_id, _p, _s, progreso) => { progreso({ pasada: 1, paginas: 5, filasLeidas: 5000 }); return new Promise<ResultadoOrigenBi>(resolve => { completar = resolve; }); });
    const g = crearGestorTareasBi({ ejecutar }), t = g.iniciar(7, 'notarios', periodo);
    expect(t.estado).toBe('procesando'); expect(t.resultado).toBeUndefined(); await turno();
    expect(g.consultar(7, 'notarios', t.id)).toMatchObject({ progreso: { pasada: 1, paginas: 5, filasLeidas: 5000 } });
    expect(g.iniciar(7, 'notarios', periodo).id).toBe(t.id); expect(ejecutar).toHaveBeenCalledTimes(1);
    expect(() => g.iniciar(8, 'notarios', periodo)).toThrow('extracción en curso');
    expect(() => g.iniciar(7, 'foraneos', periodo)).toThrow('extracción en curso');
    completar!(resultado); await turno(); expect(g.consultar(7, 'notarios', t.id)).toMatchObject({ estado: 'completada', resultado });
  });
  it('no permite leer ni cancelar el trabajo de otra persona o de otro reporte', async () => {
    const g = crearGestorTareasBi({ ejecutar: esperaCancelable }), t = g.iniciar(7, 'notarios', periodo); await turno();
    expect(() => g.consultar(8, 'notarios', t.id)).toThrow('ya no está disponible');
    expect(() => g.cancelar(8, 'notarios', t.id)).toThrow('ya no está disponible');
    expect(() => g.consultar(7, 'foraneos', t.id)).toThrow('ya no está disponible');
    expect(g.cancelar(7, 'notarios', t.id).estado).toBe('cancelada'); await turno();
    expect(g.consultar(7, 'notarios', t.id).resultado).toBeUndefined();
  });
  it('una cancelación no publica una respuesta tardía ni libera el puesto antes de parar', async () => {
    let completar: (r: ResultadoOrigenBi) => void;
    const g = crearGestorTareasBi({ ejecutar: async () => new Promise(resolve => { completar = resolve; }) });
    const t = g.iniciar(7, 'notarios', periodo); await turno(); g.cancelar(7, 'notarios', t.id);
    expect(() => g.iniciar(8, 'notarios', periodo)).toThrow('extracción en curso');
    completar!(resultado); await turno(); expect(g.consultar(7, 'notarios', t.id)).toMatchObject({ estado: 'cancelada' });
    expect(g.consultar(7, 'notarios', t.id).resultado).toBeUndefined();
  });
  it.each([new AppError('La fuente cambió durante la comprobación.', 409), new Error('dato sensible ficticio')])('registra fallo sin publicar un resumen', async error => {
    const g = crearGestorTareasBi({ ejecutar: async () => { throw error; } }); const t = g.iniciar(7, 'notarios', periodo); await turno();
    const v = g.consultar(7, 'notarios', t.id); expect(v.estado).toBe('fallida'); expect(v.resultado).toBeUndefined(); expect(JSON.stringify(v)).not.toContain('dato sensible ficticio');
  });
  it('rechaza resultados de otro corte', async () => {
    const g = crearGestorTareasBi({ ejecutar: async () => ({ ...resultado, periodo: { ...periodo, hasta: '2026-12-04' } }) }); const t = g.iniciar(7, 'notarios', periodo); await turno();
    expect(g.consultar(7, 'notarios', t.id)).toMatchObject({ estado: 'fallida', error: 'La extracción devolvió otro reporte o corte.' });
  });
  it('cancela por tiempo máximo y por abandono, sin resultados parciales', async () => {
    vi.useFakeTimers();
    for (const opciones of [{ maxMs: 30, inactividadMs: 100 }, { maxMs: 100, inactividadMs: 20 }]) {
      const g = crearGestorTareasBi({ ...opciones, ejecutar: esperaCancelable }), t = g.iniciar(7, 'notarios', periodo);
      await vi.advanceTimersByTimeAsync(50); const v = g.consultar(7, 'notarios', t.id);
      expect(v.estado).toBe(opciones.maxMs === 30 ? 'fallida' : 'cancelada'); expect(v.resultado).toBeUndefined();
    }
  });
  it('caduca resultados y permite repetir una consulta terminada', async () => {
    let ahora = 0; const g = crearGestorTareasBi({ ejecutar: async () => resultado, retencionMs: 10, ahora: () => ahora });
    const t = g.iniciar(7, 'notarios', periodo); await turno(); ahora = 11;
    expect(() => g.consultar(7, 'notarios', t.id)).toThrow('ya no está disponible');
    const nuevo = g.iniciar(7, 'notarios', periodo); expect(nuevo.id).not.toBe(t.id); await turno();
  });
  it('completa dos pasadas de una fuente lenta en 132 segundos, superando el antiguo límite de 120', async () => {
    vi.useFakeTimers();
    const g = crearGestorTareasBi({ ejecutar: async (id, p, signal, progreso) => {
      const lector = crearLectorBi({ esquema: async () => ({ columnas: [{ nombreColumna: 'nci', etiquetaUi: 'NCI' }, { nombreColumna: 'fecha_firma', etiquetaUi: 'Fecha' }] }),
        ejecutar: async q => { await new Promise(resolve => setTimeout(resolve, 6000)); return q.offset < 10 ? [{ NCI: q.offset, Fecha: '2025-09-01T00:00:00' }] : []; } }, { tamanoPagina: 1, esperaMs: 900000, progreso });
      return crearServicioOrigenBi(lector, () => '2026-12-13').consultar(id, p, signal);
    } });
    const t = g.iniciar(7, 'notarios', periodo);
    for (let i = 0; i < 12; i++) { await vi.advanceTimersByTimeAsync(10000); expect(g.consultar(7, 'notarios', t.id).estado).toBe('procesando'); }
    expect(g.consultar(7, 'notarios', t.id).resultado).toBeUndefined(); await vi.advanceTimersByTimeAsync(20000);
    const final = g.consultar(7, 'notarios', t.id); expect(final.estado).toBe('completada'); expect(final.resultado?.metricas.map(m => m.valor)).toEqual([10, 10]);
  });
});
describe('HTTP de tareas: autorización y respuestas cortas', () => {
  const secret = 'prueba-tareas-local';
  const auth = (rol = 'SUPERADMIN', id = 7) => 'Bearer ' + jwt.sign({ id, rol, nombre: 'Responsable de prueba' }, secret);
  function app() {
    process.env.JWT_SECRET = secret;
    const repo: RepositorioCapturas = { historial: vi.fn(), guardar: vi.fn(), vigente: vi.fn() }, g = crearGestorTareasBi({ ejecutar: esperaCancelable });
    const a = express(); a.use(express.json()); a.use('/carga', crearRouterCargaReportes(repo, () => '2026-12-13', undefined, g));
    a.use((e: Error, _req: Request, res: Response, _next: NextFunction) => res.status(e instanceof AppError ? e.statusCode : 500).json({ message: e.message }));
    return { a, g, repo };
  }
  it('inicia con 202 y permite consultar/cancelar sin esperar a la extracción ni tocar capturas', async () => {
    const { a, repo } = app(); const inicio = await request(a).post('/carga/notarios/origen-bi/tareas').set('Authorization', auth()).send(periodo).expect(202);
    const ruta = '/carga/notarios/origen-bi/tareas/' + inicio.body.id;
    const r = await request(a).get(ruta).set('Authorization', auth()).expect(200); expect(r.body.estado).toBe('procesando'); expect(r.body.resultado).toBeUndefined();
    await request(a).get(ruta).set('Authorization', auth('SUPERADMIN', 8)).expect(404);
    await request(a).delete(ruta).set('Authorization', auth('SUPERADMIN', 8)).expect(404);
    await request(a).delete(ruta).set('Authorization', auth()).expect(200); await turno(); expect(repo.guardar).not.toHaveBeenCalled(); expect(repo.vigente).not.toHaveBeenCalled();
  });
  it('excluye lectores de iniciar, consultar y cancelar, aunque tengan permiso de módulo', async () => {
    const { a } = app();
    await request(a).post('/carga/notarios/origen-bi/tareas').set('Authorization', auth('DIRECTOR')).send(periodo).expect(403);
    await request(a).get('/carga/notarios/origen-bi/tareas/otro').set('Authorization', auth('DIRECTOR')).expect(403);
    await request(a).delete('/carga/notarios/origen-bi/tareas/otro').set('Authorization', auth('DIRECTOR')).expect(403);
  });
  it('valida período y reporte antes de crear trabajo', async () => {
    const { a } = app();
    await request(a).post('/carga/notarios/origen-bi/tareas').set('Authorization', auth()).send({ desde: 'mal', hasta: 'mal' }).expect(400);
    await request(a).post('/carga/notarios/origen-bi/tareas').set('Authorization', auth()).send({}).expect(400);
    await request(a).post('/carga/catastro/origen-bi/tareas').set('Authorization', auth()).send(periodo).expect(404);
  });
});
