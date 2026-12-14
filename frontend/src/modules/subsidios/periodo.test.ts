import { describe, expect, it } from 'vitest';
import { crearPeriodo, textoPeriodo } from './periodo';

const rango = { desde: '2026-01-01', hasta: '2026-11-30', delegacion: 'cancun' };
describe('Selección de periodo de subsidios', () => {
  it('consulta un mes completo sin enviar las fechas inactivas', () => {
    expect(crearPeriodo(rango, '06', [2026])).toEqual({ desde: '', hasta: '', delegacion: 'cancun', mes: '06', anios: '2026' });
  });
  it('conserva años no consecutivos sin agregar el año intermedio', () => {
    const f = crearPeriodo(rango, '02', [2026, 2024, 2026]);
    expect(f.anios).toBe('2024,2026'); expect(textoPeriodo(f)).toBe('Febrero · 2024, 2026');
  });
  it('exige al menos un año y un mes válido', () => {
    expect(() => crearPeriodo(rango, '06', [])).toThrow('Selecciona al menos un año');
    expect(() => crearPeriodo(rango, '13', [2026])).toThrow();
  });
  it('vuelve al rango de fechas al quitar la selección mensual', () => {
    expect(crearPeriodo(rango, '', [2024, 2026])).toEqual({ ...rango, mes: '', anios: '' });
  });
  it('detecta un rango invertido antes de consultar', () => {
    expect(() => crearPeriodo({ ...rango, desde: '2026-12-01' }, '', [2026])).toThrow();
  });
});
