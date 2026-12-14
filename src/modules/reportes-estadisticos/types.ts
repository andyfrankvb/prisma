export type ReporteId = 'ciudadano' | 'portal-notarios' | 'notarios' | 'foraneos' | 'autoridades'
  | 'alertas' | 'vivienda' | 'pemr' | 'infonavit' | 'cear' | 'catastro' | 'satq' | 'costos';
export type GrupoReporte = 'portales' | 'programas' | 'infraestructura' | 'vinculacion';
export interface PeriodoReporte { desde: string; hasta: string; }
export interface DefinicionReporte {
  id: ReporteId; grupo: GrupoReporte; pestana: string; titulo: string;
  alcance: 'Acumulado al corte' | 'Movimientos y acumulados' | 'Información al corte' | 'Información de referencia';
  inicioAcumulado?: string;
}
export interface FilaCantidad { nombre: string; cantidad: number; }
export interface PortalCiudadano {
  consultas: number; usuarios: number; firmados: number; solicitudes: number; tramites: FilaCantidad[];
}
export interface PortalNotarios extends Omit<PortalCiudadano, 'usuarios'> { registrados: number; universo: number; diasAtencion: number; }
export interface Notarios {
  registrados: number; usuarios: number; inscripciones: number; certificaciones: number;
  listado: { numero: number; nombre: string; tramites: number; ubicacion: string }[];
}
export interface Foraneos {
  registrados: number; estados: FilaCantidad[]; tramites: FilaCantidad[];
  inscripciones: number; certificaciones: number;
}
export interface Autoridades { usuarios: number; movimientos: number; instituciones: string[]; }
export interface Alertas {
  uma: number; umas: number; precio: number; activas: number; usuariosActivos: number;
  inactivas: number; usuariosInactivos: number; valorActivas: number; valorInactivas: number;
}
export interface Vivienda {
  total: number; diasAtencion: number;
  delegaciones: { nombre: string; cantidad: number; dias: number }[];
}
export interface Pemr { federal: number; estatal: number; presupuesto: number; objetivos: string[]; }
export interface Cear {
  resguardados: number; capacidad: number; pem2025: FilaCantidad[]; pem2026: FilaCantidad[];
  proyectados: number; disponible: number; disponibleProyectado: number;
  caracteristicas: string[]; archiveros: number; moviles: number; fijos: number;
}
export interface Vinculacion { descripcion: string; tituloIzquierdo: string; puntos: string[]; tituloDerecho?: string; beneficios?: string[]; mensaje?: string; }
export interface CostoTramite { tramite: string; concepto: string; costo: number; }
export interface DatosPorReporte {
  ciudadano: PortalCiudadano; 'portal-notarios': PortalNotarios; notarios: Notarios; foraneos: Foraneos;
  autoridades: Autoridades; alertas: Alertas; vivienda: Vivienda; pemr: Pemr;
  infonavit: { cancelaciones: number }; cear: Cear; catastro: Vinculacion; satq: Vinculacion;
  costos: { filas: CostoTramite[] };
}
export type ReporteGenerado = { [K in ReporteId]: {
  id: K; periodo: PeriodoReporte; fuente: 'dummy' | 'real' | 'manual'; versionCaptura?: number; periodoCaptura?: PeriodoReporte; datos: DatosPorReporte[K];
} }[ReporteId];

/** La vista sólo depende de este contrato. Sustituir el adaptador no cambia la presentación. */
export interface FuenteReportes {
  generar(id: ReporteId, periodo: PeriodoReporte, signal?: AbortSignal): Promise<ReporteGenerado>;
}

export type ElementoReporte =
  | { tipo: 'rect'; x: number; y: number; ancho: number; alto: number; color: string; radio?: number }
  | { tipo: 'texto'; x: number; y: number; texto: string; tamano: number; color: string; negrita: boolean; alinear: 'start' | 'middle' | 'end' }
  | { tipo: 'icono'; clave: string; x: number; y: number; ancho: number; alto: number };
export interface LienzoReporte { ancho: number; alto: number; titulo: string; elementos: ElementoReporte[]; }
