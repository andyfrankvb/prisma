import { AppError } from '../../utils/AppError';
import { DATASETS_REPORTES } from './motor-bi';
import { columnaBi, crearLectorBi } from './motor-bi-crudo';
import { hoyCancun, validarPeriodo } from './periodo';
import { CATALOGO_REPORTES } from './catalogo';
import type { ExtraccionBi, FilaBi, LectorBi } from './motor-bi-crudo';
import type { PeriodoReporte } from './types';
import { exigirIdentificadoresBi, revisarIdentificadoresBi } from './identificadores-bi';
import type { CalidadIdentificadoresBi } from './identificadores-bi';
import { crearResumenBi } from './resumen-bi';

export type ReporteBiId = keyof typeof DATASETS_REPORTES;
export interface MetricaOrigenBi { clave: string; etiqueta: string; valor: number | null; criterio: string; pendiente?: string; }
export interface ResultadoOrigenBi {
  reporte: ReporteBiId; periodo: PeriodoReporte; datasetId: number; consultadoEn: string;
  filasLeidas: number; paginas: number; huella: string; metricas: MetricaOrigenBi[]; pendientes: string[]; advertencias: string[];
  calidadIdentificadores?: CalidadIdentificadoresBi[];
  ventanaDatos: { tipo: 'acumulado'; desde?: string; hasta: string };
  valoresCaptura?: { campo: string; valor: string }[];
}
export interface ServicioOrigenBi { consultar(id: string, periodo: PeriodoReporte, signal?: AbortSignal): Promise<ResultadoOrigenBi>; }
export function esReporteBi(id: string): id is ReporteBiId { return Object.prototype.hasOwnProperty.call(DATASETS_REPORTES, id); }

/** Día local sin Date.parse: timestamp without time zone no es un instante UTC. */
function diaLocal(valor: unknown): string {
  if (typeof valor !== 'string') throw new Error('Hay fechas vacías o con tipo inesperado; falta confirmar a qué período corresponden.');
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,7})?)?$/.exec(valor);
  if (!m) throw new Error('La fuente devolvió fechas con zona horaria o formato no confirmado. Se necesita validar su interpretación antes de contar.');
  const fecha = new Date(m[1] + 'T00:00:00.000Z');
  if (Number.isNaN(fecha.valueOf()) || fecha.toISOString().slice(0, 10) !== m[1] || (m[2] && (+m[2] > 23 || +m[3] > 59 || +m[4] > 59))) {
    throw new Error('La fuente contiene fechas inválidas.');
  }
  return m[1];
}

