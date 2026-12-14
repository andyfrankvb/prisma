import { createHash } from 'crypto';
import { AppError } from '../../utils/AppError';
import { crearMotorBi } from './motor-bi';
import type { JsonBi, MotorBi } from './motor-bi';

export interface ColumnaBi { nombreColumna: string; etiquetaUi: string; }
export type FilaBi = Record<string, null | string | number | boolean>;
export interface ExtraccionBi { columnas: ColumnaBi[]; filas: FilaBi[]; paginas: number; huella: string; }
export interface ProcesadorBi<T> { agregar(fila: FilaBi): void; terminar(): T; }
export interface ResumenExtraccionBi<T> { columnas: ColumnaBi[]; filasLeidas: number; paginas: number; huella: string; resultado: T; }
export interface ProgresoExtraccionBi { pasada: 1 | 2; paginas: number; filasLeidas: number; }
export interface LectorBi {
  leer(datasetId: number, signal?: AbortSignal): Promise<ExtraccionBi>;
  resumir?<T>(datasetId: number, crear: (columnas: ColumnaBi[]) => ProcesadorBi<T>, signal?: AbortSignal): Promise<ResumenExtraccionBi<T>>;
}
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const normalizar = (v: string) => v.normalize('NFC').toLowerCase();

/** Resuelve nombres contra metadatos: nunca transforma etiquetas en identificadores SQL. */
export function columnaBi(columnas: ColumnaBi[], nombre: string): ColumnaBi {
  const coincidencias = columnas.filter(c => normalizar(c.nombreColumna) === normalizar(nombre));
  if (coincidencias.length !== 1) throw new AppError(`El esquema del Motor BI no identifica la columna ${nombre}.`, 502);
  return coincidencias[0];
}

function esquemaBi(valor: JsonBi): ColumnaBi[] {
  if (!objeto(valor) || !Array.isArray(valor.columnas) || !valor.columnas.length) throw new AppError('El Motor BI no devolvió un diccionario de columnas válido.', 502);
  const columnas = valor.columnas.map(c => {
    if (!objeto(c) || typeof c.nombreColumna !== 'string' || !c.nombreColumna.trim() || typeof c.etiquetaUi !== 'string' || !c.etiquetaUi.trim()) {
      throw new AppError('El diccionario del Motor BI contiene columnas incompletas.', 502);
    }
    return { nombreColumna: c.nombreColumna, etiquetaUi: c.etiquetaUi };
  });
  for (const clave of ['nombreColumna', 'etiquetaUi'] as const) {
    if (new Set(columnas.map(c => normalizar(c[clave]))).size !== columnas.length) throw new AppError('El diccionario del Motor BI contiene columnas ambiguas.', 502);
  }
  return columnas;
}

