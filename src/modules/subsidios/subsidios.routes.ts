import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import rateLimit from 'express-rate-limit';
import { db } from '../../db';
import { authenticate } from '../../middleware/auth.middleware';
import { requireModulo } from '../../middleware/modulo.middleware';
import { AppError } from '../../utils/AppError';
import { DELEGACIONES, ENCABEZADOS, ENCABEZADOS_CANCELACIONES, expandirCancelaciones } from './subsidios.excel';
import { confirmarCarga, detalleReporte, filasExportacion, previsualizarCarga, resumenReporte, validarFiltros, validarMetadata, validarTipo } from './subsidios.service';
import { generarPdfSubsidios, validarVistaPdf } from './subsidios.pdf';

const router = Router();
const carga = Router(), reportes = Router();
router.use(authenticate);
carga.use(requireModulo('carga_datos_subsidios', 'Carga de Datos de Subsidios'));
reportes.use(requireModulo('reportes_subsidios', 'Reportes de Subsidios'));
const wrap = (fn: (req: Request, res: Response) => Promise<any>) => (req: Request, res: Response, next: NextFunction) => { Promise.resolve(fn(req, res)).catch(next); };
const uuid = (s: string) => {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s)) throw new AppError('Identificador de carga inválido.', 400);
  return s;
};
function pagina(value: any, fallback: number, max: number) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max)
    throw new AppError('Paginación inválida.', 400);
  return Number(value);
}
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1, fields: 6 },
  fileFilter: (_req, file, cb) => { if (!/\.xlsx$/i.test(file.originalname)) cb(new AppError('Solo se admiten archivos .xlsx.', 400)); else cb(null, true); } });
const limiter = rateLimit({ windowMs: 60 * 1000, limit: 6, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: req => `subsidios:${req.user!.id}`, message: { message: 'Espera un minuto antes de analizar más archivos.' } });