/** Función pura: sólo publica cantidades y criterios, nunca perfiles, CURP o folios. */
export function calcularOrigenBi(id: ReporteBiId, periodo: PeriodoReporte, origen: ExtraccionBi): Pick<ResultadoOrigenBi, 'metricas' | 'pendientes' | 'advertencias' | 'calidadIdentificadores' | 'ventanaDatos'> {
  const metricas: MetricaOrigenBi[] = [], pendientes: string[] = [];
  const calidadIdentificadores: CalidadIdentificadoresBi[] = [];
  const inicio = CATALOGO_REPORTES.find(r => r.id === id)?.inicioAcumulado;
  const ventanaDatos = { tipo: 'acumulado' as const, ...(inicio ? { desde: inicio } : {}), hasta: periodo.hasta };
  const advertencias = [
    'Resultados para revisión: no sustituyen automáticamente los indicadores del reporte ni modifican capturas guardadas.',
    'La extracción se comprobó con dos lecturas iguales. El servidor aún no ofrece una instantánea que garantice consistencia frente a cambios concurrentes.',
    'Las fechas se interpretan como hora local de Quintana Roo. Las marcas con Z o desfase quedan pendientes de validación.',
  ];
  const obtener = (fila: FilaBi, columna: string) => fila[columnaBi(origen.columnas, columna).etiquetaUi];
  const seleccionar = (columna: string) => {
    // Validar la columna incluso cuando el arreglo está vacío.
    columnaBi(origen.columnas, columna);
    // El rango semanal identifica la edición. Sólo el corte limita el acumulado;
    // el inicio del servicio se aplica cuando está confirmado en el catálogo.
    return origen.filas.filter(f => { const dia = diaLocal(obtener(f, columna)); return dia <= periodo.hasta && (!inicio || dia >= inicio); });
  };
  const unicos = (filas: FilaBi[], columna: string) => {
    const etiqueta = columnaBi(origen.columnas, columna).etiquetaUi;
    const ids = exigirIdentificadoresBi(filas, etiqueta, columna !== 'curp');
    return new Set(columna === 'curp' ? ids.map(v => v.toUpperCase()) : ids).size;
  };
  const revisar = (columna: string, fecha: string) => {
    // El diagnóstico de toda la fuente explica si el problema queda fuera del
    // período. Una fecha ambigua deja la revisión del período pendiente en las métricas.
    try {
      const etiqueta = columnaBi(origen.columnas, columna).etiquetaUi;
      calidadIdentificadores.push(revisarIdentificadoresBi(origen.filas, etiqueta, 'fuente').calidad);
      calidadIdentificadores.push(revisarIdentificadoresBi(seleccionar(fecha), etiqueta, 'acumulado').calidad);
    } catch { /* Las métricas muestran el motivo preciso de esquema o fechas. */ }
  };
  const calcular = (clave: string, etiqueta: string, criterio: string, operacion: () => number) => {
    try {
      const valor = operacion();
      if (!Number.isSafeInteger(valor) || valor < 0) throw new Error('El resultado excede el rango admitido para conteos.');
      metricas.push({ clave, etiqueta, criterio, valor });
    } catch (e) {
      // Los errores contienen nombres de columnas y reglas, nunca valores de registros.
      metricas.push({ clave, etiqueta, criterio, valor: null, pendiente: e instanceof Error ? e.message : 'Datos insuficientes para este cálculo.' });
    }
  };
  if (id === 'ciudadano') {
    calcular('usuariosAlCorte', 'Usuarios registrados en total al corte', 'Un registro por perfil, desde el 14 de marzo de 2025 hasta la fecha de corte. La semana de referencia no recorta este total.', () => seleccionar('fecha_registro').length);
    pendientes.push('Faltan las fuentes de consultas, trámites, firmas y Top 5 acumulados al mismo corte.');
  } else if (id === 'portal-notarios') {
    revisar('Folio de la solicitud', 'Fecha de solicitud');
    calcular('solicitudesAlCorte', 'Solicitudes registradas acumuladas al corte', 'Folios únicos de la fuente por Fecha de solicitud hasta el corte; incluye semanas anteriores. No implica actos ni solicitudes firmadas.', () => unicos(seleccionar('Fecha de solicitud'), 'Folio de la solicitud'));
    pendientes.push('Confirmar si el indicador de trámites del reporte cuenta solicitudes o actos.', 'Faltan consultas, padrón y universo de notarios, clasificación de trámites y reglas de firma y atención. La fecha de validación no se equipara a firma.');
  } else if (id === 'notarios' || id === 'vivienda') {
    calcular('actosTerminados', 'Actos terminados en SIQROO acumulados al corte', 'Una fila de la fuente representa un acto. Se incluye toda Fecha Firma hasta el corte y se conservan filas idénticas.', () => seleccionar('fecha_firma').length);
    calcular('solicitudesTerminadas', 'Solicitudes con actos terminados acumuladas al corte', 'NCI distintos entre todos los actos de la fuente con Fecha Firma hasta el corte.', () => unicos(seleccionar('fecha_firma'), 'nci'));
    pendientes.push('Estos conteos abarcan la fuente SIQROO; falta confirmar los filtros oficiales de notarios o CONAVI para atribuirlos al reporte.', 'Faltan las reglas para clasificar inscripciones y certificaciones y para calcular la atención por solicitud, sin ponderarla por cantidad de actos.');
    if (id === 'notarios') pendientes.push('Falta el padrón de notarios y usuarios y la ubicación oficial para el listado de notarías.');
  } else if (id === 'foraneos') {
    revisar('nci', 'fcingreso');
    calcular('solicitudesIngresadas', 'Solicitudes de la fuente actual acumuladas al corte', 'NCI distintos de la fuente con Fecha de Ingreso hasta el corte, incluidas semanas anteriores. La fuente contiene solicitudes activas.', () => unicos(seleccionar('fcingreso'), 'nci'));
    calcular('actosAsociados', 'Actos asociados acumulados al corte', 'Suma de Total Por Actos por NCI de solicitudes ingresadas hasta el corte. Las copias idénticas se cuentan una vez; no equivale a actos terminados.', () => {
      columnaBi(origen.columnas, 'total_por_actos');
      const seleccion = seleccionar('fcingreso'), etiqueta = columnaBi(origen.columnas, 'nci').etiquetaUi;
      exigirIdentificadoresBi(seleccion, etiqueta);
      const revision = revisarIdentificadoresBi(seleccion, etiqueta, 'acumulado');
      if (revision.calidad.entidadesConDatosDistintos) throw new Error(`${revision.calidad.entidadesConDatosDistintos} NCI repetidos tienen datos diferentes. La suma de actos queda pendiente hasta confirmar su granularidad.`);
      return revision.filasUnicas.reduce((suma, f) => {
        const valor = obtener(f, 'total_por_actos');
        if (!((typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0) || (typeof valor === 'string' && /^\d+$/.test(valor)))) throw new Error('Total Por Actos contiene cantidades vacías o inválidas.');
        const numero = Number(valor);
        if (!Number.isSafeInteger(numero) || !Number.isSafeInteger(suma + numero)) throw new Error('Total Por Actos excede el rango de conteo admitido.');
        return suma + numero;
      }, 0);
    });
    pendientes.push('Falta el detalle de una fila por acto para el Top 6 y su clasificación. No se distribuye Total Por Actos entre textos separados por pleca.', 'Falta el padrón con estado de origen y la regla de solicitudes activas para reproducir el histórico.');
  } else {
    calcular('inscripcionesAlCorte', 'Folios de inscripción únicos con solicitud al corte', 'Folios Solicitud distintos en el dataset 58 por Fecha Solicitud. Se eliminan repeticiones originadas por líneas y conceptos.', () => unicos(seleccionar('fecha_solicitud'), 'folio_solicitud'));
    calcular('usuariosAlCorte', 'Usuarios de las inscripciones al corte', 'Personas distintas entre inscripciones con solicitud hasta el cierre. Esta fuente contiene cruces de pagos; requiere un identificador de usuario para evitar repetirlo por cada concepto.', () => unicos(seleccionar('fecha_solicitud'), 'curp'));
    pendientes.push('Faltan reglas de vigencia y su histórico para separar alertas y usuarios activos e inactivos al cierre.', 'Monto es un pago de derechos: no se utiliza como valor del inmueble ni se suma mientras falten identificadores de líneas y conceptos.', 'El valor de UMA y las tarifas del servicio conservan su captura hasta disponer de una fuente oficial.');
  }
  return { metricas, pendientes, advertencias, ventanaDatos, ...(calidadIdentificadores.length ? { calidadIdentificadores } : {}) };
}