/** No publica extracciones truncadas. Dos lecturas iguales detectan cambios; no equivalen a un snapshot del servidor. */
export function crearLectorBi(motor: MotorBi = crearMotorBi(), opciones: { tamanoPagina?: number; maxFilas?: number; maxBytes?: number; esperaMs?: number; progreso?: (p: ProgresoExtraccionBi) => void } = {}): LectorBi {
  const tamano = opciones.tamanoPagina ?? 1000, maxFilas = opciones.maxFilas ?? 50000;
  const maxBytes = opciones.maxBytes ?? 32 * 1024 * 1024, esperaMs = opciones.esperaMs ?? 120000;
  if (![tamano, maxFilas, maxBytes, esperaMs].every(n => Number.isSafeInteger(n) && n > 0) || tamano > 1000) throw new Error('Límites de extracción BI inválidos.');
  let ocupado = false;
  async function extraer<T>(datasetId: number, crear: ((columnas: ColumnaBi[]) => ProcesadorBi<T>) | undefined, signal?: AbortSignal) {
      if (ocupado) throw new AppError('Ya hay una consulta de datos en curso. Inténtalo al terminar.', 429);
      signal?.throwIfAborted(); ocupado = true;
      const controller = new AbortController(), cancelar = () => controller.abort();
      signal?.addEventListener('abort', cancelar, { once: true });
      const timer = setTimeout(cancelar, esperaMs);
      try {
        const columnas = esquemaBi(await motor.esquema(datasetId, controller.signal));
        const principal = datasetId === 34 ? 'fecha_registro' : datasetId === 20 ? 'Folio de la solicitud' : datasetId === 58 ? 'folio_solicitud' : datasetId === 28 ? columnas[0].nombreColumna : 'nci';
        const identificador = columnaBi(columnas, principal);
        // El resto de columnas desempatan filas distintas con el mismo NCI/folio.
        // Filas idénticas se conservan: en dataset 16 podrían ser actos diferentes.
        const orden = [identificador, ...columnas.filter(c => c !== identificador)];
        const sorts = orden.map(c => ({ column: c.nombreColumna, direction: 'ASC' as const }));
        const procesador = crear?.(columnas);
        const limiteFilas = crear ? opciones.maxFilas ?? Number.MAX_SAFE_INTEGER : maxFilas;
        const limiteBytes = crear ? opciones.maxBytes ?? 512 * 1024 * 1024 : maxBytes;
        async function recorrer(primera: boolean) {
          const hash = createHash('sha256'), filas: FilaBi[] = [];
          let offset = 0, bytes = 0, paginas = 0;
          while (true) {
            controller.signal.throwIfAborted();
            const respuesta = await motor.ejecutar({ datasetId, dimensions: [], metrics: [], filters: [], sorts, limit: tamano, offset }, controller.signal);
            controller.signal.throwIfAborted();
            if (!Array.isArray(respuesta) || respuesta.some(f => !objeto(f))) throw new AppError('El Motor BI debe devolver un arreglo de registros crudos.', 502);
            if (respuesta.length > tamano) throw new AppError('El Motor BI no respetó el tamaño de página.', 502);
            paginas++;
            opciones.progreso?.({ pasada: primera ? 1 : 2, paginas, filasLeidas: offset + respuesta.length });
            if (!respuesta.length) break;
            if (offset + respuesta.length > limiteFilas) throw new AppError('La extracción supera el límite de registros. No se calcularon resultados parciales.', 502);
            for (const dato of respuesta as FilaBi[]) {
              for (const c of columnas) {
                const valor = dato[c.etiquetaUi];
                if (!(c.etiquetaUi in dato) || (valor !== null && !['string', 'number', 'boolean'].includes(typeof valor)) || (typeof valor === 'number' && !Number.isFinite(valor))) {
                  throw new AppError('Un registro del Motor BI no coincide con las etiquetas y tipos de su diccionario.', 502);
                }
              }
              const fila = Object.fromEntries(columnas.map(c => [c.etiquetaUi, dato[c.etiquetaUi]])) as FilaBi;
              const texto = JSON.stringify(fila) + '\n'; bytes += Buffer.byteLength(texto);
              if (bytes > limiteBytes) throw new AppError('La extracción supera el límite de tamaño. No se calcularon resultados parciales.', 502);
              hash.update(texto);
              // El tipo y la unicidad del identificador se revisan al calcular
              // cada indicador, sobre sus filas y período, no como fallo HTTP.
              if (primera) { if (procesador) procesador.agregar(fila); else filas.push(fila); }
            }
            // En 16 y 58 pueden existir páginas idénticas legítimas por su
            // granularidad. No se eliminan ni se confunden con un ciclo;
            // el límite total evita recorrer indefinidamente un servidor defectuoso.
            // Se solicita la página vacía incluso después de una página corta:
            // algunos servidores limitan internamente el tamaño solicitado.
            offset += respuesta.length;
          }
          return { filas, filasLeidas: offset, paginas, huella: hash.digest('hex') };
        }
        const primera = await recorrer(true), segunda = await recorrer(false);
        if (primera.huella !== segunda.huella) throw new AppError('Los datos cambiaron durante la extracción. Vuelve a consultar para obtener resultados consistentes.', 409);
        return { columnas, filas: primera.filas, filasLeidas: primera.filasLeidas, paginas: primera.paginas, huella: primera.huella, resultado: procesador?.terminar() };
      } catch (e) {
        if (signal?.aborted) signal.throwIfAborted();
        if (controller.signal.aborted) throw new AppError('Se agotó el tiempo para extraer los datos. No se calcularon resultados parciales.', 504);
        throw e;
      } finally {
        clearTimeout(timer); signal?.removeEventListener('abort', cancelar); ocupado = false;
      }
  }
  return {
    async leer(datasetId, signal) { return extraer(datasetId, undefined, signal); },
    async resumir<T>(datasetId: number, crear: (columnas: ColumnaBi[]) => ProcesadorBi<T>, signal?: AbortSignal) {
      const { columnas, filasLeidas, paginas, huella, resultado } = await extraer(datasetId, crear, signal);
      return { columnas, filasLeidas, paginas, huella, resultado: resultado as T };
    },
  };
}