carga.get('/contrato', (req, res) => {
  const tipo = validarTipo(req.query.tipo);
  res.json({ encabezados: tipo === 'cancelaciones' ? ENCABEZADOS_CANCELACIONES : ENCABEZADOS,
    delegaciones: DELEGACIONES, tipo, limite_mb: 20, limite_filas: 100000 });
});
carga.post('/previsualizar', limiter, upload.single('archivo'), wrap(async (req, res) => {
  if (!req.file) throw new AppError('Selecciona un archivo Excel.', 400);
  if (req.body.hoja && (typeof req.body.hoja !== 'string' || req.body.hoja.length > 255)) throw new AppError('Hoja inválida.', 400);
  const data = await previsualizarCarga(req.file, req.user!.id, validarMetadata(req.body), req.body.hoja || undefined);
  res.json({ data });
}));
carga.post('/:id/confirmar', wrap(async (req, res) => res.json({ data: await confirmarCarga(uuid(req.params.id), req.user!) })));
carga.delete('/:id', wrap(async (req, res) => {
  const q = db('subsidios_cargas').where({ id: uuid(req.params.id), estado: 'previsualizada' });
  if (req.user!.rol !== 'SUPERADMIN') q.andWhere('usuario_id', req.user!.id);
  const deleted = await q.del();
  if (!deleted) throw new AppError('No se encontró una vista previa que puedas descartar.', 404);
  res.json({ message: 'Vista previa descartada.' });
}));
carga.get('/', wrap(async (req, res) => {
  const page = pagina(req.query.page, 1, 1000000), limit = 20;
  const tipo = validarTipo(req.query.tipo);
  const data = await db('subsidios_cargas as c').leftJoin('usuarios as u', 'u.id', 'c.usuario_id')
    .select('c.id', 'c.archivo_nombre', 'c.hoja', 'c.estado', 'c.resumen', 'c.metadata', 'c.creado_en',
      'c.confirmado_en', 'c.caduca_en', 'u.nombre as usuario_nombre', 'c.usuario_id')
    .where(function () { this.where('c.estado', 'confirmada').orWhere(function () {
      this.where('c.estado', 'previsualizada').andWhere('c.caduca_en', '>', db.fn.now());
      if (req.user!.rol !== 'SUPERADMIN') this.andWhere('c.usuario_id', req.user!.id);
    }); }).andWhereRaw("coalesce(c.metadata->>'tipo', 'constancias') = ?", [tipo])
    .orderBy('c.creado_en', 'desc').limit(limit + 1).offset((page - 1) * limit);
  res.json({ data: data.slice(0, limit), siguiente: data.length > limit, page });
}));
carga.get('/:id/original', wrap(async (req, res) => {
  const row = await db('subsidios_cargas').where({ id: uuid(req.params.id) }).first('archivo_original', 'archivo_nombre', 'usuario_id', 'estado');
  if (!row || (row.estado !== 'confirmada' && row.usuario_id !== req.user!.id && req.user!.rol !== 'SUPERADMIN')) throw new AppError('Archivo no encontrado.', 404);
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.attachment(row.archivo_nombre.replace(/[\r\n]/g, ''));
  res.send(row.archivo_original);
}));
reportes.get('/resumen', wrap(async (req, res) => res.json({ data: await resumenReporte(validarFiltros(req.query)) })));
reportes.get('/detalle', wrap(async (req, res) => res.json(await detalleReporte(validarFiltros(req.query), pagina(req.query.page, 1, 1000000), pagina(req.query.limit, 25, 100)))));
reportes.get('/pdf', wrap(async (req, res) => {
  const vista = validarVistaPdf(req.query.vista);
  const filtros = validarFiltros(req.query);
  // La búsqueda de identificadores pertenece exclusivamente al detalle.
  if (vista !== 'detalle') delete filtros.buscar;
  const resumen = vista === 'detalle' ? null : await resumenReporte(filtros);
  const filas = vista === 'detalle' ? await filasExportacion(filtros) : [];
  const pdf = await generarPdfSubsidios(vista, filtros, resumen, filas);
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/pdf').attachment(`PRISMA_${filtros.tipo === 'cancelaciones' ? 'Cancelaciones' : 'Constancias'}_${vista}.pdf`).send(Buffer.from(pdf));
}));
reportes.get('/exportar', wrap(async (req, res) => {
  const filtros = validarFiltros(req.query);
  const rows = await filasExportacion(filtros);
  const cancelaciones = filtros.tipo === 'cancelaciones';
  const detalle = cancelaciones ? expandirCancelaciones(rows) : rows;
  if (detalle.length > 100000) throw new AppError('El detalle supera 100,000 filas. Reduce el periodo.', 400);
  const wb = new ExcelJS.Workbook(); wb.creator = 'PRISMA';
  const ws = wb.addWorksheet(cancelaciones ? 'Cancelaciones' : 'Solicitudes de constancia', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [
    { header: 'Solicitud', key: 'llsolicitud', width: 16 }, { header: 'Delegación', key: 'delegacion_nombre', width: 24 },
    { header: 'NCI', key: 'nci', width: 25 }, { header: 'Ingreso', key: 'fecha_ingreso', width: 26 },
    { header: 'Resolución', key: 'fecha_resuelto', width: 26 }, { header: 'Días naturales', key: 'dias_diferencia', width: 18 },
    { header: 'F.R.E.', key: 'folio_real_electronico', width: 18 }, { header: 'Referencias', key: 'referencias_texto', width: 35 },
    { header: 'Conceptos', key: 'conceptos_texto', width: 60 },
    { header: 'Observaciones', key: 'observaciones', width: 35 },
  ];
  if (cancelaciones) ws.columns = ws.columns.slice(1).map(c => ({ header: c.header, key: c.key, width: c.width }));
  for (const r of detalle) ws.addRow({ ...r, delegacion_nombre: DELEGACIONES.find(d => d.clave === r.delegacion)?.nombre,
    referencias_texto: r.referencias.join('\n'), conceptos_texto: r.conceptos.join('\n'), observaciones: r.alertas.join(', ') });
  ws.getRow(1).eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFAB0A3D' } }; c.font = { color: { argb: 'FFFFFFFF' }, bold: true }; });
  ws.getColumn('nci').numFmt = '@'; ws.getColumn('referencias_texto').numFmt = '@';
  ws.getColumn('folio_real_electronico').numFmt = '@';
  ws.autoFilter = { from: 'A1', to: cancelaciones ? 'I1' : 'J1' };
  const info = wb.addWorksheet('Criterios');
  info.addRows([['Reporte', cancelaciones ? 'Cancelaciones; conteo provisional por NCI y delegación' : 'Solicitudes de constancia; una fila por solicitud y delegación'],
    ['Fecha utilizada', 'Fecha de ingreso'], ['Filtros', JSON.stringify(filtros)], ['Total de solicitudes', rows.length],
    ['Filas de detalle', detalle.length],
    ['Fuente', `Exportación de ${cancelaciones ? 'cancelaciones' : 'constancias'} con subsidio`],
    ...(cancelaciones ? [['Criterio provisional', 'Un trámite por NCI y delegación. Varias referencias se muestran por separado y no multiplican el total.'],
      ['Duplicados sin folio', 'La fila sin folio se absorbe cuando coincide NCI y referencia con una fila con folio. El original se conserva.']] : []),
    ['Nota', 'Los resultados corresponden a las solicitudes incorporadas a PRISMA.']]);
  info.getColumn(1).width = 25; info.getColumn(2).width = 110;
  res.setHeader('Cache-Control', 'no-store');
  res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').attachment(cancelaciones ? 'PRISMA_Cancelaciones.xlsx' : 'PRISMA_Constancias.xlsx');
  await wb.xlsx.write(res); res.end();
}));
router.use('/cargas', carga); router.use('/reportes', reportes);
export default router;
