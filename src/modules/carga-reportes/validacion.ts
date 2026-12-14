import { AppError } from '../../utils/AppError';
import { hoyCancun, validarPeriodo } from '../reportes-estadisticos/periodo';
import { medirTexto } from '../reportes-estadisticos/diseno';
import { resolverOpcion } from './opciones';
import { esReporteFijo, FORMULARIOS_CAPTURA } from './formularios';
import type { CapturaReporte, CapturaValidada, ColumnaCaptura, FilaCaptura, GuardarCaptura, ReporteManualId } from './types';

const fallo = (mensaje: string): never => { throw new AppError(mensaje, 400); };
function texto(valor: string, etiqueta: string, maximo: number): string {
  if (typeof valor !== 'string' || !valor.trim() || valor.trim().length > maximo || /[\x00-\x1f\x7f]/.test(valor.trim())) fallo(`${etiqueta}: escribe entre 1 y ${maximo} caracteres.`);
  const limpio = valor.trim();
  // Las fuentes del PDF cubren español/WinAnsi; evitar pérdida de caracteres al exportar.
  if (/[^\u0020-\u00ff\u2013\u2014\u2018\u2019\u201c\u201d\u2022\u20ac]/.test(limpio)) fallo(`${etiqueta}: utiliza texto en español sin emojis ni símbolos no compatibles con PDF.`);
  return limpio;
}
function numero(valor: string, columna: ColumnaCaptura): number {
  const v = texto(valor, columna.etiqueta, 24);
  if (!(columna.tipo === 'entero' ? /^\d+$/ : /^\d+(?:\.\d{1,2})?$/).test(v)) fallo(`${columna.etiqueta}: escribe un número sin comas ni signo de pesos${columna.tipo === 'decimal' ? ', con hasta dos decimales' : ' entero'}.`);
  const n = Number(v);
  if (!Number.isFinite(n) || n > columna.maximo) fallo(`${columna.etiqueta}: supera el máximo permitido (${columna.maximo}).`);
  return n;
}
function claves(obj: object, permitidas: string[], etiqueta: string) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || Object.keys(obj).length !== permitidas.length || Object.keys(obj).some(k => !permitidas.includes(k))) fallo(`${etiqueta}: los campos no corresponden al formulario.`);
}
function lineas(valor: string, ancho: number, tamano: number, negrita = false): number {
  let n = 1, actual = '';
  for (const palabra of valor.split(/\s+/)) {
    if (medirTexto(palabra, tamano, negrita) > ancho) fallo('El texto contiene una palabra demasiado larga para el diseño.');
    if (actual && medirTexto(`${actual} ${palabra}`, tamano, negrita) > ancho) { n++; actual = palabra; }
    else actual += (actual ? ' ' : '') + palabra;
  }
  return n;
}
export function validarCaptura(id: ReporteManualId, body: GuardarCaptura, hoy = hoyCancun()): CapturaValidada {
  claves(body, ['periodo', 'fuente', 'observaciones', 'baseVersion', 'captura', ...(body?.baseFija !== undefined ? ['baseFija'] : [])], 'Solicitud');
  claves(body.periodo, ['desde', 'hasta'], 'Período');
  const error = validarPeriodo(body.periodo, hoy);
  if (error) fallo('Período: ' + error);
  if (!Number.isSafeInteger(body.baseVersion) || body.baseVersion < 0) fallo('Actualiza el historial antes de guardar.');
  if (body.baseFija !== undefined) {
    claves(body.baseFija, ['periodo', 'version'], 'Referencia de datos fijos');
    claves(body.baseFija.periodo, ['desde', 'hasta'], 'Período de referencia');
    if (!esReporteFijo(id) || validarPeriodo(body.baseFija.periodo, hoy) || body.baseFija.periodo.desde > body.periodo.desde || !Number.isSafeInteger(body.baseFija.version) || body.baseFija.version < 1) fallo('La referencia de datos fijos no es válida.');
  }
  const fuente = texto(body.fuente, 'Fuente o persona que proporcionó el dato', 200);
  if (typeof body.observaciones !== 'string' || body.observaciones.length > 500 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(body.observaciones)) fallo('Observaciones: máximo 500 caracteres.');
  const formulario = FORMULARIOS_CAPTURA.find(f => f.id === id);
  if (!formulario) fallo('Este reporte no tiene captura manual.');
  const usuariosRevisados = body.captura?.usuariosRevisados !== undefined;
  if (usuariosRevisados && (id !== 'ciudadano' || body.captura.usuariosRevisados !== 'si')) fallo('La marca de usuarios revisados no es válida.');
  claves(body.captura, [...formulario.campos.map(c => c.clave), ...(usuariosRevisados ? ['usuariosRevisados'] : [])], 'Captura');
  // Se acepta la marca de versiones anteriores por compatibilidad; toda cifra capturada es ahora autoritativa.
  const captura: CapturaReporte = {};
  const escalares: Record<string, string | number> = {};
  const listas: Record<string, string[]> = {};
  const tablas: Record<string, Record<string, string | number>[]> = {};
  const convertir = (col: ColumnaCaptura, v: string): string | number => {
    if (col.tipo !== 'texto') return numero(v, col);
    const limpio = texto(v, col.etiqueta, col.maximo);
    if (!col.opciones) return limpio;
    const opcion = resolverOpcion(limpio, col.opciones);
    if (!opcion) fallo(`${col.etiqueta}: selecciona una opción del catálogo.`);
    return opcion;
  };
  for (const campo of formulario.campos) {
    const v = body.captura[campo.clave];
    if (campo.tipo === 'lista') {
      if (typeof v !== 'string' || v.length > (campo.maximo + 2) * campo.filas) fallo(`${campo.etiqueta}: texto inválido.`);
      const filas = (v as string).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      if (!filas.length || filas.length > campo.filas) fallo(`${campo.etiqueta}: de 1 a ${campo.filas} renglones.`);
      listas[campo.clave] = filas.map(s => texto(s, campo.etiqueta, campo.maximo));
      captura[campo.clave] = listas[campo.clave].join('\n');
    } else if (campo.tipo === 'tabla') {
      if (!Array.isArray(v) || v.length < (campo.minimo ?? 1) || v.length > campo.filas) fallo(`${campo.etiqueta}: de ${campo.minimo ?? 1} a ${campo.filas} filas.`);
      const guardadas: FilaCaptura[] = [];
      tablas[campo.clave] = (v as FilaCaptura[]).map(fila => {
        claves(fila, campo.columnas.map(c => c.clave), campo.etiqueta);
        const guardada: FilaCaptura = {}, datos: Record<string, string | number> = {};
        campo.columnas.forEach(col => { datos[col.clave] = convertir(col, fila[col.clave]); guardada[col.clave] = String(datos[col.clave]); });
        guardadas.push(guardada); return datos;
      });
      captura[campo.clave] = guardadas;
    } else { escalares[campo.clave] = convertir(campo, v as string); captura[campo.clave] = String(escalares[campo.clave]); }
  }
  const s = (k: string) => escalares[k] as string, n = (k: string) => escalares[k] as number;
  const cantidades = (k: string) => (tablas[k] || []).map(f => ({ nombre: f.nombre as string, cantidad: f.cantidad as number }));
  const desc = <T extends { cantidad: number }>(filas: T[]) => filas.slice().sort((a, b) => b.cantidad - a.cantidad);
  const numeroVisible = (v: number) => v.toLocaleString('es-MX');
  const cabe = (contenido: string, ancho: number, tamano: number, etiqueta: string, negrita = true) => {
    if (medirTexto(contenido, tamano, negrita) > ancho) fallo(`${etiqueta}: el valor excede el espacio del diseño.`);
  };
  const sinDuplicados = (nombres: string[], etiqueta: string) => {
    const claves = nombres.map(v => v.normalize('NFC').toLocaleLowerCase('es-MX'));
    if (new Set(claves).size !== claves.length) fallo(`${etiqueta}: hay filas repetidas.`);
  };
  const tramites = (ancho: number) => {
    const filas = desc(cantidades('tramites'));
    sinDuplicados(filas.map(f => f.nombre), 'Top de trámites');
    filas.forEach(f => {
      cabe(f.nombre, ancho * .62 - 55, 14, 'Nombre del trámite', false);
      cabe(numeroVisible(f.cantidad), ancho * .14 - 5, 21, 'Cantidad del trámite');
    });
    return filas;
  };
  const base = { reporte: id, periodo: { ...body.periodo }, fuente, observaciones: body.observaciones.trim(), baseVersion: body.baseVersion, captura, ...(body.baseFija ? { baseFija: body.baseFija } : {}) };
  switch (id) {
    case 'ciudadano': {
      if (n('firmados') > n('solicitudes')) fallo('Los trámites firmados no pueden superar el total de trámites del período.');
      if (n('solicitudes') > 0 && !cantidades('tramites').some(f => f.cantidad > 0)) fallo('Captura el Top de trámites cuando el total del período es mayor que cero.');
      return { ...base, reporte: id, datos: { consultas: n('consultas'), usuarios: n('usuarios'), solicitudes: n('solicitudes'), firmados: n('firmados'), tramites: tramites(757) } };
    }
    case 'portal-notarios': {
      if (n('firmados') > n('solicitudes')) fallo('Los trámites firmados no pueden superar el total de trámites del período.');
      if (n('solicitudes') > 0 && !cantidades('tramites').some(f => f.cantidad > 0)) fallo('Captura el Top de trámites cuando el total del período es mayor que cero.');
      if (n('registrados') > n('universo')) fallo('Los notarios registrados no pueden superar el universo total de notarios.');
      cabe(`${n('diasAtencion')} DÍAS`, 227, 36, 'Promedio de atención');
      return { ...base, reporte: id, datos: { consultas: n('consultas'), registrados: n('registrados'), universo: n('universo'), diasAtencion: n('diasAtencion'), solicitudes: n('solicitudes'), firmados: n('firmados'), tramites: tramites(664) } };
    }
    case 'notarios': {
      ['registrados', 'usuarios', 'inscripciones', 'certificaciones'].forEach(k => cabe(numeroVisible(n(k)), 150, 36, k));
      const listado = tablas.listado.map(f => ({ numero: f.numero as number, nombre: f.nombre as string, tramites: f.tramites as number, ubicacion: f.ubicacion as string })).sort((a, b) => b.tramites - a.tramites);
      sinDuplicados(listado.map(f => String(f.numero)), 'Top de notarías');
      if (n('inscripciones') + n('certificaciones') > 0 && !listado.some(f => f.tramites > 0)) fallo('Captura el Top de notarías cuando hubo movimientos.');
      listado.forEach(f => { cabe(f.nombre, 480, 16, 'Nombre del notario', false); cabe(f.ubicacion, 180, 12, 'Ubicación', false); cabe(numeroVisible(f.tramites), 110, 25, 'Trámites de la notaría'); });
      return { ...base, reporte: id, datos: { registrados: n('registrados'), usuarios: n('usuarios'), inscripciones: n('inscripciones'), certificaciones: n('certificaciones'), listado } };
    }
    case 'foraneos': {
      const estados = desc(cantidades('estados'));
      sinDuplicados(estados.map(f => f.nombre), 'Top de estados');
      if (n('registrados') > 0 && !estados.some(f => f.cantidad > 0)) fallo('Captura el Top de estados cuando existen notarios registrados.');
      if (n('inscripciones') + n('certificaciones') > 0 && !cantidades('tramites').some(f => f.cantidad > 0)) fallo('Captura el Top de trámites cuando hubo movimientos.');
      estados.forEach((f, i) => {
        if (f.cantidad > n('registrados')) fallo('Los notarios de un estado no pueden superar los notarios registrados.');
        const disponible = 178 - medirTexto(String(f.cantidad), 21, true) - 10;
        cabe(`${i + 1}. ${f.nombre}`, disponible, 12, 'Nombre del estado', false);
      });
      cabe(numeroVisible(n('inscripciones')), 168, 37, 'Inscripciones'); cabe(numeroVisible(n('certificaciones')), 168, 37, 'Certificaciones');
      return { ...base, reporte: id, datos: { registrados: n('registrados'), estados, tramites: tramites(588), inscripciones: n('inscripciones'), certificaciones: n('certificaciones') } };
    }
    case 'alertas': {
      const precio = Math.round(n('uma') * n('umas') * 100) / 100;
      const dinero = (v: number) => '$' + v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      cabe(`${dinero(n('uma'))} | ${n('umas')} UMA = ${dinero(precio)} MXN`, 950, 29, 'Precio en UMA');
      ['activas', 'usuariosActivos', 'inactivas', 'usuariosInactivos'].forEach(k => cabe(String(n(k)), 151, 43, k));
      ['valorActivas', 'valorInactivas'].forEach(k => cabe(dinero(n(k)), 448, 33, 'Valor de propiedades'));
      return { ...base, reporte: id, datos: { uma: n('uma'), umas: n('umas'), precio, activas: n('activas'), usuariosActivos: n('usuariosActivos'), inactivas: n('inactivas'), usuariosInactivos: n('usuariosInactivos'), valorActivas: n('valorActivas'), valorInactivas: n('valorInactivas') } };
    }
    case 'vivienda': {
      const delegaciones = tablas.delegaciones.map(f => ({ nombre: f.nombre as string, cantidad: f.cantidad as number, dias: f.dias as number }));
      sinDuplicados(delegaciones.map(f => f.nombre), 'Delegaciones');
      delegaciones.forEach((f, i) => { cabe(`${i + 1}. ${f.nombre}`, 280, 21, 'Delegación', false); cabe(numeroVisible(f.cantidad), 110, 27, 'Constancias emitidas'); cabe(`${f.dias} días`, 140, 23, 'Tiempo de atención', false); });
      const total = delegaciones.reduce((a, f) => a + f.cantidad, 0);
      const diasAtencion = total ? Math.round(delegaciones.reduce((a, f) => a + f.cantidad * f.dias, 0) * 100 / total) / 100 : 0;
      cabe(numeroVisible(total), 252, 43, 'Total de constancias'); cabe(`${diasAtencion} DÍAS`, 252, 37, 'Promedio ponderado');
      return { ...base, reporte: id, datos: { delegaciones, total, diasAtencion } };
    }

    case 'autoridades': {
      if (listas.instituciones.some((s, i) => medirTexto(`${i + 1}. ${s}`, i > 6 ? 14 : 20, false) > 390)) fallo('Un nombre de institución excede el espacio del diseño. Reduce el texto.');
      return { ...base, reporte: id, datos: { usuarios: n('usuarios'), movimientos: n('movimientos'), instituciones: listas.instituciones } };
    }
    case 'infonavit': return { ...base, reporte: id, datos: { cancelaciones: n('cancelaciones') } };

    case 'pemr': {
      if (listas.objetivos.reduce((a, p) => a + lineas(p, 358, 19) * 25.65 + 15, 0) > 173) fallo('Los objetivos ocupan demasiado espacio en la hoja; reduce el texto.');
      if ([n('federal'), n('estatal')].some(v => medirTexto('$' + v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), 36, true) > 370)) fallo('El importe excede el espacio del diseño.');
      return { ...base, reporte: id, datos: { federal: n('federal'), estatal: n('estatal'), presupuesto: Math.round(n('federal') * 100 + n('estatal') * 100) / 100, objetivos: listas.objetivos } };
    }
    case 'cear': {
      const filas = (k: string) => tablas[k].map(f => ({ nombre: f.nombre as string, cantidad: f.cantidad as number }));
      const pem2025 = filas('pem2025'), pem2026 = filas('pem2026');
      if (n('capacidad') > 99999) fallo('La capacidad del CEAR supera el espacio de las tarjetas (99,999).');
      if ([...pem2025, ...pem2026].some(f => medirTexto('• Libros ' + f.nombre, 19, false) > 300)) fallo('El nombre de una delegación excede el espacio del diseño.');
      const resguardados = pem2025.reduce((a, f) => a + f.cantidad, 0), proyectados = resguardados + pem2026.reduce((a, f) => a + f.cantidad, 0);
      if (proyectados > n('capacidad')) fallo('Los libros proyectados superan la capacidad del CEAR. Revisa la captura.');
      if (listas.caracteristicas.slice(0, 3).reduce((a, p) => a + lineas(p, 330, 16) * 21.6 + 10, 0) > 140 || listas.caracteristicas.slice(3).reduce((a, p) => a + lineas(p, 303, 16) * 21.6 + 10, 0) > 140) fallo('Las características exceden el espacio de la columna. Reduce el texto.');
      if (n('moviles') + n('fijos') > 999) fallo('El total de archiveros no cabe en el diseño.');
      return { ...base, reporte: id, datos: { capacidad: n('capacidad'), pem2025, pem2026, resguardados, proyectados, disponible: n('capacidad') - resguardados,
        disponibleProyectado: n('capacidad') - proyectados, moviles: n('moviles'), fijos: n('fijos'), archiveros: n('moviles') + n('fijos'), caracteristicas: listas.caracteristicas } };
    }
    case 'catastro': case 'satq': {
      if (lineas(s('descripcion'), 925, 22) > 3) fallo('Reduce la descripción a tres líneas del diseño.');
      const alturaTitulo = lineas(s('tituloIzquierdo'), 452, 24, true) * 32.4;
      const alturaLista = listas.puntos.reduce((a, p) => a + lineas(p, 420, 21) * 28.35 + 18, 0);
      if (alturaTitulo + alturaLista > (id === 'catastro' ? 347 : 313)) fallo('Los puntos de vinculación exceden el espacio de la columna. Reduce el texto.');
      if (id === 'catastro' && medirTexto(s('tituloDerecho'), 25, true) > 430) fallo('Reduce el título de beneficios para conservar el diseño.');
      if (id === 'catastro' && listas.beneficios.reduce((a, p) => a + lineas(p, 410, 21) * 28.35 + 18, 0) > 319) fallo('Los beneficios exceden el espacio de la columna. Reduce el texto.');
      if (id === 'satq' && lineas(s('mensaje'), 406, 24) > 6) fallo('El mensaje excede seis líneas del diseño.');
      return { ...base, reporte: id, datos: { descripcion: s('descripcion'), tituloIzquierdo: s('tituloIzquierdo'), puntos: listas.puntos,
        ...(id === 'catastro' ? { tituloDerecho: s('tituloDerecho'), beneficios: listas.beneficios } : { mensaje: s('mensaje') }) } };
    }
    case 'costos': {
      const filas = tablas.filas.map(f => ({ tramite: f.tramite as string, concepto: f.concepto as string, costo: f.costo as number }));
      if (filas.some(f => lineas(f.tramite, 356, 21, true) > 3 || lineas(f.concepto, 380, 20) > 3 || medirTexto('$' + f.costo.toLocaleString('es-MX', { minimumFractionDigits: 2 }), 29, true) > 180)) fallo('Una tarifa ocupa demasiado espacio en el diseño. Reduce el texto o revisa el importe.');
      return { ...base, reporte: id, datos: { filas } };
    }
  }
}
