import express from 'express';
import request from 'supertest';
import { describe, it, expect } from 'vitest';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { crearManejadorCancelableAcervo } from '../../../modules/acervo/acervo.search.cancelacion';

function app() {
  const api = express();
  const buscar = crearManejadorCancelableAcervo(api);
  api.get('/inmuebles', buscar(async (req, control) => {
    control?.avance?.({ resultados: ['uno'] });
    if (req.query.fallar) throw { code: '42501' };
    return { resultados: ['uno'], aproximados: ['dos'] };
  }));
  return api;
}
const flujo = (fallar = false) => request(app()).get('/inmuebles' + (fallar ? '?fallar=1' : ''))
  .set('authorization','Bearer ejemplo').set('accept','application/x-ndjson')
  .set('x-acervo-consulta','ab12ab12-1234-4321-a000-000000000000');
describe('entrega de resultados de Acervo', () => {
  it('abre el flujo mientras la lectura de antecedentes sigue pendiente', async () => {
    const api = express();
    let terminar!: () => void;
    const consulta = new Promise<void>(resolver => { terminar = resolver; });
    api.get('/antecedentes', crearManejadorCancelableAcervo(api)(async () => {
      await consulta;
      return { resultados: ['fila'] };
    }));
    const servidor = api.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const url = 'http://127.0.0.1:' + (servidor.address() as AddressInfo).port + '/antecedentes';
    try {
      const respuesta = await fetch(url, {
        headers: { accept: 'application/x-ndjson' },
        signal: AbortSignal.timeout(3000),
      });
      const lector = respuesta.body!.getReader();
      expect(respuesta.status).toBe(200);
      expect(new TextDecoder().decode((await lector.read()).value)).toBe('{"tipo":"procesando"}\n');
      terminar();
      expect(new TextDecoder().decode((await lector.read()).value)).toContain('"tipo":"fin"');
      await lector.cancel();
    } finally {
      terminar();
      servidor.closeAllConnections();
      servidor.close();
    }
  });
  it('conserva JSON sin negociación', async () => {
    const res = await request(app()).get('/inmuebles');
    expect(res.body.aproximados).toEqual(['dos']);
  });
  it('envía principales antes de sugerencias, sin caché HTTP', async () => {
    const res = await flujo();
    expect(res.headers['cache-control']).toContain('no-store');
    expect(res.headers['x-accel-buffering']).toBe('no');
    expect(res.text.trim().split('\n').map(linea => JSON.parse(linea).tipo)).toEqual(['principales','fin']);
  });
  it('si falla la ampliación no simula una lista vacía', async () => {
    const res = await flujo(true);
    expect(res.text).toContain('"tipo":"error"');
    expect(res.text).toContain('42501');
    expect(res.text).not.toContain('"tipo":"fin"');
  });
});
