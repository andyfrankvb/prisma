import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const permiso = vi.hoisted(() => ({ asignado: false, activo: true, cambiar: false }));
vi.mock('../../db', () => ({ db: (tabla: string) => {
  const consulta = {
    where: () => consulta, select: () => consulta, join: () => consulta, andWhere: () => consulta,
    first: async () => tabla === 'usuarios'
      ? { activo: permiso.activo, password_debe_cambiar: permiso.cambiar }
      : permiso.asignado ? { id: 1 } : undefined,
  };
  return consulta;
} }));

import { crearRouterReportes } from '../../modules/reportes-estadisticos/reportes.routes';
import { crearServicioReportes } from '../../modules/reportes-estadisticos/reportes.service';
import { fuenteReportesDummy } from '../../modules/reportes-estadisticos/reportes.dummy';
import { CATALOGO_REPORTES } from '../../modules/reportes-estadisticos/catalogo';
import { movimientosDummy, ultimaSemanaCompleta, validarPeriodo } from '../../modules/reportes-estadisticos/periodo';
import { AppError } from '../../utils/AppError';
import type { ServicioOrigenBi } from '../../modules/reportes-estadisticos/origen-bi';

const fechas = { desde: '2026-10-19', hasta: '2026-10-23' };
const query = 'desde=2026-10-19&hasta=2026-10-23';
const secret = 'prueba-local-reportes-sin-credenciales-reales';
function app(origen?: ServicioOrigenBi) {
  const a = express();
  a.use('/api/v1/reportes-estadisticos', crearRouterReportes(fuenteReportesDummy, () => '2026-12-13', origen));
  a.use((e: Error, _req: Request, res: Response, _next: NextFunction) => res.status(e instanceof AppError ? e.statusCode : 500).json({ message: e.message }));
  return a;
}
const token = (rol = 'SUPERADMIN') => 'Bearer ' + jwt.sign({ id: 1, rol }, secret);
beforeEach(() => { process.env.JWT_SECRET = secret; permiso.asignado = false; permiso.activo = true; permiso.cambiar = false; });

