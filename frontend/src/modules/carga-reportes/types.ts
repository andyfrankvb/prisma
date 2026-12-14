import type { ResultadoOrigenBi } from './origen-bi.types';
export interface PeriodoCaptura { desde: string; hasta: string; }
export type ReporteManualId = 'pemr' | 'cear' | 'catastro' | 'satq' | 'costos' | 'autoridades' | 'infonavit'
  | 'ciudadano' | 'portal-notarios' | 'notarios' | 'foraneos' | 'alertas' | 'vivienda';
export interface OpcionCaptura { valor: string; etiqueta: string; alias?: string[]; }
export interface ColumnaCaptura { clave: string; etiqueta: string; tipo: 'texto' | 'entero' | 'decimal'; maximo: number; opciones?: OpcionCaptura[]; sugerencias?: string[]; }
export interface CampoCaptura extends ColumnaCaptura {
  tipo: ColumnaCaptura['tipo'];
  multilinea?: boolean;
}
export interface ListaCaptura { clave: string; etiqueta: string; tipo: 'lista'; maximo: number; filas: number; }
export interface TablaCaptura { clave: string; etiqueta: string; tipo: 'tabla'; filas: number; minimo?: number; columnas: ColumnaCaptura[]; }
export interface FormularioCaptura {
  id: ReporteManualId; nombre: string; clase: 'fijo' | 'manual'; nota: string;
  campos: (CampoCaptura | ListaCaptura | TablaCaptura)[];
}
export type FilaCaptura = Record<string, string>;
export type CapturaReporte = Record<string, string | FilaCaptura[]>;
export interface BaseFija { periodo: PeriodoCaptura; version: number; }
export interface GuardarCaptura {
  periodo: PeriodoCaptura; fuente: string; observaciones: string;
  baseVersion: number; captura: CapturaReporte; baseFija?: BaseFija;
}
export interface VersionCaptura {
  periodo: PeriodoCaptura; captura: CapturaReporte; fuente: string; observaciones: string;
  reporte: ReporteManualId; version: number; usuarioId: number; responsable: string; creadaEn: string;
}
export interface HistorialCaptura { versiones: VersionCaptura[]; ultimaVersion: number; baseHeredada?: VersionCaptura; }
export interface PreviaCaptura { svg: string; huella: string; captura?: CapturaReporte; }
export interface ProgresoConsultaBi { pasada: 1 | 2; paginas: number; filasLeidas: number; }
export interface CargaReportesApi {
  responsable(signal?: AbortSignal): Promise<{ id: number; nombre: string }>;
  origenBi?(id: ReporteManualId, periodo: PeriodoCaptura, signal?: AbortSignal, progreso?: (p: ProgresoConsultaBi | null) => void): Promise<ResultadoOrigenBi>;
  formularios(signal?: AbortSignal): Promise<FormularioCaptura[]>;
  historial(id: ReporteManualId, periodo: PeriodoCaptura, signal?: AbortSignal): Promise<HistorialCaptura>;
  previsualizar(id: ReporteManualId, datos: GuardarCaptura, signal?: AbortSignal): Promise<PreviaCaptura>;
  guardar(id: ReporteManualId, datos: GuardarCaptura, signal?: AbortSignal): Promise<VersionCaptura>;
}
