export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const ANIOS = [2024, 2025, 2026];
export const PERIODO_VACIO = { desde: '', hasta: '', delegacion: '', mes: '', anios: '' };
export type PeriodoSubsidios = typeof PERIODO_VACIO;

export function crearPeriodo(form: { desde: string; hasta: string; delegacion: string }, mes: string, anios: number[]): PeriodoSubsidios {
  if (mes) {
    if (!/^(0[1-9]|1[0-2])$/.test(mes)) throw new Error('Selecciona un mes válido.');
    if (!anios.length) throw new Error('Selecciona al menos un año para consultar el mes completo.');
    if (anios.some(a => !ANIOS.includes(a))) throw new Error('Selecciona uno de los años disponibles.');
    return { ...PERIODO_VACIO, delegacion: form.delegacion, mes, anios: [...new Set(anios)].sort().join(',') };
  }
  if (form.desde && form.hasta && form.desde > form.hasta) throw new Error('La fecha Desde debe ser anterior o igual a Hasta.');
  return { ...PERIODO_VACIO, desde: form.desde, hasta: form.hasta, delegacion: form.delegacion };
}
export function textoPeriodo(f: PeriodoSubsidios): string {
  if (f.mes) return `${MESES[Number(f.mes) - 1]} · ${f.anios.split(',').join(', ')}`;
  const fecha = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  return `${f.desde ? fecha(f.desde) : 'Inicio del histórico'} — ${f.hasta ? fecha(f.hasta) : 'Último ingreso cargado'}`;
}
