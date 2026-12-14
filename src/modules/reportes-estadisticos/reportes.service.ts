import { PDFDocument } from 'pdf-lib';
import { CATALOGO_REPORTES, GRUPOS_REPORTES } from './catalogo';
import { createHash } from 'crypto';
import { AppError } from '../../utils/AppError';
import { crearDisenoReporte, disenoComoSvg } from './diseno';
import { crearPdfReporte } from './pdf';
import { crearFuenteReportesIntegrada } from './reportes.integrada';
import { hoyCancun, validarPeriodo } from './periodo';
import { SIN_DATOS_REPORTES } from './mensajes';
import type { FuenteReportes, PeriodoReporte, ReporteId } from './types';

/** DTO público del API; no expone el proveedor ni los datos internos a la pantalla. */
export interface VistaPreviaReporte {
  id: ReporteId; periodo: PeriodoReporte; fuente: 'dummy' | 'real' | 'manual'; titulo: string; svg: string; huella: string;
}
export interface VistaPreviaCompleta { periodo: PeriodoReporte; huella: string; reportes: VistaPreviaReporte[]; }
export const ORDEN_PDF_REPORTES = GRUPOS_REPORTES.flatMap(g => CATALOGO_REPORTES.filter(r => r.grupo === g.id));
export function crearServicioReportes(fuente: FuenteReportes = crearFuenteReportesIntegrada(), hoy: () => string = hoyCancun) {
  async function preparar(id: ReporteId, periodo: PeriodoReporte, signal?: AbortSignal) {
    const error = validarPeriodo(periodo, hoy());
    if (error) throw new AppError(error, 400);
    const reporte = await fuente.generar(id, { ...periodo }, signal);
    signal?.throwIfAborted();
    if (reporte.id !== id || reporte.periodo.desde !== periodo.desde || reporte.periodo.hasta !== periodo.hasta) {
      throw new AppError('La fuente devolvió otro reporte o período.', 502);
    }
    // Cambiar de fuente con los mismos valores no cambia el documento.
    const huella = createHash('sha256').update(JSON.stringify({ id: reporte.id, periodo: reporte.periodo, datos: reporte.datos,
      versionCaptura: reporte.versionCaptura, periodoCaptura: reporte.periodoCaptura, simulado: reporte.fuente === 'dummy' })).digest('hex');
    return { reporte, huella, lienzo: crearDisenoReporte(reporte) };
  }
  async function prepararTodos(periodo: PeriodoReporte, signal?: AbortSignal) {
    const error = validarPeriodo(periodo, hoy());
    if (error) throw new AppError(error, 400);
    const preparados: Awaited<ReturnType<typeof preparar>>[] = [];
    const faltantes: string[] = [];
    for (const def of ORDEN_PDF_REPORTES) {
      signal?.throwIfAborted();
      try { preparados.push(await preparar(def.id, periodo, signal)); }
      catch (e) { if (e instanceof AppError && e.statusCode === 409) faltantes.push(def.pestana); else throw e; }
    }
    if (faltantes.length) throw new AppError(SIN_DATOS_REPORTES, 409);
    const huella = createHash('sha256').update(JSON.stringify(preparados.map(p => p.huella))).digest('hex');
    return { preparados, huella };
  }
  return {
    async vistaTodos(periodo: PeriodoReporte, signal?: AbortSignal): Promise<VistaPreviaCompleta> {
      const { preparados, huella } = await prepararTodos(periodo, signal);
      return { periodo: { ...periodo }, huella, reportes: preparados.map(({ reporte, lienzo, huella: individual }) => ({
        id: reporte.id, periodo: { ...periodo }, fuente: reporte.fuente, titulo: lienzo.titulo, svg: disenoComoSvg(lienzo), huella: individual,
      })) };
    },
    async pdfTodos(periodo: PeriodoReporte, huellaVista: string, signal?: AbortSignal): Promise<Uint8Array> {
      const { preparados, huella } = await prepararTodos(periodo, signal);
      if (huella !== huellaVista) throw new AppError('Los datos cambiaron desde la vista previa. Actualiza los 13 reportes antes de exportar.', 409);
      const completo = await PDFDocument.create();
      for (const p of preparados) {
        signal?.throwIfAborted();
        const individual = await PDFDocument.load(await crearPdfReporte(p.lienzo));
        if (individual.getPageCount() !== 1) throw new AppError('Un reporte no tiene el formato de una página.', 500);
        const [pagina] = await completo.copyPages(individual, [0]); completo.addPage(pagina);
      }
      completo.setTitle('PRISMA - Reportes institucionales');
      signal?.throwIfAborted();
      return completo.save();
    },
    async vista(id: ReporteId, periodo: PeriodoReporte, signal?: AbortSignal): Promise<VistaPreviaReporte> {
      const { reporte, huella, lienzo } = await preparar(id, periodo, signal);
      return { id, periodo: { ...periodo }, fuente: reporte.fuente, titulo: lienzo.titulo, svg: disenoComoSvg(lienzo), huella };
    },
    async pdf(id: ReporteId, periodo: PeriodoReporte, huellaVista: string, signal?: AbortSignal): Promise<Uint8Array> {
      const { huella, lienzo } = await preparar(id, periodo, signal);
      if (huella !== huellaVista) throw new AppError('Los datos cambiaron desde la vista previa. Actualízala antes de exportar.', 409);
      const pdf = await crearPdfReporte(lienzo);
      signal?.throwIfAborted();
      return pdf;
    },
  };
}