export function crearServicioOrigenBi(lector: LectorBi = crearLectorBi(), hoy = hoyCancun): ServicioOrigenBi {
  const completarContrato = (r: ResultadoOrigenBi): ResultadoOrigenBi => {
    const usuarios = r.reporte === 'ciudadano' ? r.metricas.find(m => m.clave === 'usuariosAlCorte')?.valor : null;
    return { ...r, valoresCaptura: typeof usuarios === 'number' && Number.isSafeInteger(usuarios) && usuarios >= 0 ? [{ campo: 'usuarios', valor: String(usuarios) }] : [] };
  };
  return {
    async consultar(id, periodo, signal) {
      if (!esReporteBi(id)) throw new AppError('Este reporte no tiene una fuente BI asignada.', 404);
      const error = validarPeriodo(periodo, hoy());
      if (error) throw new AppError(error, 400);
      const datasetId = DATASETS_REPORTES[id];
      if (lector.resumir) {
        const origen = await lector.resumir(datasetId, columnas => crearResumenBi(id, periodo, columnas,
          calcularOrigenBi(id, periodo, { columnas, filas: [], paginas: 0, huella: '' }), diaLocal), signal);
        signal?.throwIfAborted();
        return completarContrato({ reporte: id, periodo: { ...periodo }, datasetId, consultadoEn: new Date().toISOString(), filasLeidas: origen.filasLeidas,
          paginas: origen.paginas, huella: origen.huella, ...origen.resultado });
      }
      const origen = await lector.leer(datasetId, signal);
      signal?.throwIfAborted();
      return completarContrato({ reporte: id, periodo: { ...periodo }, datasetId, consultadoEn: new Date().toISOString(), filasLeidas: origen.filas.length,
        paginas: origen.paginas, huella: origen.huella, ...calcularOrigenBi(id, periodo, origen) });
    },
  };
}

/** Indicador confirmado para el reporte; no depende de CURP, correo ni captura manual. */
export async function leerUsuariosCiudadano(origen: ServicioOrigenBi, periodo: PeriodoReporte, signal?: AbortSignal): Promise<number> {
  const r = await origen.consultar('ciudadano', periodo, signal);
  signal?.throwIfAborted();
  const inicio = CATALOGO_REPORTES.find(d => d.id === 'ciudadano')!.inicioAcumulado;
  if (r.reporte !== 'ciudadano' || r.periodo.desde !== periodo.desde || r.periodo.hasta !== periodo.hasta || r.ventanaDatos?.desde !== inicio || r.ventanaDatos.hasta !== periodo.hasta) {
    throw new AppError('La fuente de usuarios devolvió otro corte o inicio del portal.', 502);
  }
  const m = r.metricas.find(m => m.clave === 'usuariosAlCorte');
  if (!m || m.valor === null || !Number.isSafeInteger(m.valor) || m.valor < 0) throw new AppError('No se pudo calcular el total acumulado de usuarios. ' + (m?.pendiente || 'La fuente no entregó el indicador.'), 502);
  return m.valor;
}