describe('Generador Reportes: API y contrato', () => {
  it('no expone una consulta técnica de BI desde el Generador', async () => {
    const origen = { consultar: vi.fn() } as unknown as ServicioOrigenBi;
    const a = app(origen), ruta = '/api/v1/reportes-estadisticos/reportes/ciudadano/origen-bi?' + query;
    await request(a).get(ruta).expect(401); permiso.asignado = true;
    await request(a).get(ruta).set('Authorization', token('DIRECTOR')).expect(404);
    expect(origen.consultar).not.toHaveBeenCalled();
  });
  it('oculta los errores técnicos al consultar un reporte', async () => {
    const a = express(); a.use('/r', crearRouterReportes({ generar: async () => { throw new AppError('Motor BI HTTP 500 servidor interno SQL de prueba', 502); } }));
    a.use((e: AppError, _req: Request, res: Response, _next: NextFunction) => res.status(e.statusCode).json({ message: e.message }));
    const r = await request(a).get('/r/reportes/ciudadano?' + query).set('Authorization', token()).expect(503);
    expect(r.body).toEqual({ message: 'Sin datos. Contacte al administrador.' });
  });
  it('requiere una sesión JWT vigente', async () => {
    await request(app()).get('/api/v1/reportes-estadisticos/catalogo').expect(401);
    await request(app()).get('/api/v1/reportes-estadisticos/catalogo').set('Authorization', 'Bearer invalido').expect(401);
  });
  it('respeta la asignación del módulo y los controles de la cuenta', async () => {
    await request(app()).get('/api/v1/reportes-estadisticos/catalogo').set('Authorization', token('DIRECTOR')).expect(403);
    permiso.asignado = true;
    await request(app()).get('/api/v1/reportes-estadisticos/catalogo').set('Authorization', token('DIRECTOR')).expect(200);
    permiso.activo = false;
    await request(app()).get('/api/v1/reportes-estadisticos/catalogo').set('Authorization', token()).expect(403);
    permiso.activo = true; permiso.cambiar = true;
    await request(app()).get('/api/v1/reportes-estadisticos/catalogo').set('Authorization', token()).expect(403);
  });
  it.each(CATALOGO_REPORTES.map(d => [d.id]))('genera la vista previa de %s en el backend', async id => {
    const r = await request(app()).get(`/api/v1/reportes-estadisticos/reportes/${id}?${query}`).set('Authorization', token()).expect(200);
    expect(r.body).toMatchObject({ id, periodo: fechas, fuente: 'dummy' });
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.body.huella).toMatch(/^[a-f0-9]{64}$/);
    expect(r.body.svg).toContain('DATOS SIMULADOS');
    expect(r.body.svg).toContain('Escudo de Quintana Roo, Gobierno del Estado y RPPC');
    expect(r.body.svg).toContain('<title>PRISMA</title>');
    expect(r.body.svg).not.toContain('href="/PRISMA1.png"');
    expect(r.body).not.toHaveProperty('datos');
  });
  it('valida identificador, fechas imposibles, futuro y query repetida', async () => {
    await request(app()).get(`/api/v1/reportes-estadisticos/reportes/no-existe?${query}`).set('Authorization', token()).expect(404);
    for (const q of ['desde=2026-02-30&hasta=2026-03-01','desde=2026-10-24&hasta=2026-10-23','desde=2026-12-13&hasta=2026-12-14','desde=2026-10-19&desde=2026-10-20&hasta=2026-10-23','desde[x]=2026-10-19&hasta=2026-10-23']) {
      await request(app()).get(`/api/v1/reportes-estadisticos/reportes/ciudadano?${q}`).set('Authorization', token()).expect(400);
    }
  });
  it('exige la vista previa para exportar y rechaza una huella distinta', async () => {
    await request(app()).get(`/api/v1/reportes-estadisticos/reportes/ciudadano/pdf?${query}`).set('Authorization', token()).expect(400);
    await request(app()).get(`/api/v1/reportes-estadisticos/reportes/ciudadano/pdf?${query}&huella=${'0'.repeat(64)}`).set('Authorization', token()).expect(409);
  });
  it('exporta PDF binario con la misma fuente y período de la vista previa', async () => {
    const a = app();
    const v = await request(a).get(`/api/v1/reportes-estadisticos/reportes/ciudadano?${query}`).set('Authorization', token());
    const p = await request(a).get(`/api/v1/reportes-estadisticos/reportes/ciudadano/pdf?${query}&huella=${v.body.huella}`).set('Authorization', token()).expect(200);
    expect(p.headers['content-type']).toContain('application/pdf');
    expect(p.headers['content-disposition']).toContain('ciudadano_2026-10-19_2026-10-23.pdf');
    expect(Buffer.from(p.body).subarray(0, 8).toString()).toBe('%PDF-1.4');
    await request(a).get(`/api/v1/reportes-estadisticos/reportes/ciudadano/pdf?${query}&huella=${v.body.huella}`).set('Authorization', token('DIRECTOR')).expect(403);
  });
  it('permite sustituir el proveedor y bloquea cambios posteriores a la vista previa', async () => {
    let cambio = false;
    const servicio = crearServicioReportes({ generar: async (id, periodo, signal) => {
      const r = await fuenteReportesDummy.generar(id, periodo, signal);
      return cambio && r.id === 'ciudadano' ? { ...r, datos: { ...r.datos, usuarios: r.datos.usuarios + 1 } } : r;
    } }, () => '2026-12-13');
    const vista = await servicio.vista('ciudadano', fechas);
    cambio = true;
    await expect(servicio.pdf('ciudadano', fechas, vista.huella)).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('Períodos y cifras simuladas preservados', () => {
  it.each([
    ['2026-10-23','2026-10-12','2026-10-16'], ['2026-10-24','2026-10-19','2026-10-23'],
    ['2026-12-13','2026-12-07','2026-12-11'], ['2027-01-01','2026-12-21','2026-12-25'],
  ])('calcula la semana completa para %s', (hoy, desde, hasta) => expect(ultimaSemanaCompleta(hoy)).toEqual({ desde, hasta }));
  it('suma rangos contiguos y conserva fines de semana sin movimientos', () => {
    const total = movimientosDummy({ desde: '2026-10-19', hasta: '2026-10-30' }, 13, 1);
    expect(total).toBe(movimientosDummy(fechas,13,1)+movimientosDummy({desde:'2026-10-24',hasta:'2026-10-30'},13,1));
    expect(movimientosDummy({desde:'2026-10-24',hasta:'2026-10-25'},13,1)).toBe(0);
    expect(validarPeriodo({desde:'1999-12-31',hasta:'2026-10-23'},'2026-12-13')).toBeTruthy();
  });
  it('conserva los totales de vivienda, capacidad de CEAR y presupuestos', async () => {
    const v = await fuenteReportesDummy.generar('vivienda',fechas); if(v.id==='vivienda') expect(v.datos.total).toBe(v.datos.delegaciones.reduce((n,d)=>n+d.cantidad,0));
    const c = await fuenteReportesDummy.generar('cear',fechas); if(c.id==='cear') { expect(c.datos.disponible).toBe(c.datos.capacidad-c.datos.resguardados); expect(c.datos.disponibleProyectado).toBe(c.datos.capacidad-c.datos.proyectados); }
    const p = await fuenteReportesDummy.generar('pemr',fechas); if(p.id==='pemr') expect(p.datos.presupuesto).toBe(p.datos.federal+p.datos.estatal);
  });
});
