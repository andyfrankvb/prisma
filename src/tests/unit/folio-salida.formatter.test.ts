import { describe, expect, it } from 'vitest';
import {
  fechaFolio,
  formatearFolioSalida,
  formatoUsaAbreviatura,
} from '../../modules/oficialia_partes/folios_salida/folio-salida.formatter';

describe('formatearFolioSalida — las plantillas de SID', () => {
  const base = { anio: 2027, mesRomano: 'I' };

  it('Jurídico: SEGOB/DGRPPC/{####}/{mes}/{año}', () => {
    expect(formatearFolioSalida('JURIDICO', { ...base, consecutivo: 1 })).toBe('SEGOB/DGRPPC/0001/I/2027');
  });

  it('Director Jurídico lleva la abreviatura de oficina y DJ', () => {
    expect(formatearFolioSalida('DIRECTOR_JURIDICO', { ...base, consecutivo: 48, abreviatura: 'DRPPCOPB' }))
      .toBe('SEGOB/DGRPPC/DRPPCOPB/DJ/0048/I/2027');
  });

  it('Recursos Humanos lleva DRH y no usa abreviatura', () => {
    expect(formatearFolioSalida('RECURSOS_HUMANOS', { ...base, consecutivo: 484, mesRomano: 'II' }))
      .toBe('SEGOB/DGRPPC/DRH/0484/II/2027');
  });

  it('Delegación lleva solo la abreviatura de oficina', () => {
    expect(formatearFolioSalida('DELEGACION', { ...base, consecutivo: 609, abreviatura: 'DRPPCBJZ' }))
      .toBe('SEGOB/DGRPPC/DRPPCBJZ/0609/I/2027');
  });

  it('el consecutivo se rellena a 4 dígitos y no se corta si pasa de 9999', () => {
    expect(formatearFolioSalida('JURIDICO', { ...base, consecutivo: 12345 })).toBe('SEGOB/DGRPPC/12345/I/2027');
  });

  it('acepta un texto en lugar del número para armar un ejemplo', () => {
    expect(formatearFolioSalida('JURIDICO', { ...base, consecutivo: '####' })).toBe('SEGOB/DGRPPC/####/I/2027');
  });

  it('rechaza DJ y Delegación sin abreviatura', () => {
    expect(() => formatearFolioSalida('DIRECTOR_JURIDICO', { ...base, consecutivo: 1 })).toThrow();
    expect(() => formatearFolioSalida('DELEGACION', { ...base, consecutivo: 1, abreviatura: null })).toThrow();
  });

  it('solo DJ y Delegación usan abreviatura', () => {
    expect(formatoUsaAbreviatura('DIRECTOR_JURIDICO')).toBe(true);
    expect(formatoUsaAbreviatura('DELEGACION')).toBe(true);
    expect(formatoUsaAbreviatura('JURIDICO')).toBe(false);
    expect(formatoUsaAbreviatura('RECURSOS_HUMANOS')).toBe(false);
  });
});

describe('fechaFolio — año y mes en America/Cancun (UTC-5, sin horario de verano)', () => {
  it('las 23:30 del 31/12/2026 en Cancún siguen siendo 2026 aunque en UTC ya sea 2027', () => {
    expect(fechaFolio(new Date('2027-01-01T04:30:00Z'))).toEqual({ anio: 2026, mes: 12, mesRomano: 'XII' });
  });

  it('las 00:05 del 4/01/2027 en Cancún ya son 2027, mes I', () => {
    expect(fechaFolio(new Date('2027-01-04T05:05:00Z'))).toEqual({ anio: 2027, mes: 1, mesRomano: 'I' });
  });

  it('cambia de mes a medianoche de Cancún', () => {
    expect(fechaFolio(new Date('2027-03-01T04:59:00Z')).mesRomano).toBe('II');
    expect(fechaFolio(new Date('2027-03-01T05:00:00Z')).mesRomano).toBe('III');
  });
});
