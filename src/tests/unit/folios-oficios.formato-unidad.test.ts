/**
 * Pruebas: formato de folio por unidad (folios-oficios.service.ts)
 */

import { describe, it, expect, vi } from 'vitest';

// El servicio importa la conexión; la regla probada aquí no la usa.
vi.mock('../../db', () => ({ db: {} }));

import { formatoPorUnidad } from '../../modules/oficialia_partes/folios_salida/folios-oficios.service';

describe('formatoPorUnidad', () => {
  it('las delegaciones numeran con el formato de Delegación', () => {
    expect(formatoPorUnidad('DELEGACION')).toBe('DELEGACION');
  });

  it('las demás áreas usan el Jurídico general', () => {
    expect(formatoPorUnidad('DIRECCION')).toBe('JURIDICO');
    expect(formatoPorUnidad('DIRECCION_GENERAL')).toBe('JURIDICO');
    expect(formatoPorUnidad(null)).toBe('JURIDICO');
  });

  it('nunca da por unidad los formatos de excepción (DJ, RH)', () => {
    for (const tipo of ['DELEGACION', 'DIRECCION', 'DIRECCION_GENERAL', 'OTRO', null]) {
      expect(['DIRECTOR_JURIDICO', 'RECURSOS_HUMANOS']).not.toContain(formatoPorUnidad(tipo));
    }
  });
});
