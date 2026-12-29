/**
 * Reglas: Folios de Oficios
 * File: src/modules/folios_oficios/folios-oficios.reglas.ts
 *
 * Las de SID (FolioController::generarFolioPorRol, obtenerAbreviadoOficina e
 * index1), sin base de datos. El formato y lo que cada quien ve salen de su rol
 * de SID; el rol de PRISMA no interviene, salvo SUPERADMIN, que ve todo.
 *
 * Quien no tuvo cuenta en SID vive solo en PRISMA: ve los suyos y genera con el
 * formato de su unidad.
 *
 * El formato que un administrador elija en PRISMA manda sobre todo lo anterior:
 * también deja generar a quien SID no se lo permite por su rol o se lo quitó.
 */
import { AppError } from '../../utils/AppError';
import type { AlcanceFolios, CuentaFoliosSid, FormatoFolio } from './folios-oficios.types';

const ZONA = 'America/Cancun';
const MAX_TEXTO = 255;
const MESES_ROMANO = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

const ROL_ADMINISTRADOR   = 1;
const ROL_ASESOR_JURIDICO = 15;

/** Rol de SID → formato. Los que no están no pueden generar (403 en SID). */
const FORMATO_POR_ROL: Readonly<Record<number, FormatoFolio>> = {
  1:  'JURIDICO',          // Administrador
  5:  'JURIDICO',          // Jurídico
  11: 'JURIDICO',          // Mesa de control
  15: 'JURIDICO',          // Asesor Jurídico
  8:  'DIRECTOR_JURIDICO',
  13: 'RECURSOS_HUMANOS',
  9:  'DELEGACION',
  14: 'DELEGACION',
};

/**
 * Abreviatura por oficina de SID. SID solo tenía las de Othón P. Blanco y Benito
 * Juárez; las de Playa del Carmen y Cozumel se definieron el 29/12/2026. Una
 * oficina que no esté aquí no puede usar los formatos que la llevan.
 */
const ABREVIATURA_POR_OFICINA: Readonly<Record<number, string>> = {
  1: 'DRPPCOPB', // Othón P. Blanco
  2: 'DRPPCPDC', // Solidaridad (Playa del Carmen)
  3: 'DRPPCBJZ', // Benito Juárez
  4: 'DRPPCCZ',  // Cozumel
};

export function formatoDe(rolId: number | null): FormatoFolio | null {
  return rolId === null ? null : FORMATO_POR_ROL[rolId] ?? null;
}

/** Formato que corresponde a una unidad de PRISMA: el de delegación o el general. */
export function formatoPorUnidad(tipoUnidad: string | null): FormatoFolio | null {
  if (tipoUnidad === null) return null;
  return tipoUnidad === 'DELEGACION' ? 'DELEGACION' : 'JURIDICO';
}

/** Formato con el que genera esta persona, o null si no puede. */
export function formatoDeCuenta(cuenta: CuentaFoliosSid): FormatoFolio | null {
  return cuenta.formatoPrisma ?? (cuenta.soloPrisma ? null : formatoDe(cuenta.rolId));
}

/** SID le quitó Folios y ningún administrador de PRISMA se lo ha dado. */
const sinPermiso = (cuenta: CuentaFoliosSid): boolean => cuenta.foliosRevocado && cuenta.formatoPrisma === null;

export function alcanceDe(cuenta: CuentaFoliosSid | null, esSuperadmin: boolean): AlcanceFolios {
  if (esSuperadmin) return 'TODOS';
  if (!cuenta || sinPermiso(cuenta)) return 'NINGUNO';
  // Lo que PRISMA le devuelve es generar; no lo que su rol veía de los demás.
  if (cuenta.foliosRevocado) return 'PROPIOS';
  if (cuenta.rolId === ROL_ADMINISTRADOR) return 'TODOS';
  return cuenta.rolId === ROL_ASESOR_JURIDICO ? 'GENERALES' : 'PROPIOS';
}

/** El histórico 2020–2024 no tiene dueño identificable: solo lo ven quienes ven más que lo suyo. */
export const veHistorico = (alcance: AlcanceFolios): boolean => alcance === 'TODOS' || alcance === 'GENERALES';

