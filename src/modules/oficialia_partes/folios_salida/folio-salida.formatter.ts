/**
 * Formatter: Folio de salida
 * File: src/modules/oficialia_partes/folios_salida/folio-salida.formatter.ts
 *
 * Plantillas heredadas del módulo de Folios de SID (FolioController::generarFolioPorRol),
 * confirmadas vigentes para producción. Puro: no toca la base de datos — recibe
 * los datos ya resueltos y arma el texto. La cabeza de sector y la dependencia
 * son fijas porque PRISMA es, para este módulo, la misma dependencia que SID
 * (SEGOB/DGRPPC): a diferencia de SID, no administra varias dependencias.
 *
 * La abreviatura de oficina YA NO es un mapa fijo en código (ese era el
 * problema que arrastraba SID: una oficina nueva exigía tocar el fuente). Se
 * recibe como parámetro — sale de `catalogo_unidades.abreviatura_folio_salida`
 * (DRPPCOPB, DRPPCBJZ…), ver 2026-11-27_folios_oficios.sql.
 */
import type { RolFormatoEmitible } from './folio-salida.types';

export const CABEZA_SECTOR = 'SEGOB';
export const DEPENDENCIA   = 'DGRPPC';

/** Zona horaria del RPPC: el año y el mes del folio salen de aquí, no del reloj del servidor. */
export const ZONA_HORARIA_FOLIO = 'America/Cancun';

const MESES_ROMANO = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export interface FechaFolio {
  anio:      number;
  mes:       number;
  mesRomano: string;
}

/**
 * Año y mes (en romano) de una fecha, vistos en America/Cancun. Así el folio
 * de las 23:30 del 31 de diciembre sale con ese año aunque el servidor esté
 * en UTC, y el de las 00:05 del 4 de enero de 2027 ya sale con 2027.
 */
export function fechaFolio(fecha: Date = new Date()): FechaFolio {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA_FOLIO, year: 'numeric', month: 'numeric',
  }).formatToParts(fecha);
  const anio = Number(partes.find((p) => p.type === 'year')?.value);
  const mes  = Number(partes.find((p) => p.type === 'month')?.value);
  return { anio, mes, mesRomano: MESES_ROMANO[mes] };
}

/** Mes actual en números romanos, como lo pintan los folios (I..XII). */
export function mesRomanoActual(fecha: Date = new Date()): string {
  return fechaFolio(fecha).mesRomano;
}

/** Los formatos que llevan la abreviatura de oficina. */
export function formatoUsaAbreviatura(rol: RolFormatoEmitible): boolean {
  return rol === 'DIRECTOR_JURIDICO' || rol === 'DELEGACION';
}

export interface DatosFormatoFolio {
  /** Número o, para un ejemplo, el texto que lo sustituye (p. ej. '####'). */
  consecutivo:  number | string;
  anio:         number;
  mesRomano:    string;
  /** catalogo_unidades.abreviatura_folio_salida. Requerida para DIRECTOR_JURIDICO y DELEGACION. */
  abreviatura?: string | null;
}

/**
 * Arma el texto del folio según la plantilla del rol (las mismas de SID):
 *
 *   JURIDICO:           SEGOB/DGRPPC/{####}/{mes}/{año}
 *   DIRECTOR_JURIDICO:  SEGOB/DGRPPC/{abreviatura}/DJ/{####}/{mes}/{año}
 *   RECURSOS_HUMANOS:   SEGOB/DGRPPC/DRH/{####}/{mes}/{año}
 *   DELEGACION:         SEGOB/DGRPPC/{abreviatura}/{####}/{mes}/{año}
 */
export function formatearFolioSalida(rol: RolFormatoEmitible, datos: DatosFormatoFolio): string {
  const consecutivo = typeof datos.consecutivo === 'number'
    ? String(datos.consecutivo).padStart(4, '0')
    : datos.consecutivo;
  const cola = `${consecutivo}/${datos.mesRomano}/${datos.anio}`;

  if (formatoUsaAbreviatura(rol) && !datos.abreviatura) {
    throw new Error(`La abreviatura de oficina es requerida para el formato ${rol}`);
  }

  switch (rol) {
    case 'JURIDICO':
      return `${CABEZA_SECTOR}/${DEPENDENCIA}/${cola}`;
    case 'DIRECTOR_JURIDICO':
      return `${CABEZA_SECTOR}/${DEPENDENCIA}/${datos.abreviatura}/DJ/${cola}`;
    case 'RECURSOS_HUMANOS':
      return `${CABEZA_SECTOR}/${DEPENDENCIA}/DRH/${cola}`;
    case 'DELEGACION':
      return `${CABEZA_SECTOR}/${DEPENDENCIA}/${datos.abreviatura}/${cola}`;
    default: {
      const _exhaustivo: never = rol;
      throw new Error(`Rol de formato no soportado: ${_exhaustivo}`);
    }
  }
}
