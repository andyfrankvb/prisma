import { esquemaSidEscritura } from '../../modules/sid/sid-escritura.connection';

describe('Conexión de escritura a SID: esquema', () => {
  it.each([[undefined, 'public'], ['', 'public'], [' sid ', 'sid']])('%s → %s', (valor, esperado) => {
    expect(esquemaSidEscritura({ SID_ESCRITURA_ESQUEMA: valor })).toBe(esperado);
  });

  it.each(['sid,public', 'sid"; drop', 'SID'])('rechaza «%s»', (valor) => {
    expect(() => esquemaSidEscritura({ SID_ESCRITURA_ESQUEMA: valor })).toThrow('SID_ESCRITURA_ESQUEMA');
  });
});
