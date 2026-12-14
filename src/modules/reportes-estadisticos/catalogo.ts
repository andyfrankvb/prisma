import type { DefinicionReporte, GrupoReporte } from './types';

export const NOMBRE_MODULO_REPORTES = 'Generador Reportes';

export const GRUPOS_REPORTES: { id: GrupoReporte; nombre: string }[] = [
  { id: 'portales', nombre: 'Portales y notarios' },
  { id: 'infraestructura', nombre: 'Modernización' },
  { id: 'vinculacion', nombre: 'Vinculación' },
  { id: 'programas', nombre: 'Programas y servicios' },
];
export const CATALOGO_REPORTES: DefinicionReporte[] = [
  { id: 'ciudadano', grupo: 'portales', pestana: 'Portal Ciudadano', titulo: 'PORTAL CIUDADANO', alcance: 'Acumulado al corte', inicioAcumulado: '2025-03-14' },
  { id: 'portal-notarios', grupo: 'portales', pestana: 'Portal Notarios', titulo: 'PORTAL NOTARIOS', alcance: 'Acumulado al corte' },
  { id: 'notarios', grupo: 'portales', pestana: 'Reporte Notarios', titulo: 'REPORTE NOTARIOS', alcance: 'Acumulado al corte' },
  { id: 'foraneos', grupo: 'portales', pestana: 'Notarios Foráneos', titulo: 'NOTARIOS FORÁNEOS', alcance: 'Acumulado al corte' },
  { id: 'autoridades', grupo: 'portales', pestana: 'Portal Autoridades', titulo: 'PORTAL AUTORIDADES', alcance: 'Acumulado al corte' },
  { id: 'alertas', grupo: 'programas', pestana: 'Alerta Inmobiliaria', titulo: 'ALERTA INMOBILIARIA', alcance: 'Información al corte' },
  { id: 'vivienda', grupo: 'programas', pestana: 'CONAVI · Programa de Vivienda', titulo: 'CONSTANCIAS DE PROPIEDAD DEL PROGRAMA\nDE VIVIENDA PARA EL BIENESTAR', alcance: 'Acumulado al corte' },
  { id: 'infonavit', grupo: 'programas', pestana: 'Cancelación INFONAVIT', titulo: 'PROGRAMA DE CANCELACIÓN\nDE HIPOTECA DEL INFONAVIT', alcance: 'Acumulado al corte' },
  { id: 'costos', grupo: 'programas', pestana: 'Costos RPPC', titulo: 'LISTA DE COSTOS DE PRINCIPALES\nTRÁMITES DEL RPPC', alcance: 'Información de referencia' },
  { id: 'pemr', grupo: 'infraestructura', pestana: 'PEMR 2026', titulo: 'PROYECTO EJECUTIVO DE MODERNIZACIÓN\nREGISTRAL (PEMR 2026)', alcance: 'Información de referencia' },
  { id: 'cear', grupo: 'infraestructura', pestana: 'Centro Estatal CEAR', titulo: 'CENTRO ESTATAL DE ACERVO\nREGISTRAL DEL RPPC (CEAR)', alcance: 'Información al corte' },
  { id: 'catastro', grupo: 'vinculacion', pestana: 'Catastro–SIQROO', titulo: 'VINCULACIÓN ENTRE CATASTRO\nMUNICIPAL Y SIQROO', alcance: 'Información de referencia' },
  { id: 'satq', grupo: 'vinculacion', pestana: 'RPPC–SATQ', titulo: 'VINCULACIÓN RPPC Y SATQ\nAVALÚOS', alcance: 'Información de referencia' },
];