/** Por qué esta persona no puede generar, o null si sí puede. */
export function motivoBloqueo(cuenta: CuentaFoliosSid | null): string | null {
  if (!cuenta) return 'La cuenta de SID vinculada a tu usuario ya no existe en SID. Pide a un administrador que la revise.';
  if (sinPermiso(cuenta)) return 'Tu cuenta de SID tiene quitado el permiso de Folios. Si lo necesitas, pide a un administrador de PRISMA que te elija qué folio generas.';
  const formato = formatoDeCuenta(cuenta);
  if (!formato && cuenta.soloPrisma) return 'Tu usuario no tiene una unidad asignada, así que no se sabe qué folio te toca. Pide a un administrador que la asigne.';
  if (!formato) return `Tu rol en SID (${cuenta.rol ?? 'sin rol'}) no permite generar folios. Si lo necesitas, pide a un administrador de PRISMA que te elija cuál.`;
  if (!cuenta.cabezaSector || !cuenta.dependencia) return 'Tu usuario no tiene una oficina con dependencia asignada en SID.';
  if ((formato === 'DIRECTOR_JURIDICO' || formato === 'DELEGACION') && !ABREVIATURA_POR_OFICINA[cuenta.oficinaId ?? 0]) {
    return `La oficina ${cuenta.oficina ?? ''} no tiene abreviatura de folio definida.`;
  }
  return null;
}

/**
 * Año y mes con los que sale el folio: los de Cancún. SID usa UTC, así que ahí
 * un folio del 31 de diciembre después de las 19:00 ya sale con el año siguiente.
 */
export function periodoFolio(fecha: Date): { anio: number; mesRomano: string } {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: ZONA, year: 'numeric', month: 'numeric' }).formatToParts(fecha);
  const valor = (tipo: 'year' | 'month'): number => Number(partes.find((p) => p.type === tipo)?.value);
  return { anio: valor('year'), mesRomano: MESES_ROMANO[valor('month') - 1] };
}

/** Arma el número de oficio. `numero` null deja #### (vista previa). */
export function armarFolio(cuenta: CuentaFoliosSid, numero: number | null, fecha: Date): string {
  const bloqueo = motivoBloqueo(cuenta);
  if (bloqueo) throw new AppError(bloqueo, 403);

  const { anio, mesRomano } = periodoFolio(fecha);
  const final = `${numero === null ? '####' : String(numero).padStart(4, '0')}/${mesRomano}/${anio}`;
  const abreviatura = ABREVIATURA_POR_OFICINA[cuenta.oficinaId ?? 0];

  switch (formatoDeCuenta(cuenta) as FormatoFolio) {
    case 'JURIDICO':          return `${cuenta.cabezaSector}/${cuenta.dependencia}/${final}`;
    case 'DIRECTOR_JURIDICO': return `${cuenta.cabezaSector}/${cuenta.dependencia}/${abreviatura}/DJ/${final}`;
    case 'RECURSOS_HUMANOS':  return `${cuenta.cabezaSector}/DGRPPC/DRH/${final}`;
    case 'DELEGACION':        return `${cuenta.cabezaSector}/DGRPPC/${abreviatura}/${final}`;
  }
}

/** Texto obligatorio, sin espacios de más, hasta 255 caracteres (el tope de SID). */
export function limpiarTexto(valor: unknown, campo: string): string {
  const texto = typeof valor === 'string' ? valor.replace(/\s+/g, ' ').trim() : '';
  if (!texto) throw new AppError(`Indica ${campo}.`, 400);
  if (texto.length > MAX_TEXTO) throw new AppError(`Escribe ${campo} en un máximo de ${MAX_TEXTO} caracteres.`, 400);
  return texto;
}

/** Fecha AAAA-MM-DD real, o undefined si no viene. */
export function fechaOpcional(valor: unknown, campo: string): string | undefined {
  if (valor === undefined || valor === '') return undefined;
  if (typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    const fecha = new Date(`${valor}T00:00:00Z`);
    if (!Number.isNaN(fecha.getTime()) && fecha.toISOString().startsWith(valor)) return valor;
  }
  throw new AppError(`${campo} no es una fecha válida`, 400);
}
