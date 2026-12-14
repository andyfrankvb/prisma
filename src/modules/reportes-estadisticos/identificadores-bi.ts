import { createHash } from 'crypto';
import type { FilaBi } from './motor-bi-crudo';

/** No convierte números inseguros ni elimina ceros iniciales de identificadores de texto. */
export function identificarBi(valor: unknown, aceptaNumero = true): { tipo: 'texto' | 'numero' | 'vacio' | 'invalido'; clave?: string } {
  if (valor === null || valor === undefined || (typeof valor === 'string' && !valor.trim())) return { tipo: 'vacio' };
  if (typeof valor === 'string') return { tipo: 'texto', clave: valor.trim() };
  if (aceptaNumero && typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0) return { tipo: 'numero', clave: String(valor) };
  return { tipo: 'invalido' };
}
export interface CalidadIdentificadoresBi {
  alcance: 'fuente' | 'periodo' | 'acumulado'; columna: string; filas: number; textos: number; numericos: number;
  vacios: number; invalidos: number; unicos: number; entidadesRepetidas: number; filasRepetidas: number; entidadesConDatosDistintos: number;
}

/** Conserva claves y huellas, nunca las filas completas de la extracción. */
export function crearRevisionIncrementalBi(columna: string, alcance: CalidadIdentificadoresBi['alcance'], opciones: { compararFilas?: boolean; aceptaNumero?: boolean; mayusculas?: boolean; reservar?: (bytes: number) => void } = {}) {
  const calidad: CalidadIdentificadoresBi = { alcance, columna, filas: 0, textos: 0, numericos: 0, vacios: 0, invalidos: 0, unicos: 0, entidadesRepetidas: 0, filasRepetidas: 0, entidadesConDatosDistintos: 0 };
  const entidades = new Map<string, { firma: string; repetido: boolean; conflicto: boolean }>();
  return {
    calidad,
    agregar(fila: FilaBi): boolean {
      calidad.filas++;
      const id = identificarBi(fila[columna], opciones.aceptaNumero ?? true);
      if (id.tipo === 'vacio') { calidad.vacios++; return false; }
      if (id.tipo === 'invalido') { calidad.invalidos++; return false; }
      if (id.tipo === 'numero') calidad.numericos++; else calidad.textos++;
      const clave = opciones.mayusculas ? id.clave!.toUpperCase() : id.clave!;
      const firma = opciones.compararFilas ? createHash('sha256').update(JSON.stringify(Object.keys(fila).sort().map(k => [k, k === columna ? id.clave : fila[k]]))).digest('hex') : '';
      const anterior = entidades.get(clave);
      if (!anterior) {
        opciones.reservar?.(Buffer.byteLength(clave) + (opciones.compararFilas ? 64 : 0) + 160);
        entidades.set(clave, { firma, repetido: false, conflicto: false }); calidad.unicos++;
        return true;
      }
      calidad.filasRepetidas++;
      if (!anterior.repetido) { anterior.repetido = true; calidad.entidadesRepetidas++; }
      if (anterior.firma !== firma && !anterior.conflicto) { anterior.conflicto = true; calidad.entidadesConDatosDistintos++; }
      return false;
    },
  };
}
/** Sólo devuelve cantidades de calidad; no publica valores de los identificadores. */
export function revisarIdentificadoresBi(filas: FilaBi[], columna: string, alcance: CalidadIdentificadoresBi['alcance']) {
  const calidad: CalidadIdentificadoresBi = { alcance, columna, filas: filas.length, textos: 0, numericos: 0, vacios: 0, invalidos: 0, unicos: 0, entidadesRepetidas: 0, filasRepetidas: 0, entidadesConDatosDistintos: 0 };
  const entidades = new Map<string, { fila: FilaBi; firma: string; repeticiones: number; conflicto: boolean }>();
  for (const fila of filas) {
    const id = identificarBi(fila[columna]);
    if (id.tipo === 'vacio') { calidad.vacios++; continue; }
    if (id.tipo === 'invalido') { calidad.invalidos++; continue; }
    if (id.tipo === 'numero') calidad.numericos++; else calidad.textos++;
    // El orden de las propiedades no cambia la comparación. NCI número 12 y
    // texto "12" representan la misma clave; texto "0012" se conserva distinto.
    const firma = JSON.stringify(Object.keys(fila).sort().map(k => [k, k === columna ? id.clave : fila[k]]));
    const anterior = entidades.get(id.clave!);
    if (!anterior) entidades.set(id.clave!, { fila, firma, repeticiones: 0, conflicto: false });
    else {
      anterior.repeticiones++; calidad.filasRepetidas++;
      if (anterior.firma !== firma) anterior.conflicto = true;
    }
  }
  calidad.unicos = entidades.size;
  for (const e of entidades.values()) {
    if (e.repeticiones) calidad.entidadesRepetidas++;
    if (e.conflicto) calidad.entidadesConDatosDistintos++;
  }
  return { calidad, filasUnicas: [...entidades.values()].map(e => e.fila) };
}

export function exigirIdentificadoresBi(filas: FilaBi[], columna: string, aceptaNumero = true): string[] {
  const ids = filas.map(f => identificarBi(f[columna], aceptaNumero));
  const vacios = ids.filter(id => id.tipo === 'vacio').length, invalidos = ids.filter(id => id.tipo === 'invalido').length;
  if (vacios || invalidos) throw new Error(`${columna}: ${vacios} identificadores vacíos y ${invalidos} inválidos en las filas seleccionadas. El conteo queda pendiente para evitar omisiones.`);
  return ids.map(id => id.clave!);
}
