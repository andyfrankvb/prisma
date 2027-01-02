import { aLineaPago, aMovimiento, estatusDe, limpiarReferencia, validarConceptoId } from '../../modules/consulta_satq/consulta-satq.reglas';
import { crearClienteSatq } from '../../modules/consulta_satq/satq.cliente';
import type { ConceptoSatq } from '../../modules/consulta_satq/consulta-satq.types';

const fila = (c: number, b: number, u: number, precio = 100): ConceptoSatq => ({
  IdDetalle: 1, Referencia: '70010000000000001', NoOperacion: '08', PagoFecha: '2026-10-30T00:00:00',
  Rfc: 'XAXX010101000', Nombre: ' PERSONA PRUEBA ', Concepto: 'Concepto', PrecioUnitario: precio,
  Cantidad: c, Bloqueados: b, Usados: u,
});

describe('Consulta SATQ: reglas', () => {
  it.each([
    [1, 0, 0, 'LIBRE'], [0, 1, 0, 'BLOQUEADA'], [0, 0, 1, 'QUEMADA'],
    [2, 0, 1, 'PARCIAL'], [2, 1, 0, 'PARCIAL'], [0, 1, 1, 'BLOQUEADA'],
  ])('disponibles %i, bloqueados %i, usados %i → %s', (c, b, u, esperado) => {
    expect(estatusDe({ Cantidad: c, Bloqueados: b, Usados: u })).toBe(esperado);
  });

  it('suma lo pagado aunque ya esté usado y descuenta el subsidio', () => {
    const l = aLineaPago('7', [fila(0, 0, 3, 200), fila(0, 0, 3, -50)]);
    expect(l).toMatchObject({ encontrada: true, estatus: 'QUEMADA', total: 450, nombre: 'PERSONA PRUEBA' });
    expect(l.conceptos[0]).toMatchObject({ pagados: 3, disponibles: 0, importe: 600 });
  });

  it('un concepto libre y otro usado dejan la línea en PARCIAL', () => {
    expect(aLineaPago('7', [fila(1, 0, 0), fila(0, 0, 1)]).estatus).toBe('PARCIAL');
  });

  it('sin renglones queda como no encontrada', () => {
    expect(aLineaPago('7', [])).toMatchObject({ encontrada: false, estatus: null, total: 0, conceptos: [] });
  });

  it('limpia la referencia y rechaza lo que no son números', () => {
    expect(limpiarReferencia(' 7001 0000-000000001 ')).toBe('70010000000000001');
    for (const v of ['', 'abc', '123', '7001/../1', undefined, 70010000]) expect(() => limpiarReferencia(v)).toThrow('referencia');
    for (const v of [0, 1.5, '1', undefined]) expect(() => validarConceptoId(v)).toThrow('concepto');
  });

  it('traduce el movimiento y separa la llave', () => {
    const base = { Id: 1, Fecha: '2026-12-07T14:06:50', FolioDiaHora: '7', Usuario: 'c@x.mx', Cantidad: 1 };
    expect(aMovimiento({ ...base, Movimiento: 'U', LlaveCompuesta: '9,a@x.mx,2026-12-07,abc' }))
      .toMatchObject({ movimiento: 'Uso', realizado_por: 'a@x.mx', tramite: 'abc' });
    expect(aMovimiento({ ...base, Movimiento: 'D', LlaveCompuesta: null }).movimiento).toBe('Desbloqueo');
    expect(aMovimiento({ ...base, Movimiento: 'X', LlaveCompuesta: null }))
      .toMatchObject({ movimiento: 'X', realizado_por: null, tramite: null });
  });
});

describe('Consulta SATQ: cliente', () => {
  const entorno = () => ({ SATQ_WS_URL: 'http://satq.test/rpp/', SATQ_WS_USUARIO: 'u', SATQ_WS_CONTRASENA: 'p' });
  const json = (cuerpo: object, status = 200) => new Response(JSON.stringify(cuerpo), { status });
  const esToken = (url: string) => url.endsWith('/Token');

  it('comparte un solo token entre consultas simultáneas', async () => {
    const pedir = vi.fn(async (url: string) => esToken(url) ? json({ access_token: 't', expires_in: 86399 }) : json([fila(1, 0, 0)]));
    const c = crearClienteSatq(entorno, pedir as unknown as typeof fetch);
    await Promise.all([c.conceptosPagados('7'), c.conceptosPagados('8')]);
    expect((await c.conceptosPagados('9'))[0].Cantidad).toBe(1);
    expect(pedir.mock.calls.filter(([u]) => esToken(u))).toHaveLength(1);
    expect(pedir.mock.calls.at(-1)?.[0]).toBe('http://satq.test/rpp/api/obtenerConceptosPagados');
  });

  it('renueva el token una sola vez si SATQ lo rechaza', async () => {
    let datos = 0;
    const pedir = vi.fn(async (url: string) => esToken(url) ? json({ access_token: 't', expires_in: 86399 }) : (datos++ ? json([]) : json({}, 401)));
    await expect(crearClienteSatq(entorno, pedir as unknown as typeof fetch).movimientos(1)).resolves.toEqual([]);
    expect(pedir).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['sin configurar', () => ({}), async () => json([]), 503],
    ['sin respuesta', entorno, async () => { throw new Error('red'); }, 503],
    ['cuenta rechazada', entorno, async () => json({ error: 'invalid_grant' }, 400), 502],
    ['formato desconocido', entorno, async (u: string) => esToken(u) ? json({ access_token: 't', expires_in: 9999 }) : json({ x: 1 }), 502],
  ])('%s → error claro', async (_n, env, pedir, statusCode) => {
    await expect(crearClienteSatq(env, pedir as unknown as typeof fetch).conceptosPagados('7')).rejects.toMatchObject({ statusCode });
  });
});
