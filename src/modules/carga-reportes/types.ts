import type { DatosPorReporte, PeriodoReporte } from '../reportes-estadisticos/types';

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
export interface BaseFija { periodo: PeriodoReporte; version: number; }
export interface GuardarCaptura {
  periodo: PeriodoReporte; fuente: string; observaciones: string;
  baseVersion: number; captura: CapturaReporte; baseFija?: BaseFija;
}
export type CapturaValidada = { [K in ReporteManualId]: {
  reporte: K; periodo: PeriodoReporte; fuente: string; observaciones: string;
  baseVersion: number; captura: CapturaReporte; baseFija?: BaseFija; datos: DatosPorReporte[K];
} }[ReporteManualId];
export interface VersionCaptura {
  reporte: ReporteManualId; version: number; periodo: PeriodoReporte; fuente: string; observaciones: string;
  captura: CapturaReporte; usuarioId: number; responsable: string; creadaEn: string;
}
export interface HistorialCaptura { versiones: VersionCaptura[]; ultimaVersion: number; baseHeredada?: VersionCaptura; }
export type CapturaVigente = CapturaValidada & { version: number; periodoOrigen?: PeriodoReporte };
export interface RepositorioCapturas {
  historial(id: ReporteManualId, periodo: PeriodoReporte): Promise<HistorialCaptura>;
  guardar(captura: CapturaValidada, usuarioId: number, responsable: string): Promise<VersionCaptura>;
  vigente(id: ReporteManualId, periodo: PeriodoReporte): Promise<CapturaVigente>;
}
