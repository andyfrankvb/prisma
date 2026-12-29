import {
  alcanceDe, armarFolio, fechaOpcional, formatoPorUnidad, limpiarTexto, motivoBloqueo, periodoFolio, veHistorico,
} from '../../modules/folios_oficios/folios-oficios.reglas';
import type { CuentaFoliosSid } from '../../modules/folios_oficios/folios-oficios.types';

const cuenta = (rolId: number | null, oficinaId = 1): CuentaFoliosSid => ({
  sidId: 1, numeros: [1], soloPrisma: false, formatoPrisma: null, nombre: 'PRUEBA', rolId, rol: 'Rol', oficinaId, oficina: 'Oficina', cabezaSector: 'SEGOB', dependencia: 'DGRPPC',
  foliosRevocado: false,
});
const octubre = new Date('2026-10-26T17:33:51Z');

describe('Folios de Oficios: formato según el rol de SID', () => {
  it.each([
    [1,  1, 'SEGOB/DGRPPC/4378/X/2026'],
    [5,  1, 'SEGOB/DGRPPC/4378/X/2026'],
    [11, 4, 'SEGOB/DGRPPC/4378/X/2026'],
    [15, 1, 'SEGOB/DGRPPC/4378/X/2026'],
    [8,  1, 'SEGOB/DGRPPC/DRPPCOPB/DJ/4378/X/2026'],
    [13, 1, 'SEGOB/DGRPPC/DRH/4378/X/2026'],
    [9,  1, 'SEGOB/DGRPPC/DRPPCOPB/4378/X/2026'],
    [14, 2, 'SEGOB/DGRPPC/DRPPCPDC/4378/X/2026'],
    [14, 3, 'SEGOB/DGRPPC/DRPPCBJZ/4378/X/2026'],
    [14, 4, 'SEGOB/DGRPPC/DRPPCCZ/4378/X/2026'],
    [8,  4, 'SEGOB/DGRPPC/DRPPCCZ/DJ/4378/X/2026'],
  ])('rol %i, oficina %i', (rol, oficina, esperado) => {
    expect(armarFolio(cuenta(rol, oficina), 4378, octubre)).toBe(esperado);
  });

  it('rellena a cuatro dígitos', () => {
    expect(armarFolio(cuenta(5), 1, new Date('2027-01-04T15:00:00Z'))).toBe('SEGOB/DGRPPC/0001/I/2027');
  });

  it('no deja generar sin vínculo, con otro rol o sin abreviatura', () => {
    expect(motivoBloqueo(null)).toMatch(/ya no existe/);
    expect(motivoBloqueo(cuenta(2))).toMatch(/no permite/);
    expect(motivoBloqueo(cuenta(14, 5))).toMatch(/abreviatura/);
    expect(motivoBloqueo(cuenta(5, 2))).toBeNull();
    expect(() => armarFolio(cuenta(14, 5), 1, octubre)).toThrow(/abreviatura/);
  });
});

describe('Folios de Oficios: personas que viven solo en PRISMA', () => {
  const nueva = (formatoPrisma: CuentaFoliosSid['formatoPrisma'], oficinaId = 1): CuentaFoliosSid => ({
    ...cuenta(null, oficinaId), sidId: 1_000_065, numeros: [1_000_065], soloPrisma: true, formatoPrisma, rol: null,
  });
  it('genera con el formato de su unidad o el que le eligieron', () => {
    expect(armarFolio(nueva('JURIDICO', 4), 1, octubre)).toBe('SEGOB/DGRPPC/0001/X/2026');
    expect(armarFolio(nueva('DELEGACION'), 1, octubre)).toBe('SEGOB/DGRPPC/DRPPCOPB/0001/X/2026');
    expect(armarFolio(nueva('DELEGACION', 2), 1, octubre)).toBe('SEGOB/DGRPPC/DRPPCPDC/0001/X/2026');
    expect(armarFolio(nueva('DELEGACION', 4), 1, octubre)).toBe('SEGOB/DGRPPC/DRPPCCZ/0001/X/2026');
    expect(motivoBloqueo(nueva('DELEGACION', 5))).toMatch(/abreviatura/);
  });
  it('la unidad da el formato: delegación o general', () => {
    expect(formatoPorUnidad('DELEGACION')).toBe('DELEGACION');
    expect(formatoPorUnidad('DIRECCION')).toBe('JURIDICO');
    expect(formatoPorUnidad('DIRECCION_GENERAL')).toBe('JURIDICO');
    expect(formatoPorUnidad(null)).toBeNull();
  });
  it('sin unidad no genera, y ve solo los suyos', () => {
    expect(motivoBloqueo(nueva(null))).toMatch(/unidad asignada/);
    expect(alcanceDe(nueva('JURIDICO'), false)).toBe('PROPIOS');
  });
});

