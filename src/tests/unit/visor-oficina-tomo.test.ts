import knex from 'knex';
import { describe, it, expect } from 'vitest';
import { filtrarDelegaciones, sqlDelegacionDeTomo } from '../../modules/visor_documentos/services/oficina-tomo';

const pg = knex({ client: 'pg' });

describe('oficina del tomo', () => {
  it('usa el código del nombre y, si no es de oficina, la delegación cargada', () => {
    expect(sqlDelegacionDeTomo('t')).toBe(
      "(CASE t.oficina_codigo WHEN '01' THEN 4 WHEN '02' THEN 3 WHEN '03' THEN 5 WHEN '04' THEN 2 ELSE t.delegacion_id END)",
    );
  });

  it('manda las oficinas como parámetro, también si la lista está vacía', () => {
    const filtro = (ids: number[]) => filtrarDelegaciones(pg('visor_tomos as t'), 't', ids).toSQL().bindings;
    expect(filtro([5, 2])).toEqual([[5, 2]]);
    expect(filtro([])).toEqual([[]]);
  });
});
