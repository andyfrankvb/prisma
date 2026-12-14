import type { PeriodoReporte } from './types';

const DIA = 86400000;
/** Se interpretan fechas civiles; nunca se convierten desde la zona horaria del servidor. */
export function fechaCivil(valor: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null;
  const fecha = new Date(valor + 'T12:00:00Z');
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor ? fecha : null;
}
export function hoyCancun(ahora = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Cancun', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(ahora);
  const v = (tipo: string) => partes.find(p => p.type === tipo)!.value;
  return `${v('year')}-${v('month')}-${v('day')}`;
}
export function validarPeriodo(periodo: PeriodoReporte, hoy = hoyCancun()): string | null {
  const a = fechaCivil(periodo.desde), b = fechaCivil(periodo.hasta);
  if (!a || !b) return 'Selecciona una fecha inicial y una fecha final válidas.';
  if (periodo.desde > periodo.hasta) return 'La fecha inicial debe ser anterior o igual a la fecha final.';
  if (periodo.desde < '2000-01-01') return 'La fecha inicial debe ser del año 2000 en adelante.';
  if (periodo.hasta > hoy) return 'La fecha final no puede ser posterior a hoy.';
  return null;
}
/** Último viernes ya transcurrido: viernes en curso todavía no cierra la semana. */
export function ultimaSemanaCompleta(hoy = hoyCancun()): PeriodoReporte {
  const fecha = fechaCivil(hoy);
  if (!fecha) throw new Error('Fecha de referencia inválida.');
  fecha.setUTCDate(fecha.getUTCDate() - 1);
  while (fecha.getUTCDay() !== 5) fecha.setUTCDate(fecha.getUTCDate() - 1);
  const hasta = fecha.toISOString().slice(0, 10);
  fecha.setUTCDate(fecha.getUTCDate() - 4);
  return { desde: fecha.toISOString().slice(0, 10), hasta };
}
export function periodoTexto(periodo: PeriodoReporte): string {
  const formatear = (s: string) => fechaCivil(s)!.toLocaleDateString('es-MX', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
  return `${formatear(periodo.desde)} al ${formatear(periodo.hasta)}`;
}
/** Suma una serie diaria estable: dos rangos contiguos siempre suman el rango completo. */
export function movimientosDummy(periodo: PeriodoReporte, base: number, semilla: number, inicio = '2025-03-14'): number {
  const desde = fechaCivil(periodo.desde)!, hasta = fechaCivil(periodo.hasta)!;
  let suma = 0;
  for (let ms = Math.max(desde.getTime(), fechaCivil(inicio)!.getTime()); ms <= hasta.getTime(); ms += DIA) {
    const fecha = new Date(ms), dia = fecha.getUTCDay();
    if (dia === 0 || dia === 6) continue;
    const indice = Math.floor(ms / DIA);
    suma += base + ((indice * 17 + semilla * 31) % Math.max(2, Math.floor(base / 5)));
  }
  return suma;
}
