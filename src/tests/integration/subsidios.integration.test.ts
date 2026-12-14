import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import ExcelJS from 'exceljs';
import express from 'express';
import supertest from 'supertest';
import jwt from 'jsonwebtoken';
import { PDFDocument } from 'pdf-lib';
import { db } from '../../db';
import router from '../../modules/subsidios/subsidios.routes';
import { ENCABEZADOS, ENCABEZADOS_CANCELACIONES, expandirCancelaciones } from '../../modules/subsidios/subsidios.excel';
import { confirmarCarga, detalleReporte, filasExportacion, previsualizarCarga, resumenReporte, validarFiltros, validarMetadata } from '../../modules/subsidios/subsidios.service';

const enabled = process.env.SUBSIDIOS_TEST_DB === '1';
const admin = { id: 1, rol: 'SUPERADMIN' };
async function archivo(rows?: any[][]) {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Constancias'); ws.addRow([...ENCABEZADOS]);
  for (const r of rows || [[1, 27, 'Othón P Blanco', '00001234567890123456', null, 'Constancia de Propiedad', '2026-12-10 23:59:59.999', null, null, '00123456789012345', null]]) ws.addRow(r);
  return { originalname: 'prueba.xlsx', buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
}
const app = express(); app.use(express.json()); app.use('/api/v1/subsidios', router);
app.use((err: any, _req: any, res: any, _next: any) => res.status(err.statusCode || 500).json({ message: err.message }));
const token = (id: number, rol: string) => jwt.sign({ id, rol }, process.env.JWT_SECRET!);
describe.skipIf(!enabled)('Subsidios con PostgreSQL: carga, permisos y reportes', () => {
  beforeAll(async () => {
    // El runner crea una base aislada. Nunca admite DATABASE_URL de la aplicación del usuario.
    if (!process.env.DATABASE_URL?.endsWith('/subsidios_prueba')) throw new Error('Se requiere base de pruebas aislada.');
    await db.raw(`CREATE TABLE IF NOT EXISTS usuarios(id integer PRIMARY KEY, nombre text, activo boolean DEFAULT true,
      password_debe_cambiar boolean DEFAULT false, password_cambiada_en timestamp);
      CREATE TABLE IF NOT EXISTS modulos(id serial PRIMARY KEY, clave text UNIQUE, nombre_display text, descripcion text, activo boolean, orden integer);
      CREATE TABLE IF NOT EXISTS usuario_modulos(usuario_id integer, modulo_id integer);
      INSERT INTO usuarios(id,nombre) VALUES (1,'Admin'),(2,'Carga'),(3,'Consulta') ON CONFLICT DO NOTHING;`);
    const migration = readFileSync('infra/postgres/migrations/2026-12-11_subsidios_constancias.sql', 'utf8');
    await db.raw(migration); await db.raw(migration);
    const cancelaciones = readFileSync('infra/postgres/migrations/2026-12-14_subsidios_cancelaciones.sql', 'utf8');
    await db.raw(cancelaciones); await db.raw(cancelaciones);
    await db('usuario_modulos').del();
    const mods = await db('modulos');
    await db('usuario_modulos').insert([{ usuario_id: 2, modulo_id: mods.find(m => m.clave === 'carga_datos_subsidios').id },
      { usuario_id: 3, modulo_id: mods.find(m => m.clave === 'reportes_subsidios').id }]);
  });
  beforeEach(async () => {
    await db.raw('TRUNCATE subsidios_procedencia,subsidios_solicitudes,subsidios_cargas RESTART IDENTITY');
    await db('subsidios_estado').update({ revision: 0 });
  });
  afterAll(async () => { await db.destroy(); });
  it('separa permisos de carga y consulta en el servidor', async () => {
    expect((await supertest(app).get('/api/v1/subsidios/reportes/resumen')).status).toBe(401);
    expect((await supertest(app).get('/api/v1/subsidios/reportes/resumen').auth(token(2, 'OPERATIVO'), { type: 'bearer' })).status).toBe(403);
    expect((await supertest(app).get('/api/v1/subsidios/cargas').auth(token(3, 'OPERATIVO'), { type: 'bearer' })).status).toBe(403);
    expect((await supertest(app).get('/api/v1/subsidios/reportes/resumen').auth(token(3, 'OPERATIVO'), { type: 'bearer' })).status).toBe(200);
  });
  it('previsualiza sin incorporar, confirma una vez y conserva el original', async () => {
    const file = await archivo(); const p: any = await previsualizarCarga(file, 1, validarMetadata({}));
    expect(p.nuevas).toBe(1); expect((await resumenReporte({})).total).toBe(0);
    await confirmarCarga(p.id, admin); const repeat = await confirmarCarga(p.id, admin);
    expect(repeat.ya_confirmada).toBe(true); expect((await resumenReporte({})).total).toBe(1);
    const original = await db('subsidios_cargas').where({ id: p.id }).first();
    expect(original.archivo_original.equals(file.buffer)).toBe(true); expect(original.solicitudes).toBeNull();
    expect(Number((await db('subsidios_procedencia').count('* as n').first()).n)).toBe(1);
  });
  it('recargar el mismo Excel no aumenta el total; el día final incluye su última hora', async () => {
    const file = await archivo(); let p: any = await previsualizarCarga(file, 1, validarMetadata({})); await confirmarCarga(p.id, admin);
    p = await previsualizarCarga(file, 1, validarMetadata({})); expect(p.sin_cambio).toBe(1); expect(p.nuevas).toBe(0);
    await confirmarCarga(p.id, admin);
    expect((await resumenReporte({ desde: '2026-12-10', hasta: '2026-12-10' })).total).toBe(1);
    expect((await resumenReporte({ hasta: '2026-12-09' })).total).toBe(0);
  });
  it('mantiene referencias anteriores cuando llega una nueva y no borra registros ausentes', async () => {
    const f = await archivo(); let p: any = await previsualizarCarga(f, 1, validarMetadata({})); await confirmarCarga(p.id, admin);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(f.buffer as any); wb.worksheets[0].getCell('J2').value = '00123456789012346';
    p = await previsualizarCarga({ originalname: 'otro.xlsx', buffer: Buffer.from(await wb.xlsx.writeBuffer()) }, 1, validarMetadata({}));
    expect(p.actualizadas).toBe(1); await confirmarCarga(p.id, admin);
    const d = await detalleReporte({}, 1, 25); expect(d.total).toBe(1); expect(d.data[0].referencias).toHaveLength(2);
  });
  it('impide confirmar una vista previa ajena, caducada o anterior a otra carga', async () => {
    const file = await archivo(); const p: any = await previsualizarCarga(file, 2, validarMetadata({}));
    await expect(confirmarCarga(p.id, { id: 3, rol: 'OPERATIVO' })).rejects.toMatchObject({ statusCode: 404 });
    const p2: any = await previsualizarCarga(file, 1, validarMetadata({})); await confirmarCarga(p2.id, admin);
    await expect(confirmarCarga(p.id, { id: 2, rol: 'OPERATIVO' })).rejects.toMatchObject({ statusCode: 409 });
    const p3: any = await previsualizarCarga(file, 1, validarMetadata({}));
    await db('subsidios_cargas').where({ id: p3.id }).update({ caduca_en: '2020-01-01' });
    await expect(confirmarCarga(p3.id, admin)).rejects.toMatchObject({ statusCode: 409 });
  });
  it('revierte toda la carga si falla una inserción', async () => {
    const p: any = await previsualizarCarga(await archivo(), 1, validarMetadata({}));
    await db.raw('ALTER TABLE subsidios_solicitudes ADD CONSTRAINT prueba_fallo CHECK (llsolicitud <> 1)');
    try {
      await expect(confirmarCarga(p.id, admin)).rejects.toThrow();
      expect((await resumenReporte({})).total).toBe(0);
      expect((await db('subsidios_cargas').where({ id: p.id }).first()).estado).toBe('previsualizada');
    } finally { await db.raw('ALTER TABLE subsidios_solicitudes DROP CONSTRAINT prueba_fallo'); }
  });
  it('ofrece vista previa, confirmación y exportación mediante los endpoints', async () => {
    const f = await archivo(); const auth = token(1, 'SUPERADMIN');
    const p = await supertest(app).post('/api/v1/subsidios/cargas/previsualizar').auth(auth, { type: 'bearer' })
      .attach('archivo', f.buffer, f.originalname);
    expect(p.status, JSON.stringify(p.body)).toBe(200); expect(p.body.data.valido).toBe(true);
    const c = await supertest(app).post(`/api/v1/subsidios/cargas/${p.body.data.id}/confirmar`).auth(auth, { type: 'bearer' });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    const ex = await supertest(app).get('/api/v1/subsidios/reportes/exportar').auth(token(3, 'OPERATIVO'), { type: 'bearer' })
      .buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', c => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(ex.status).toBe(200); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(ex.body);
    expect(wb.worksheets[0].getCell('C2').value).toBe('00001234567890123456');
    expect(wb.worksheets[0].rowCount).toBe(2);
    const bad = await supertest(app).get('/api/v1/subsidios/reportes/detalle?page=-1').auth(auth, { type: 'bearer' }); expect(bad.status).toBe(400);
  });
  it('filtra años no consecutivos y conserva el último día de febrero bisiesto', async () => {
    const fechas = ['2024-02-29 23:59:59.999', '2025-02-15 09:00:00', '2026-02-01 00:00:00',
      '2026-03-01 00:00:00', '2024-01-31 23:59:59.999', '2026-02-28 23:59:59.999', '2024-03-01 00:00:00'];
    const rows = fechas.map((f, i) => [i + 1, 27, 'Othón P Blanco', String(i + 1).padStart(20, '0'), null,
      'Constancia de Propiedad', f, null, null, '99999999999999999', null]);
    const p: any = await previsualizarCarga(await archivo(rows), 1, validarMetadata({})); await confirmarCarga(p.id, admin);
    const filtros = validarFiltros({ mes: '02', anios: '2024,2026' });
    const resumen = await resumenReporte(filtros); expect(resumen.total).toBe(3);
    expect(resumen.meses.map(m => [m.mes, m.total])).toEqual([['2024-02', 1], ['2026-02', 2]]);
    const detalle = await detalleReporte(filtros, 1, 25); expect(detalle.total).toBe(3);
    expect(detalle.data.map(r => r.llsolicitud).sort()).toEqual([1, 3, 6]);
    expect(await filasExportacion(filtros)).toHaveLength(3);
    expect((await resumenReporte(validarFiltros({ mes: '02', anios: '2025' }))).total).toBe(1);
  });
  it('busca por solicitud o NCI conservando los filtros del periodo y la delegación', async () => {
    const p: any = await previsualizarCarga(await archivo(), 1, validarMetadata({})); await confirmarCarga(p.id, admin);
    expect((await detalleReporte({ buscar: '00001234567890123456' }, 1, 25)).total).toBe(1);
    expect((await detalleReporte({ buscar: '1', delegacion: 'cancun' }, 1, 25)).total).toBe(0);
    expect((await detalleReporte({ buscar: '00001234567890123456', hasta: '2026-12-09' }, 1, 25)).total).toBe(0);
    expect((await resumenReporte({})).total).toBe(1);
  });
  it('exporta un PDF horizontal propio por apartado y protege la descarga', async () => {
    const p: any = await previsualizarCarga(await archivo(), 1, validarMetadata({})); await confirmarCarga(p.id, admin);
    expect((await supertest(app).get('/api/v1/subsidios/reportes/pdf?vista=resumen').auth(token(2, 'OPERATIVO'), { type: 'bearer' })).status).toBe(403);
    for (const vista of ['resumen', 'delegaciones', 'detalle']) {
      const result = await supertest(app).get(`/api/v1/subsidios/reportes/pdf?vista=${vista}`).auth(token(3, 'OPERATIVO'), { type: 'bearer' })
        .buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', c => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
      expect(result.status, result.body.toString().slice(0, 150)).toBe(200);
      expect(result.headers['content-type']).toContain('application/pdf');
      const pdf = await PDFDocument.load(result.body); expect(pdf.getPageCount()).toBe(1);
      expect(pdf.getPage(0).getSize()).toEqual({ width: 792, height: 612 });
    }
    const bad = await supertest(app).get('/api/v1/subsidios/reportes/pdf?vista=otra').auth(token(3, 'OPERATIVO'), { type: 'bearer' });
    expect(bad.status).toBe(400);
  });
  it.skipIf(!process.env.SUBSIDIOS_XLSX)('reconcilia el Excel real: 15,473 filas, 5,696 solicitudes y cuatro delegaciones', async () => {
    const p: any = await previsualizarCarga({ originalname: 'resultado_conceptos(1).xlsx', buffer: readFileSync(process.env.SUBSIDIOS_XLSX!) }, 1, validarMetadata({}));
    expect(p.valido, JSON.stringify(p.errores)).toBe(true); expect(p.filas).toBe(15473); expect(p.solicitudes).toBe(5696);
    expect(p.duplicadas).toBe(9636); expect(p.variantes).toBe(141); expect(p.observaciones.sin_concepto).toBe(439); expect(p.observaciones.resolucion_anterior).toBe(20);
    await confirmarCarga(p.id, admin);
    const r = await resumenReporte({}); expect(r.total).toBe(5696); expect(r.delegaciones.map(d => d.total)).toEqual([1436, 1766, 2025, 469]);
    expect(r.meses.map(m => m.total)).toEqual([299, 2065, 441, 207, 125, 107, 270, 261, 100, 458, 890, 473]);
    expect(r.por_confirmar).toBe(0); expect((await resumenReporte({ alcance: 'confirmado' })).total).toBe(5696);
    const repeat: any = await previsualizarCarga({ originalname: 'repetido.xlsx', buffer: readFileSync(process.env.SUBSIDIOS_XLSX!) }, 1, validarMetadata({}));
    expect(repeat.sin_cambio).toBe(5696); expect(repeat.actualizadas).toBe(0); await confirmarCarga(repeat.id, admin);
    expect((await resumenReporte({})).total).toBe(5696);
  }, 60000);
  it('separa tipos en carga, historial, reportes y contrato; completa folio y no duplica al recargar', async () => {
    const auth = token(1, 'SUPERADMIN');
    const cf = await archivo(); const cp: any = await previsualizarCarga(cf, 1, validarMetadata({})); await confirmarCarga(cp.id, admin);
    async function cancelar(folio: string | null, ref = '00123456789012345') {
      const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Cancelaciones'); ws.addRow([...ENCABEZADOS_CANCELACIONES]);
      ws.addRow(['Benito Juárez', '00001234567890123456', folio, 'BI38', 'Cancelación de gravamen', '2026-12-10 09:00:00', null, null, ref, '19.8 Subsidio']);
      return { originalname: 'cancelaciones.xlsx', buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
    }
    const meta = validarMetadata({ tipo: 'cancelaciones' });
    let p: any = await previsualizarCarga(await cancelar(null), 1, meta); await confirmarCarga(p.id, admin);
    p = await previsualizarCarga(await cancelar('00000000000000001001'), 1, meta);
    expect(p.nuevas).toBe(0); expect(p.actualizadas).toBe(1); await confirmarCarga(p.id, admin);
    p = await previsualizarCarga(await cancelar('00000000000000001001'), 1, meta);
    expect(p.sin_cambio).toBe(1); await confirmarCarga(p.id, admin);
    p = await previsualizarCarga(await cancelar('00000000000000001001', '00123456789012346'), 1, meta); await confirmarCarga(p.id, admin);
    const d = await detalleReporte({ tipo: 'cancelaciones' }, 1, 25);
    expect(d.total).toBe(1); expect(d.data[0].referencias).toHaveLength(2); expect(d.data[0].alertas).toContain('varias_referencias');
    expect(expandirCancelaciones(d.data)).toHaveLength(2);
    expect((await resumenReporte({})).total).toBe(1); expect((await resumenReporte({ tipo: 'cancelaciones' })).total).toBe(1);
    const contract = await supertest(app).get('/api/v1/subsidios/cargas/contrato?tipo=cancelaciones').auth(auth, { type: 'bearer' });
    expect(contract.body.encabezados).toHaveLength(10);
    const hist = await supertest(app).get('/api/v1/subsidios/cargas?tipo=cancelaciones').auth(auth, { type: 'bearer' });
    expect(hist.body.data).toHaveLength(4); expect(hist.body.data.every((r: any) => r.metadata.tipo === 'cancelaciones')).toBe(true);
    expect((await supertest(app).get('/api/v1/subsidios/reportes/resumen?tipo=otro').auth(auth, { type: 'bearer' })).status).toBe(400);
    const wrong = await supertest(app).post('/api/v1/subsidios/cargas/previsualizar').auth(auth, { type: 'bearer' })
      .field('tipo', 'cancelaciones').attach('archivo', cf.buffer, 'constancias.xlsx');
    expect(wrong.body.data.valido).toBe(false);
    const ex = await supertest(app).get('/api/v1/subsidios/reportes/exportar?tipo=cancelaciones').auth(auth, { type: 'bearer' })
      .buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', c => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(ex.status).toBe(200); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(ex.body);
    expect(wb.worksheets[0].rowCount).toBe(3); expect(wb.worksheets[0].getCell('B2').value).toBe('00001234567890123456');
    for (const vista of ['resumen', 'delegaciones', 'detalle']) {
      const pdf = await supertest(app).get(`/api/v1/subsidios/reportes/pdf?tipo=cancelaciones&vista=${vista}`).auth(auth, { type: 'bearer' })
        .buffer(true).parse((res, cb) => { const chunks: Buffer[] = []; res.on('data', c => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks))); });
      expect(pdf.status, pdf.body.toString().slice(0, 100)).toBe(200);
      expect((await PDFDocument.load(pdf.body)).getPage(0).getSize()).toEqual({ width: 792, height: 612 });
    }
  });
  it.skipIf(!process.env.SUBSIDIOS_CANCELACIONES_XLSX || !process.env.SUBSIDIOS_XLSX)('reconcilia ambos Excel reales y una recarga: 14,472 cancelaciones, 23 duplicados absorbidos, 17 advertencias', async () => {
    const constancias: any = await previsualizarCarga({ originalname: 'constancias.xlsx', buffer: readFileSync(process.env.SUBSIDIOS_XLSX!) }, 1, validarMetadata({}));
    await confirmarCarga(constancias.id, admin);
    const file = { originalname: 'cancelaciones.xlsx', buffer: readFileSync(process.env.SUBSIDIOS_CANCELACIONES_XLSX!) };
    const meta = validarMetadata({ tipo: 'cancelaciones' });
    let p: any = await previsualizarCarga(file, 1, meta);
    expect(p.valido, JSON.stringify(p.errores)).toBe(true); expect(p.filas).toBe(14512); expect(p.solicitudes).toBe(14472);
    expect(p.duplicadas).toBe(23); expect(p.variantes).toBe(17);
    expect(p.observaciones.varias_referencias).toBe(17); expect(p.observaciones.duplicado_sin_folio).toBe(23);
    await confirmarCarga(p.id, admin);
    expect((await resumenReporte({})).total).toBe(5696);
    const resumen = await resumenReporte({ tipo: 'cancelaciones' }); expect(resumen.total).toBe(14472);
    expect(resumen.delegaciones.map(d => d.total)).toEqual([1343, 10059, 2842, 228]);
    expect(resumen.meses.map(m => m.total)).toEqual([2901, 595, 1404, 987, 1509, 1373, 1321, 809, 1073, 1385, 880, 235]);
    expect(resumen.varias_referencias).toBe(17); expect(resumen.duplicado_sin_folio).toBe(23);
    const detalle = await filasExportacion({ tipo: 'cancelaciones' }); expect(expandirCancelaciones(detalle)).toHaveLength(14489);
    p = await previsualizarCarga(file, 1, meta); expect(p.nuevas).toBe(0); expect(p.actualizadas).toBe(0); expect(p.sin_cambio).toBe(14472);
    await confirmarCarga(p.id, admin); expect((await resumenReporte({ tipo: 'cancelaciones' })).total).toBe(14472);
  }, 120000);

});