describe('Folios de Oficios: formato elegido en PRISMA a quien tiene cuenta de SID', () => {
  const elegida = (rolId: number, oficinaId: number, foliosRevocado = false): CuentaFoliosSid => ({
    ...cuenta(rolId, oficinaId), formatoPrisma: 'DIRECTOR_JURIDICO', foliosRevocado,
  });
  it('manda sobre su rol, aunque ese no genere o SID le haya quitado Folios', () => {
    expect(armarFolio(elegida(3, 2), 1, octubre)).toBe('SEGOB/DGRPPC/DRPPCPDC/DJ/0001/X/2026');
    expect(armarFolio(elegida(5, 3, true), 1, octubre)).toBe('SEGOB/DGRPPC/DRPPCBJZ/DJ/0001/X/2026');
    expect(armarFolio(elegida(5, 4, true), 1, octubre)).toBe('SEGOB/DGRPPC/DRPPCCZ/DJ/0001/X/2026');
  });
  it('a quien SID le quitó Folios solo le muestra los suyos', () => {
    for (const rol of [1, 5, 15]) expect(alcanceDe(elegida(rol, 3, true), false)).toBe('PROPIOS');
    expect(alcanceDe(elegida(1, 3), false)).toBe('TODOS');
  });
  it('sin elegir, sigue mandando su rol', () => {
    expect(motivoBloqueo(cuenta(2))).toMatch(/no permite/);
  });
});

describe('Folios de Oficios: cambio de año en hora de Cancún', () => {
  it('el 31 de diciembre por la noche sigue siendo diciembre', () => {
    expect(periodoFolio(new Date('2027-01-01T04:59:59Z'))).toEqual({ anio: 2026, mesRomano: 'XII' });
    expect(periodoFolio(new Date('2027-01-01T05:00:00Z'))).toEqual({ anio: 2027, mesRomano: 'I' });
  });
});

describe('Folios de Oficios: qué ve cada quien', () => {
  it('sigue el rol de SID', () => {
    expect(alcanceDe(cuenta(1), false)).toBe('TODOS');
    expect(alcanceDe(cuenta(15), false)).toBe('GENERALES');
    expect(alcanceDe(cuenta(8), false)).toBe('PROPIOS');
    expect(alcanceDe(null, false)).toBe('NINGUNO');
    expect(alcanceDe(null, true)).toBe('TODOS');
    expect(veHistorico('PROPIOS')).toBe(false);
    expect(veHistorico('GENERALES')).toBe(true);
  });
});

describe('Folios de Oficios: permiso quitado en SID', () => {
  const revocado = (rolId: number): CuentaFoliosSid => ({ ...cuenta(rolId), foliosRevocado: true });
  it('no genera ni ve folios, aunque su rol lo permita', () => {
    for (const rol of [1, 5, 11, 15]) {
      expect(motivoBloqueo(revocado(rol))).toMatch(/quitado el permiso/);
      expect(alcanceDe(revocado(rol), false)).toBe('NINGUNO');
      expect(() => armarFolio(revocado(rol), 1, octubre)).toThrow(/quitado el permiso/);
    }
  });
  it('un superadministrador de PRISMA sigue consultando, pero no genera', () => {
    expect(alcanceDe(revocado(1), true)).toBe('TODOS');
    expect(motivoBloqueo(revocado(1))).not.toBeNull();
  });
});

describe('Folios de Oficios: validación', () => {
  it('limpia y limita los textos', () => {
    expect(limpiarTexto('  LIC.   ANA  ', 'el destinatario')).toBe('LIC. ANA');
    expect(() => limpiarTexto('   ', 'el destinatario')).toThrow('Indica el destinatario.');
    expect(() => limpiarTexto('A'.repeat(256), 'la dependencia')).toThrow(/255/);
  });
  it('rechaza fechas que no existen', () => {
    expect(fechaOpcional('2026-12-18', 'La fecha')).toBe('2026-12-18');
    expect(fechaOpcional('', 'La fecha')).toBeUndefined();
    expect(() => fechaOpcional('2026-02-30', 'La fecha')).toThrow(/válida/);
  });
});
