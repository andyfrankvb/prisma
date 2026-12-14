import express, { Request, Response, NextFunction } from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { beforeEach, describe, expect, it, vi } from 'vitest';
const acceso = vi.hoisted(() => ({ permiso: false }));
vi.mock('../../db', () => ({ db: (tabla: string) => {
  const q = { where: () => q, select: () => q, join: () => q, andWhere: () => q,
    first: async () => tabla === 'usuarios' ? { activo: true, password_debe_cambiar: false } : acceso.permiso ? { id: 1 } : undefined }; return q;
} }));
import { TRAMITES_REPORTES } from '../../modules/carga-reportes/tramites.catalogo';
import { FORMULARIOS_CAPTURA } from '../../modules/carga-reportes/formularios';
import { validarCaptura } from '../../modules/carga-reportes/validacion';
import { crearRouterCargaReportes } from '../../modules/carga-reportes/carga.routes';
import { crearFuenteReportesIntegrada } from '../../modules/reportes-estadisticos/reportes.integrada';
import { crearServicioReportes } from '../../modules/reportes-estadisticos/reportes.service';
import { fuenteReportesDummy } from '../../modules/reportes-estadisticos/reportes.dummy';
import type { GuardarCaptura, ReporteManualId, RepositorioCapturas, CapturaReporte, FilaCaptura } from '../../modules/carga-reportes/types';
import { AppError } from '../../utils/AppError';
import type { ServicioOrigenBi } from '../../modules/reportes-estadisticos/origen-bi';
const periodo = { desde: '2026-12-07', hasta: '2026-12-11' }, hoy = () => '2026-12-13';
const secret = 'prueba-captura-reportes-sin-credenciales';
async function ejemplo(id: ReporteManualId): Promise<GuardarCaptura> {
  const valores = (await fuenteReportesDummy.generar(id, periodo)).datos as object as Record<string, string | number | string[] | Record<string, string | number>[]>;
  const captura: CapturaReporte = {};
  for (const c of FORMULARIOS_CAPTURA.find(f => f.id === id)!.campos) {
    const v = valores[c.clave]; captura[c.clave] = c.tipo === 'tabla' ? (v as Record<string, string | number>[]).map(f => Object.fromEntries(c.columnas.map(col => [col.clave, String(f[col.clave])])) as FilaCaptura)
      : c.tipo === 'lista' ? (v as string[]).join('\n') : String(v);
  }
  return { periodo, fuente: 'Dato de prueba proporcionado por el área', observaciones: '', baseVersion: 0, captura };
}
function repositorio(): RepositorioCapturas { return { historial: vi.fn(async () => ({ versiones: [], ultimaVersion: 0 })), guardar: vi.fn(), vigente: vi.fn() }; }
function app(repo: RepositorioCapturas, origen?: ServicioOrigenBi) {
  const a = express(); a.use(express.json()); a.use('/carga', crearRouterCargaReportes(repo, hoy, origen));
  a.use((e: Error, _req: Request, res: Response, _next: NextFunction) => res.status(e instanceof AppError ? e.statusCode : 500).json({ message: e.message })); return a;
}
const auth = (rol = 'SUPERADMIN') => 'Bearer ' + jwt.sign({ id: 7, rol, nombre: 'Responsable local' }, secret);
beforeEach(() => { process.env.JWT_SECRET = secret; acceso.permiso = false; });
describe('Captura de reportes por período', () => {
  const servicioUsuarios = (cantidad = 5): ServicioOrigenBi => ({ consultar: vi.fn(async (_id, p) => ({
    reporte: 'ciudadano' as const, periodo: { ...p }, datasetId: 34, consultadoEn: '2026-12-13T00:00:00Z', filasLeidas: cantidad, paginas: 1, huella: 'h',
    metricas: [{ clave: 'usuariosAlCorte', etiqueta: 'Usuarios al corte', valor: cantidad, criterio: 'Un perfil por fila' }], pendientes: [], advertencias: [],
    ventanaDatos: { tipo: 'acumulado' as const, desde: '2025-03-14', hasta: p.hasta },
  })) });
  it.each([false, true])('conserva 19612 al validar, guardar y generar sin consultar API; marca anterior %s', async marca => {
    const repo = repositorio(), origen = servicioUsuarios(19555), a = app(repo, origen), entrada = await ejemplo('ciudadano');
    entrada.captura.usuarios = '19612'; if (marca) entrada.captura.usuariosRevisados = 'si';
    const previa = await request(a).post('/carga/ciudadano/vista-previa').set('Authorization', auth()).send(entrada).expect(200);
    expect(previa.body.captura.usuarios).toBe('19612'); expect(previa.body.captura.usuariosRevisados).toBeUndefined(); expect(previa.body.svg).toContain('19,612');
    await request(a).post('/carga/ciudadano/versiones').set('Authorization', auth()).send(entrada).expect(201);
    expect(repo.guardar).toHaveBeenCalledWith(expect.objectContaining({ fuente: 'Responsable local', captura: expect.objectContaining({ usuarios: '19612' }), datos: expect.objectContaining({ usuarios: 19612 }) }), 7, 'Responsable local');
    vi.mocked(repo.vigente).mockResolvedValue({ ...validarCaptura('ciudadano', entrada, hoy()), version: 1 });
    const servicio = crearServicioReportes(crearFuenteReportesIntegrada(repo, origen), hoy), vista = await servicio.vista('ciudadano', periodo);
    expect(vista.svg).toContain('19,612'); expect(Buffer.from(await servicio.pdf('ciudadano', periodo, vista.huella)).subarray(0, 8).toString()).toBe('%PDF-1.4');
    expect(origen.consultar).not.toHaveBeenCalled();
  });
  it.each(['', '-1', '19,612'])('no sustituye un total inválido por una consulta: %s', async valor => {
    const repo = repositorio(), origen = servicioUsuarios(19555), entrada = await ejemplo('ciudadano'); entrada.captura.usuarios = valor;
    await request(app(repo, origen)).post('/carga/ciudadano/versiones').set('Authorization', auth()).send(entrada).expect(400);
    expect(repo.guardar).not.toHaveBeenCalled(); expect(origen.consultar).not.toHaveBeenCalled();
  });
  it('obtiene el nombre de la sesión y descarta la atribución enviada por el cliente', async () => {
    const repo = repositorio(), a = app(repo), entrada = await ejemplo('ciudadano'); entrada.fuente = 'Otra persona';
    const r = await request(a).get('/carga/responsable').set('Authorization', auth()).expect(200);
    expect(r.body).toEqual({ id: 7, nombre: 'Responsable local' }); expect(r.headers['cache-control']).toBe('no-store');
    await request(a).get('/carga/responsable').expect(401);
    await request(a).get('/carga/responsable').set('Authorization', auth('DIRECTOR')).expect(403);
    await request(a).post('/carga/ciudadano/versiones').set('Authorization', auth()).send(entrada).expect(201);
    expect(repo.guardar).toHaveBeenCalledWith(expect.objectContaining({ fuente: 'Responsable local' }), 7, 'Responsable local');
    await request(a).post('/carga/ciudadano/versiones').set('Authorization', auth()).send({ ...entrada, usuarioId: 99 }).expect(400);
  });
  it('mantiene el PDF aunque cambie o falle la API después de la vista previa', async () => {
    const repo = repositorio(), entrada = await ejemplo('ciudadano'); entrada.captura.usuarios = '19612';
    vi.mocked(repo.vigente).mockResolvedValue({ ...validarCaptura('ciudadano', entrada, hoy()), version: 1 });
    const origen = servicioUsuarios(19555), servicio = crearServicioReportes(crearFuenteReportesIntegrada(repo, origen), hoy), v = await servicio.vista('ciudadano', periodo);
    vi.mocked(origen.consultar).mockRejectedValue(new AppError('Fuente no disponible', 502));
    expect(Buffer.from(await servicio.pdf('ciudadano', periodo, v.huella)).subarray(0, 8).toString()).toBe('%PDF-1.4'); expect(origen.consultar).not.toHaveBeenCalled();
    vi.mocked(repo.vigente).mockResolvedValue({ ...validarCaptura('ciudadano', entrada, hoy()), version: 2 });
    await expect(servicio.pdf('ciudadano', periodo, v.huella)).rejects.toMatchObject({ statusCode: 409 });
  });
  it('no utiliza datos de otro corte y respeta la cancelación', async () => {
    const repo = repositorio(), b = validarCaptura('ciudadano', await ejemplo('ciudadano'), hoy()), origen = servicioUsuarios();
    vi.mocked(repo.vigente).mockResolvedValue({ ...b, version: 1, periodo: { ...periodo, hasta: '2026-12-04' } });
    await expect(crearFuenteReportesIntegrada(repo, origen).generar('ciudadano', periodo)).rejects.toMatchObject({ statusCode: 409, message: 'Sin datos. Contacte al administrador.' });
    const c = new AbortController(); c.abort(); await expect(crearFuenteReportesIntegrada(repo, origen).generar('ciudadano', periodo, c.signal)).rejects.toBeDefined(); expect(origen.consultar).not.toHaveBeenCalled();
  });
  it('distribuye el catálogo sin códigos técnicos y permite otros nombres existentes', async () => {
    expect(TRAMITES_REPORTES).toHaveLength(73); expect(new Set(TRAMITES_REPORTES.map(n => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase())).size).toBe(73);
    expect(TRAMITES_REPORTES.every(n => !/^(?:BI|PM|T)\s*\d/i.test(n))).toBe(true);
    for (const nombre of TRAMITES_REPORTES) {
      const b = await ejemplo('ciudadano'); b.captura.tramites = [{ nombre, cantidad: '1' }]; expect(() => validarCaptura('ciudadano', b, hoy())).not.toThrow();
    }
    const campo = FORMULARIOS_CAPTURA.find(f => f.id === 'ciudadano')!.campos.find(c => c.clave === 'tramites')!;
    expect(campo.tipo === 'tabla' && campo.columnas[0].sugerencias).toEqual(TRAMITES_REPORTES);
  });
  it('protege la consulta BI con sesión y permiso de Carga de Datos y no guarda resultados', async () => {
    const repo = repositorio(), origen = { consultar: vi.fn(async () => ({ reporte: 'foraneos', periodo, metricas: [] })) } as unknown as ServicioOrigenBi, a = app(repo, origen);
    const ruta = '/carga/foraneos/origen-bi?desde=2026-12-07&hasta=2026-12-11';
    await request(a).get(ruta).expect(401);
    await request(a).get(ruta).set('Authorization', auth('DIRECTOR')).expect(403);
    expect(origen.consultar).not.toHaveBeenCalled();
    acceso.permiso = true;
    await request(a).get(ruta).set('Authorization', auth('DIRECTOR')).expect(403);
    const r = await request(a).get(ruta).set('Authorization', auth()).expect(200);
    expect(r.headers['cache-control']).toBe('no-store'); expect(origen.consultar).toHaveBeenCalledWith('foraneos', periodo, expect.any(AbortSignal));
    expect(repo.guardar).not.toHaveBeenCalled(); expect(repo.vigente).not.toHaveBeenCalled();
    await request(a).get(ruta + '&desde=2026-12-08').set('Authorization', auth()).expect(400);
  });
  it('propaga fallas de la API sin sustituirlas por ceros ni capturas', async () => {
    const repo = repositorio(), origen = { consultar: vi.fn(async () => { throw new AppError('Fuente no disponible', 502); }) }, a = app(repo, origen);
    const r = await request(a).get('/carga/foraneos/origen-bi?desde=2026-12-07&hasta=2026-12-11').set('Authorization', auth()).expect(502);
    expect(r.body).toEqual({ message: 'Fuente no disponible' }); expect(repo.guardar).not.toHaveBeenCalled();
    await request(app(repo)).get('/carga/ajeno/origen-bi?desde=2026-12-07&hasta=2026-12-11').set('Authorization', auth()).expect(404);
  });
  it.each(FORMULARIOS_CAPTURA.map(f => [f.id]))('valida el formulario de %s', async id => {
    const v = validarCaptura(id, await ejemplo(id), hoy()); expect(v.reporte).toBe(id); expect(v.periodo).toEqual(periodo);
    expect(JSON.stringify(v.datos)).not.toContain('undefined');
    if (v.reporte === 'pemr') expect(v.datos.presupuesto).toBe(18702230.40);
    if (v.reporte === 'cear') expect(v.datos).toMatchObject({ resguardados: 1321, proyectados: 4981, disponible: 5397, disponibleProyectado: 1737, archiveros: 8 });
  });
  it.each(['', '-1', '1,000', 'NaN', 'Infinity', '12abc', '1e3', '1.234', '$15', '1\n0'])('rechaza cantidades ambiguas: %j', async valor => {
    const b = await ejemplo('pemr'); b.captura.federal = valor; expect(() => validarCaptura('pemr', b, hoy())).toThrow();
  });
  it('acepta cero y centavos sin mutar la entrada', async () => {
    const b = await ejemplo('pemr'); b.captura.federal = '0'; b.captura.estatal = '0.10'; const antes = JSON.stringify(b);
    expect(validarCaptura('pemr', b, hoy()).datos).toMatchObject({ federal: 0, estatal: .10, presupuesto: .10 }); expect(JSON.stringify(b)).toBe(antes);
  });
  it('rechaza metadatos, campos inesperados, tipos incorrectos y fechas inválidas', async () => {
    const b = await ejemplo('infonavit');
    for (const valor of [null, {}, { ...b, baseVersion: -1 }, { ...b, usuarioId: 9 }, { ...b, fuente: '' }, { ...b, observaciones: 'x'.repeat(501) }, { ...b, captura: { cancelaciones: 1 } }, { ...b, periodo: { desde: '2026-02-30', hasta: '2026-03-01' } }, { ...b, periodo: { desde: '2026-12-14', hasta: '2026-12-14' } }]) expect(() => validarCaptura('infonavit', valor as GuardarCaptura, hoy())).toThrow(AppError);
  });
  it('valida capacidad, filas y espacio del diseño', async () => {
    const cear = await ejemplo('cear'); cear.captura.capacidad = '1'; expect(() => validarCaptura('cear', cear, hoy())).toThrow('capacidad');
    const costos = await ejemplo('costos'); costos.captura.filas = Array(10).fill((costos.captura.filas as FilaCaptura[])[0]); expect(() => validarCaptura('costos', costos, hoy())).toThrow('filas');
    const satq = await ejemplo('satq'); satq.captura.mensaje = 'W'.repeat(190); expect(() => validarCaptura('satq', satq, hoy())).toThrow('larga');
  });
  it('requiere sesión y permiso independiente', async () => {
    const repo = repositorio(), a = app(repo); await request(a).get('/carga/formularios').expect(401);
    await request(a).post('/carga/pemr/versiones').set('Authorization', auth('DIRECTOR')).send({ ...(await ejemplo('pemr')), rol: 'SUPERADMIN' }).expect(403); expect(repo.guardar).not.toHaveBeenCalled();
    acceso.permiso = true; await request(a).get('/carga/formularios').set('Authorization', auth('DIRECTOR')).expect(403);
    await request(a).get('/carga/formularios').set('Authorization', auth()).expect(200);
  });
  it('vista previa no guarda; el responsable viene de la sesión', async () => {
    const repo = repositorio(), a = app(repo), b = await ejemplo('pemr');
    const previa = await request(a).post('/carga/pemr/vista-previa').set('Authorization', auth()).send(b).expect(200);
    expect(previa.body.svg).toContain('REPORTES ESTADÍSTICOS'); expect(previa.body.svg).not.toMatch(/CAPTURA MANUAL|VERSIÓN/); expect(repo.guardar).not.toHaveBeenCalled();
    await request(a).post('/carga/pemr/versiones').set('Authorization', auth()).send(b).expect(201);
    expect(repo.guardar).toHaveBeenCalledWith(expect.objectContaining({ reporte: 'pemr', periodo }), 7, 'Responsable local');
  });
  it('respeta el período, retorna conflictos y rechaza identificadores ajenos', async () => {
    const repo = repositorio(), a = app(repo);
    await request(a).get('/carga/pemr?desde=2026-12-07&hasta=2026-12-11').set('Authorization', auth()).expect(200); expect(repo.historial).toHaveBeenCalledWith('pemr', periodo);
    await request(a).get('/carga/pemr?desde=2026-12-07&desde=2026-12-08&hasta=2026-12-11').set('Authorization', auth()).expect(400);
    await request(a).post('/carga/ajeno/versiones').set('Authorization', auth()).send(await ejemplo('pemr')).expect(404);
    vi.mocked(repo.guardar).mockRejectedValue(new AppError('Conflicto', 409)); await request(a).post('/carga/pemr/versiones').set('Authorization', auth()).send(await ejemplo('pemr')).expect(409);
  });
  it('invalida el PDF si cambian los datos y mantiene los movimientos en su período', async () => {
    const repo = repositorio(), captura = validarCaptura('infonavit', await ejemplo('infonavit'), hoy()); let version = 1;
    vi.mocked(repo.vigente).mockImplementation(async (_id, p) => { if (p.hasta !== periodo.hasta) throw new AppError('Sin captura del período', 409); return { ...captura, version }; });
    const servicio = crearServicioReportes(crearFuenteReportesIntegrada(repo), hoy), previa = await servicio.vista('infonavit', periodo); expect(previa.fuente).toBe('manual');
    version = 2; await expect(servicio.pdf('infonavit', periodo, previa.huella)).rejects.toMatchObject({ statusCode: 409 });
    await expect(servicio.vista('infonavit', { ...periodo, hasta: '2026-12-10' })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('calcula Top 5 independientemente del total de trámites firmados', async () => {
    const b = await ejemplo('ciudadano'); b.captura.solicitudes = '100'; b.captura.firmados = '70'; b.captura.tramites = [{ nombre: 'Trámite A', cantidad: '10' }, { nombre: 'Trámite B', cantidad: '20' }];
    const v = validarCaptura('ciudadano', b, hoy());
    const { crearDisenoReporte } = await import('../../modules/reportes-estadisticos/diseno');
    const escena = crearDisenoReporte({ id: 'ciudadano', periodo, fuente: 'manual', datos: v.datos } as import('../../modules/reportes-estadisticos/types').ReporteGenerado);
    expect(escena.elementos.some(e => e.tipo === 'texto' && e.x === 926 && e.texto === '30')).toBe(true);
    expect(escena.elementos.some(e => e.tipo === 'texto' && e.x === 926 && e.texto === '70')).toBe(false);
  });
  it('ordena los listados y calcula precio UMA, total de constancias y promedio ponderado', async () => {
    const b = await ejemplo('portal-notarios'); b.captura.tramites = [{ nombre: 'B', cantidad: '1' }, { nombre: 'A', cantidad: '20' }];
    expect(validarCaptura('portal-notarios', b, hoy()).datos).toMatchObject({ tramites: [{ nombre: 'A', cantidad: 20 }, { nombre: 'B', cantidad: 1 }] });
    const a = await ejemplo('alertas'); a.captura.uma = '117.31'; a.captura.umas = '10'; expect(validarCaptura('alertas', a, hoy()).datos).toMatchObject({ precio: 1173.10 });
    const c = await ejemplo('vivienda'); c.captura.delegaciones = [{ nombre: 'Cozumel', cantidad: '3', dias: '4' }, { nombre: 'Playa del Carmen', cantidad: '1', dias: '10' }];
    expect(validarCaptura('vivienda', c, hoy()).datos).toMatchObject({ total: 4, diasAtencion: 5.5 });
  });
  it.each(['ciudadano', 'portal-notarios', 'notarios', 'foraneos', 'vivienda'] as ReporteManualId[])('permite cero movimientos sin filas ficticias en %s', async id => {
    const b = await ejemplo(id), form = FORMULARIOS_CAPTURA.find(f => f.id === id)!;
    for (const c of form.campos) b.captura[c.clave] = c.tipo === 'tabla' ? [] : '0';
    const v = validarCaptura(id, b, hoy()); expect(v.reporte).toBe(id);
    if (v.reporte === 'vivienda') expect(v.datos).toMatchObject({ total: 0, diasAtencion: 0, delegaciones: [] });
  });
  it('exige los listados cuando se capturan movimientos o notarios registrados', async () => {
    for (const id of ['ciudadano', 'portal-notarios', 'notarios', 'foraneos'] as ReporteManualId[]) {
      const b = await ejemplo(id);
      b.captura[id === 'notarios' ? 'listado' : 'tramites'] = [];
      expect(() => validarCaptura(id, b, hoy())).toThrow('Top');
    }
  });
  it('rechaza porcentajes imposibles, filas duplicadas y textos fuera de la hoja', async () => {
    const b = await ejemplo('ciudadano'); b.captura.solicitudes = '1'; b.captura.firmados = '2'; expect(() => validarCaptura('ciudadano', b, hoy())).toThrow('firmados');
    const p = await ejemplo('portal-notarios'); p.captura.registrados = '10'; p.captura.universo = '9'; expect(() => validarCaptura('portal-notarios', p, hoy())).toThrow('universo');
    const c = await ejemplo('vivienda'); c.captura.delegaciones = [{ nombre: 'Cozumel', cantidad: '1', dias: '2' }, { nombre: 'cozumel', cantidad: '1', dias: '2' }]; expect(() => validarCaptura('vivienda', c, hoy())).toThrow('repetidas');
    const t = await ejemplo('ciudadano'); t.captura.tramites = [{ nombre: 'W'.repeat(70), cantidad: '1' }]; expect(() => validarCaptura('ciudadano', t, hoy())).toThrow('espacio');
  });
  it('acepta las cuatro delegaciones y normaliza sus nombres anteriores', async () => {
    const b = await ejemplo('vivienda'); b.captura.delegaciones = [{ nombre: 'Cancun', cantidad: '1', dias: '2' }, { nombre: 'Chetumal', cantidad: '2', dias: '3' }];
    expect(validarCaptura('vivienda', b, hoy()).datos).toMatchObject({ delegaciones: [{ nombre: 'Benito Juárez' }, { nombre: 'Othón P. Blanco' }] });
    b.captura.delegaciones = [{ nombre: 'Tulum', cantidad: '1', dias: '2' }]; expect(() => validarCaptura('vivienda', b, hoy())).toThrow('catálogo');
  });
  it('valida el catálogo de estados y la referencia de datos fijos', async () => {
    const b = await ejemplo('foraneos'); b.captura.estados = [{ nombre: 'Estado inventado', cantidad: '1' }]; expect(() => validarCaptura('foraneos', b, hoy())).toThrow('catálogo');
    const f = await ejemplo('pemr'); const baseFija = { periodo: { desde: '2026-12-01', hasta: '2026-12-04' }, version: 1 };
    expect(validarCaptura('pemr', { ...f, baseFija }, hoy()).baseFija).toEqual(baseFija);
    expect(() => validarCaptura('pemr', { ...f, baseFija: { ...baseFija, version: 0 } }, hoy())).toThrow('referencia');
    expect(() => validarCaptura('infonavit', { ...(f as GuardarCaptura), baseFija }, hoy())).toThrow('referencia');
  });
  it('solicita la captura de Ciudadano del período exacto, sin cifras dummy', async () => {
    const repo = repositorio(); vi.mocked(repo.vigente).mockRejectedValue(new AppError('No hay captura de este período', 409));
    await expect(crearFuenteReportesIntegrada(repo).generar('ciudadano', periodo)).rejects.toMatchObject({ statusCode: 409 });
    expect(repo.vigente).toHaveBeenCalledWith('ciudadano', periodo);
  });
});
