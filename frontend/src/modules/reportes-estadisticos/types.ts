export type ReporteId = 'ciudadano' | 'portal-notarios' | 'notarios' | 'foraneos' | 'autoridades'
  | 'alertas' | 'vivienda' | 'pemr' | 'infonavit' | 'cear' | 'catastro' | 'satq' | 'costos';
export type GrupoReporte = 'portales' | 'programas' | 'infraestructura' | 'vinculacion';
export interface PeriodoReporte { desde: string; hasta: string; }
export interface DefinicionReporte {
  id: ReporteId; grupo: GrupoReporte; pestana: string; titulo: string;
  alcance: 'Acumulado al corte' | 'Movimientos y acumulados' | 'Información al corte' | 'Información de referencia';
  inicioAcumulado?: string;
}
/** Contrato HTTP: la pantalla no importa archivos ni calcula datos del backend. */
export interface VistaPreviaReporte {
  id: ReporteId; periodo: PeriodoReporte; fuente: 'dummy' | 'real' | 'manual'; titulo: string; svg: string; huella: string;
}
export interface VistaPreviaCompleta { periodo: PeriodoReporte; huella: string; reportes: VistaPreviaReporte[]; }
export interface ReportesApi {
  generarTodos(periodo: PeriodoReporte, signal?: AbortSignal): Promise<VistaPreviaCompleta>;
  exportarTodos(vista: VistaPreviaCompleta, signal?: AbortSignal): Promise<Blob>;
  generar(id: ReporteId, periodo: PeriodoReporte, signal?: AbortSignal): Promise<VistaPreviaReporte>;
  exportar(reporte: VistaPreviaReporte, signal?: AbortSignal): Promise<Blob>;
}
