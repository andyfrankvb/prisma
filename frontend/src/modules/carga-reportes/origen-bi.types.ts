import type { PeriodoCaptura, ReporteManualId } from './types';
export interface ResultadoOrigenBi {
  reporte: ReporteManualId; periodo: PeriodoCaptura; datasetId: number; consultadoEn: string;
  filasLeidas: number; paginas: number; huella: string;
  metricas: { clave: string; etiqueta: string; valor: number | null; criterio: string; pendiente?: string }[];
  pendientes: string[]; advertencias: string[];
  ventanaDatos?: { tipo: 'acumulado'; desde?: string; hasta: string };
  valoresCaptura?: { campo: string; valor: string }[];
  calidadIdentificadores?: {
    alcance: 'fuente' | 'periodo' | 'acumulado'; columna: string; filas: number; textos: number; numericos: number;
    vacios: number; invalidos: number; unicos: number; entidadesRepetidas: number; filasRepetidas: number; entidadesConDatosDistintos: number;
  }[];
}
