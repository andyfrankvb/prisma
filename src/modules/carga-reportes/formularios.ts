import { DELEGACIONES_REPORTES, ESTADOS_REPORTES } from './opciones';
import { TRAMITES_REPORTES } from './tramites.catalogo';
import type { ColumnaCaptura, FormularioCaptura, ReporteManualId } from './types';
const texto = (clave: string, etiqueta: string, maximo: number): ColumnaCaptura => ({ clave, etiqueta, tipo: 'texto', maximo });
const entero = (clave: string, etiqueta: string): ColumnaCaptura => ({ clave, etiqueta, tipo: 'entero', maximo: 9999999 });
const decimal = (clave: string, etiqueta: string): ColumnaCaptura => ({ clave, etiqueta, tipo: 'decimal', maximo: 999999999.99 });
const topTramites = (filas: number) => ({ clave: 'tramites', etiqueta: `Top ${filas} de trámites acumulados`, tipo: 'tabla' as const, filas, minimo: 0, columnas: [{ ...texto('nombre', 'Trámite', 70), sugerencias: TRAMITES_REPORTES }, entero('cantidad', 'Cantidad')] });
const dias = (clave: string, etiqueta: string): ColumnaCaptura => ({ clave, etiqueta, tipo: 'decimal', maximo: 3650 });
const delegacion = (maximo: number): ColumnaCaptura => ({ ...texto('nombre', 'Delegación', maximo), opciones: DELEGACIONES_REPORTES });
const libros = [delegacion(22), entero('cantidad', 'Libros')];
export const FORMULARIOS_CAPTURA: FormularioCaptura[] = [
  { id: 'ciudadano', nombre: 'Portal Ciudadano', clase: 'manual', nota: 'Registra los acumulados desde el 14 de marzo de 2025 hasta la fecha de corte. La consulta de la fuente puede completar campos; lo que captures y guardes será lo utilizado en el reporte, sin sustituir cifras al validar o generar. La semana identifica la edición, sin recortar los totales. El porcentaje de firmados y la suma del Top 5 se calculan con la captura.', campos: [
    entero('consultas', 'Consultas acumuladas al corte'), entero('usuarios', 'Usuarios totales al cierre'),
    entero('solicitudes', 'Total de trámites acumulados al corte'), entero('firmados', 'Trámites firmados acumulados al corte'), topTramites(5),
  ] },
  { id: 'portal-notarios', nombre: 'Portal Notarios', clase: 'manual', nota: 'Registra los acumulados del portal hasta el corte, incluyendo las semanas anteriores. Se calculan los porcentajes de notarios registrados y trámites firmados, y la suma del Top 5.', campos: [
    entero('consultas', 'Consultas acumuladas al corte'), entero('registrados', 'Notarios registrados al cierre'), entero('universo', 'Universo total de notarios al cierre'),
    dias('diasAtencion', 'Promedio de atención (días)'), entero('solicitudes', 'Total de trámites acumulados al corte'), entero('firmados', 'Trámites firmados acumulados al corte'), topTramites(5),
  ] },
  { id: 'notarios', nombre: 'Reporte Notarios', clase: 'manual', nota: 'Registra los acumulados al corte y hasta tres notarías con más trámites acumulados. La semana de referencia no limita los totales.', campos: [
    entero('registrados', 'Notarios registrados al cierre'), entero('usuarios', 'Usuarios totales al cierre'), entero('inscripciones', 'Inscripciones acumuladas al corte'), entero('certificaciones', 'Certificaciones acumuladas al corte'),
    { clave: 'listado', etiqueta: 'Top 3 de notarías', tipo: 'tabla', filas: 3, minimo: 0, columnas: [
      { clave: 'numero', etiqueta: 'Número de notaría', tipo: 'entero', maximo: 9999 }, texto('nombre', 'Nombre del notario', 55), entero('tramites', 'Trámites'), texto('ubicacion', 'Ubicación', 30),
    ] },
  ] },
  { id: 'foraneos', nombre: 'Notarios Foráneos', clase: 'manual', nota: 'Registra inscripciones, certificaciones y listados acumulados al corte. Los listados se ordenan de mayor a menor; el total general suma inscripciones y certificaciones.', campos: [
    { clave: 'registrados', etiqueta: 'Notarios registrados al cierre', tipo: 'entero', maximo: 9999 },
    { clave: 'estados', etiqueta: 'Top 5 de estados', tipo: 'tabla', filas: 5, minimo: 0, columnas: [{ ...texto('nombre', 'Estado', 32), opciones: ESTADOS_REPORTES }, entero('cantidad', 'Notarios')] },
    entero('inscripciones', 'Inscripciones acumuladas al corte'), entero('certificaciones', 'Certificaciones acumuladas al corte'), topTramites(6),
  ] },
  { id: 'alertas', nombre: 'Alerta Inmobiliaria', clase: 'manual', nota: 'Captura provisional al cierre del período. El precio se calcula como valor de UMA por número de UMA. Los valores de propiedades se capturan por separado de los pagos del servicio.', campos: [
    { clave: 'uma', etiqueta: 'Valor de UMA (MXN)', tipo: 'decimal', maximo: 999999.99 },
    { clave: 'umas', etiqueta: 'Número de UMA del servicio', tipo: 'decimal', maximo: 1000 },
    entero('activas', 'Alertas activas al cierre'), entero('usuariosActivos', 'Usuarios registrados activos al cierre'),
    entero('inactivas', 'Alertas inactivas al cierre'), entero('usuariosInactivos', 'Usuarios inactivos al cierre'),
    { clave: 'valorActivas', etiqueta: 'Valor de propiedades con alertas activas (MXN)', tipo: 'decimal', maximo: 999999999999.99 },
    { clave: 'valorInactivas', etiqueta: 'Valor de propiedades con alertas inactivas (MXN)', tipo: 'decimal', maximo: 999999999999.99 },
  ] },
  { id: 'vivienda', nombre: 'CONAVI · Programa de Vivienda', clase: 'manual', nota: 'Registra las constancias acumuladas del Programa de Vivienda hasta el corte. El total y el promedio ponderado se calculan con las delegaciones capturadas.', campos: [
    { clave: 'delegaciones', etiqueta: 'Constancias por delegación', tipo: 'tabla', filas: 4, minimo: 0, columnas: [delegacion(27), entero('cantidad', 'Constancias emitidas'), dias('dias', 'Promedio de atención (días)')] },
  ] },
  { id: 'autoridades', nombre: 'Portal Autoridades', clase: 'manual', nota: 'Captura provisional hasta disponer de su API. Usuarios y movimientos acumulados hasta la fecha de corte.', campos: [
    entero('usuarios', 'Usuarios registrados al cierre'), entero('movimientos', 'Movimientos acumulados al corte'),
    { clave: 'instituciones', etiqueta: 'Instituciones (una por renglón)', tipo: 'lista', maximo: 45, filas: 9 },
  ] },
  { id: 'infonavit', nombre: 'Cancelación INFONAVIT', clase: 'manual', nota: 'Captura provisional hasta disponer de su API. Cancelaciones acumuladas del programa hasta la fecha de corte.', campos: [entero('cancelaciones', 'Total de cancelaciones emitidas')] },
  { id: 'pemr', nombre: 'PEMR 2026', clase: 'fijo', nota: 'El presupuesto total se calcula sumando la aportación federal y estatal.', campos: [
    decimal('federal', 'Aportación federal (MXN)'), decimal('estatal', 'Aportación estatal (MXN)'),
    { clave: 'objetivos', etiqueta: 'Objetivos (uno por renglón)', tipo: 'lista', maximo: 110, filas: 3 },
  ] },
  { id: 'cear', nombre: 'Centro Estatal CEAR', clase: 'manual', nota: 'Existencia = PEM 2025; proyección = existencia + PEM 2026. Capacidad y espacio se validan sin prorratear por fechas.', campos: [
    entero('capacidad', 'Capacidad total de libros'),
    { clave: 'pem2025', etiqueta: 'Libros resguardados · PEM 2025', tipo: 'tabla', filas: 2, columnas: libros },
    { clave: 'pem2026', etiqueta: 'Libros proyectados · PEM 2026', tipo: 'tabla', filas: 3, columnas: libros },
    entero('moviles', 'Archiveros móviles'), entero('fijos', 'Archiveros fijos'),
    { clave: 'caracteristicas', etiqueta: 'Características (una por renglón)', tipo: 'lista', maximo: 48, filas: 5 },
  ] },
  { id: 'catastro', nombre: 'Catastro–SIQROO', clase: 'fijo', nota: 'Se conserva el diseño de problemática y beneficios.', campos: [
    texto('descripcion', 'Descripción', 190), texto('tituloIzquierdo', 'Título de problemática', 35),
    { clave: 'puntos', etiqueta: 'Problemática (un punto por renglón)', tipo: 'lista', maximo: 135, filas: 3 },
    texto('tituloDerecho', 'Título de beneficios', 28),
    { clave: 'beneficios', etiqueta: 'Beneficios (uno por renglón)', tipo: 'lista', maximo: 85, filas: 5 },
  ] },
  { id: 'satq', nombre: 'RPPC–SATQ', clase: 'fijo', nota: 'Se conserva el diseño de vinculación y mensaje institucional.', campos: [
    texto('descripcion', 'Descripción', 190), texto('tituloIzquierdo', 'Título de vinculación', 65),
    { clave: 'puntos', etiqueta: 'Puntos de vinculación (uno por renglón)', tipo: 'lista', maximo: 75, filas: 5 },
    texto('mensaje', 'Mensaje institucional', 190),
  ] },
  { id: 'costos', nombre: 'Costos RPPC', clase: 'fijo', nota: 'Importes en pesos, con hasta dos decimales. Hasta nueve trámites por hoja, conservando el diseño.', campos: [
    { clave: 'filas', etiqueta: 'Tarifas', tipo: 'tabla', filas: 9, columnas: [texto('tramite', 'Trámite', 65), texto('concepto', 'Concepto', 125), decimal('costo', 'Costo (MXN)')] },
  ] },
];
export function esReporteManual(id: string): id is ReporteManualId { return FORMULARIOS_CAPTURA.some(f => f.id === id); }

export function esReporteFijo(id: string): boolean { return FORMULARIOS_CAPTURA.some(f => f.id === id && f.clase === 'fijo'); }
