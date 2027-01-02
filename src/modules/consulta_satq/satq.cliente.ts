/**
 * Cliente HTTP: servicio web de SATQ
 * File: src/modules/consulta_satq/satq.cliente.ts
 *
 * El mismo servicio que usa ConsulSATQ en SID, pero llamado solo desde el servidor:
 * ni la contraseña ni el token llegan al navegador.
 *
 * Variables (del entorno o, fuera de producción, del archivo `.env.satq`):
 *   · `SATQ_WS_URL`: dirección base, sin diagonal final (http://servidor/rpp).
 *   · `SATQ_WS_USUARIO` y `SATQ_WS_CONTRASENA`: la cuenta que SATQ dio al RPPC.
 * Si falta alguna, el módulo responde 503.
 */
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { AppError } from '../../utils/AppError';
import type { ClienteSatq, ConceptoSatq, MovimientoSatq } from './consulta-satq.types';

const VARIABLES = ['SATQ_WS_URL', 'SATQ_WS_USUARIO', 'SATQ_WS_CONTRASENA'] as const;
type VariableSatq = typeof VARIABLES[number];
export type EntornoSatq = Partial<Record<VariableSatq, string>>;

const TIEMPO_LIMITE_MS = 30_000;
/** El token dura 24 h; se renueva un minuto antes para no usarlo al filo. */
const MARGEN_TOKEN_MS = 60_000;

type Json = string | number | boolean | null | Json[] | { [campo: string]: Json };
type Registro = { [campo: string]: Json };

const esRegistro = (v: Json | undefined): v is Registro =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const respuestaInvalida = (): AppError =>
  new AppError('SATQ respondió con un formato que no se reconoce. Intenta de nuevo más tarde.', 502);

function numero(r: Registro, campo: string): number {
  const v = r[campo];
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw respuestaInvalida();
  return n;
}

function textoOpcional(r: Registro, campo: string): string | null {
  const v = r[campo];
  return v === undefined || v === null ? null : String(v);
}

function textoObligatorio(r: Registro, campo: string): string {
  const v = textoOpcional(r, campo);
  if (v === null) throw respuestaInvalida();
  return v;
}

function entornoSatq(): EntornoSatq {
  const entorno: EntornoSatq = {};
  for (const nombre of VARIABLES) entorno[nombre] = process.env[nombre];
  const archivo = path.resolve(process.cwd(), '.env.satq');
  if (process.env.NODE_ENV === 'production' || !existsSync(archivo)) return entorno;
  for (const linea of readFileSync(archivo, 'utf8').split(/\r?\n/)) {
    const [, clave, valor] = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(linea) ?? [];
    const nombre = VARIABLES.find((v) => v === clave);
    if (nombre && !entorno[nombre]?.trim()) entorno[nombre] = valor; // manda el entorno
  }
  return entorno;
}

export function crearClienteSatq(
  leerEntorno: () => EntornoSatq = entornoSatq,
  pedir: typeof fetch = fetch,
): ClienteSatq {
  let token: { valor: string; vence: number } | null = null;
  let solicitud: Promise<string> | null = null;

  function configuracion(): { url: string; usuario: string; contrasena: string } {
    const e = leerEntorno();
    const url = e.SATQ_WS_URL?.trim().replace(/\/+$/, '');
    const usuario = e.SATQ_WS_USUARIO?.trim();
    const contrasena = e.SATQ_WS_CONTRASENA;
    if (!url || !usuario || !contrasena) {
      throw new AppError('La consulta a SATQ no está configurada en este servidor.', 503);
    }
    return { url, usuario, contrasena };
  }

  async function enviar(ruta: string, init: RequestInit): Promise<Response> {
    try {
      return await pedir(`${configuracion().url}${ruta}`, {
        ...init, method: 'POST', signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
      });
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError('SATQ no respondió. Intenta de nuevo en unos minutos.', 503);
    }
  }

  async function leerJson(res: Response): Promise<Json> {
    try { return await res.json() as Json; } catch { throw respuestaInvalida(); }
  }

  async function pedirToken(): Promise<string> {
    const { usuario, contrasena } = configuracion();
    const res = await enviar('/Token', {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'password', username: usuario, password: contrasena }).toString(),
    });
    if (res.status === 400 || res.status === 401) {
      throw new AppError('SATQ rechazó la cuenta del RPPC. Avisa a Sistemas.', 502);
    }
    if (!res.ok) throw new AppError('SATQ no está disponible. Intenta de nuevo más tarde.', 502);
    const cuerpo = await leerJson(res);
    if (!esRegistro(cuerpo)) throw respuestaInvalida();
    const valor = textoObligatorio(cuerpo, 'access_token');
    token = { valor, vence: Date.now() + numero(cuerpo, 'expires_in') * 1000 - MARGEN_TOKEN_MS };
    return valor;
  }

  /** Token vigente; varias consultas a la vez comparten la misma solicitud. */
  function obtenerToken(): Promise<string> {
    if (token && token.vence > Date.now()) return Promise.resolve(token.valor);
    solicitud ??= pedirToken().finally(() => { solicitud = null; });
    return solicitud;
  }

  async function consultar(ruta: string, datos: Registro): Promise<Registro[]> {
    const intento = async (): Promise<Response> => enviar(ruta, {
      headers: { Authorization: `Bearer ${await obtenerToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(datos),
    });
    let res = await intento();
    if (res.status === 401) { // SATQ invalidó el token antes de tiempo
      token = null;
      res = await intento();
    }
    if (!res.ok) throw new AppError('SATQ no pudo atender la consulta. Intenta de nuevo más tarde.', 502);
    const cuerpo = await leerJson(res);
    if (cuerpo === null) return [];
    if (!Array.isArray(cuerpo) || !cuerpo.every(esRegistro)) throw respuestaInvalida();
    return cuerpo;
  }

  return {
    async conceptosPagados(referencia): Promise<ConceptoSatq[]> {
      const filas = await consultar('/api/obtenerConceptosPagados', { referencia, acto: '' });
      return filas.map((r) => ({
        IdDetalle:      numero(r, 'IdDetalle'),
        Referencia:     textoObligatorio(r, 'Referencia'),
        NoOperacion:    textoOpcional(r, 'NoOperacion'),
        PagoFecha:      textoOpcional(r, 'PagoFecha'),
        Rfc:            textoOpcional(r, 'Rfc'),
        Nombre:         textoOpcional(r, 'Nombre'),
        Concepto:       textoOpcional(r, 'Concepto') ?? '',
        PrecioUnitario: numero(r, 'PrecioUnitario'),
        Cantidad:       numero(r, 'Cantidad'),
        Bloqueados:     numero(r, 'Bloqueados'),
        Usados:         numero(r, 'Usados'),
      }));
    },

    async movimientos(conceptoId): Promise<MovimientoSatq[]> {
      const filas = await consultar('/api/obtenerConceptosLog', { conceptoId });
      return filas.map((r) => ({
        Id:             numero(r, 'Id'),
        Fecha:          textoObligatorio(r, 'Fecha'),
        Movimiento:     textoObligatorio(r, 'Movimiento').trim(),
        LlaveCompuesta: textoOpcional(r, 'LlaveCompuesta'),
        FolioDiaHora:   textoOpcional(r, 'FolioDiaHora'),
        Usuario:        textoOpcional(r, 'Usuario'),
        Cantidad:       numero(r, 'Cantidad'),
      }));
    },
  };
}
