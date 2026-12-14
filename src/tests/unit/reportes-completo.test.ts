import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const estado = vi.hoisted(() => ({ permiso: false }));
vi.mock('../../db', () => ({ db: (tabla: string) => {
  const q = { where: () => q, select: () => q, join: () => q, andWhere: () => q,
    first: async () => tabla === 'usuarios' ? { activo: true, password_debe_cambiar: false } : estado.permiso ? { id: 1 } : undefined }; return q;
} }));
import { crearServicioReportes, ORDEN_PDF_REPORTES } from '../../modules/reportes-estadisticos/reportes.service';
import { crearRouterReportes } from '../../modules/reportes-estadisticos/reportes.routes';
import { fuenteReportesDummy } from '../../modules/reportes-estadisticos/reportes.dummy';
import type { FuenteReportes, ReporteGenerado } from '../../modules/reportes-estadisticos/types';
import { AppError } from '../../utils/AppError';
const periodo = { desde: '2026-12-07', hasta: '2026-12-11' }, hoy = () => '2026-12-13';
const key = 'prueba-pdf-completo-sin-credenciales';
const fuente: FuenteReportes = { generar: async (id, p, signal) => ({ ...await fuenteReportesDummy.generar(id, p, signal), fuente: 'manual' }) as ReporteGenerado };
function app(f = fuente) {
  const a = express(); a.use('/r', crearRouterReportes(f, hoy));
  a.use((e: Error, _req: Request, res: Response, _next: NextFunction) => res.status(e instanceof AppError ? e.statusCode : 500).json({ message: e.message })); return a;
}
const token = (rol = 'SUPERADMIN') => 'Bearer ' + jwt.sign({ id: 1, rol, nombre: 'Prueba' }, key);
const query = new URLSearchParams(periodo).toString();
beforeEach(() => { process.env.JWT_SECRET = key; estado.permiso = false; });
describe('PDF completo de 13 reportes', () => {
  it('prepara las 13 vistas sin procedencia ni versión en el contenido', async () => {
    const v = await crearServicioReportes(fuente, hoy).vistaTodos(periodo);
    expect(v.reportes).toHaveLength(13); expect(v.reportes.map(r => r.id)).toEqual(ORDEN_PDF_REPORTES.map(r => r.id));
    for (const r of v.reportes) { expect(r.periodo).toEqual(periodo); expect(r.svg).not.toMatch(/CAPTURA MANUAL|VERSIÓN/); }
    expect(v.huella).toMatch(/^[a-f0-9]{64}$/);
  });
  it('genera exactamente 13 páginas y conserva la orientación individual', async () => {
    const servicio = crearServicioReportes(fuente, hoy), v = await servicio.vistaTodos(periodo);
    const pdf = await PDFDocument.load(await servicio.pdfTodos(periodo, v.huella));
    expect(pdf.getPageCount()).toBe(13);
    pdf.getPages().forEach((p, i) => expect(p.getWidth() > p.getHeight()).toBe(ORDEN_PDF_REPORTES[i].id !== 'costos'));
  });
  it('informa sin datos sin instrucciones de carga y no exporta un PDF parcial', async () => {
    const incompleta: FuenteReportes = { generar: async (id, p) => {
      if (id === 'ciudadano' || id === 'alertas') throw new AppError('Sin datos', 409); return fuente.generar(id, p);
    } };
    const servicio = crearServicioReportes(incompleta, hoy);
    await expect(servicio.vistaTodos(periodo)).rejects.toMatchObject({ statusCode: 409, message: 'Sin datos. Contacte al administrador.' });
    await expect(servicio.pdfTodos(periodo, '0'.repeat(64))).rejects.toMatchObject({ statusCode: 409 });
  });
  it('invalida el conjunto cuando cambia cualquiera de sus fuentes', async () => {
    let version = 1;
    const variable: FuenteReportes = { generar: async (id, p) => ({ ...await fuente.generar(id, p), versionCaptura: version }) as ReporteGenerado };
    const servicio = crearServicioReportes(variable, hoy), v = await servicio.vistaTodos(periodo); version++;
    await expect(servicio.pdfTodos(periodo, v.huella)).rejects.toMatchObject({ statusCode: 409 });
  });
  it('exige sesión, permiso, período válido y vista previa para el PDF', async () => {
    const a = app();
    await request(a).get('/r/todos?' + query).expect(401);
    await request(a).get('/r/todos?' + query).set('Authorization', token('DIRECTOR')).expect(403);
    await request(a).get('/r/todos?desde=2026-02-30&hasta=2026-03-01').set('Authorization', token()).expect(400);
    await request(a).get('/r/todos/pdf?' + query).set('Authorization', token()).expect(400);
    await request(a).get('/r/todos/pdf?' + query + '&huella=' + '0'.repeat(64)).set('Authorization', token()).expect(409);
  });
  it('entrega el PDF completo por el API autenticado y sin cache', async () => {
    const a = app(), v = await request(a).get('/r/todos?' + query).set('Authorization', token()).expect(200);
    const p = await request(a).get('/r/todos/pdf?' + query + '&huella=' + v.body.huella).set('Authorization', token()).expect(200);
    expect(p.headers['content-type']).toContain('application/pdf'); expect(p.headers['cache-control']).toBe('no-store');
    expect(p.headers['content-disposition']).toContain('PRISMA_13_reportes_'); expect((await PDFDocument.load(p.body)).getPageCount()).toBe(13);
  });
  it('cancela antes de consultar la fuente cuando se aborta la preparación', async () => {
    const c = new AbortController(); c.abort();
    await expect(crearServicioReportes(fuente, hoy).vistaTodos(periodo, c.signal)).rejects.toBeDefined();
  });
});
