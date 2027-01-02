/**
 * Reglas: Consulta SATQ (funciones puras)
 * File: src/modules/consulta_satq/consulta-satq.reglas.ts
 *
 * Comprobado contra SATQ el 2/01/2027: al bloquear, la unidad pasa de `Cantidad` a
 * `Bloqueados`; al usarla, de `Bloqueados` a `Usados`. Lo pagado es la suma de las tres.
 */
import { AppError } from '../../utils/AppError';
import type {
  ConceptoDTO, ConceptoSatq, EstatusLinea, LineaPagoDTO, MovimientoDTO, MovimientoSatq,
} from './consulta-satq.types';

type Unidades = Pick<ConceptoSatq, 'Cantidad' | 'Bloqueados' | 'Usados'>;

const MOVIMIENTOS: Readonly<Record<string, string>> = { B: 'Bloqueo', D: 'Desbloqueo', U: 'Uso' };

const texto = (v: string | null | undefined): string | null => v?.trim() || null;
const redondear = (n: number): number => Math.round(n * 100) / 100;

/** Acepta la referencia pegada con espacios o guiones; solo dígitos. */
export function limpiarReferencia(valor: unknown): string {
  const referencia = typeof valor === 'string' ? valor.replace(/[\s-]/g, '') : '';
  if (!/^\d{6,30}$/.test(referencia)) {
    throw new AppError('Escribe la referencia completa, solo con números.', 400);
  }
  return referencia;
}

export function validarConceptoId(valor: unknown): number {
  if (typeof valor !== 'number' || !Number.isSafeInteger(valor) || valor < 1) {
    throw new AppError('El concepto no es válido.', 400);
  }
  return valor;
}

export function estatusDe({ Cantidad, Bloqueados, Usados }: Unidades): EstatusLinea {
  if (Cantidad > 0) return Bloqueados > 0 || Usados > 0 ? 'PARCIAL' : 'LIBRE';
  return Bloqueados > 0 ? 'BLOQUEADA' : 'QUEMADA';
}

export function aLineaPago(referencia: string, filas: ConceptoSatq[]): LineaPagoDTO {
  const conceptos = filas.map((f): ConceptoDTO => {
    const pagados = f.Cantidad + f.Bloqueados + f.Usados;
    return {
      id: f.IdDetalle, concepto: f.Concepto.trim(), fecha_pago: f.PagoFecha,
      precio_unitario: f.PrecioUnitario, importe: redondear(f.PrecioUnitario * pagados),
      pagados, disponibles: f.Cantidad, bloqueados: f.Bloqueados, usados: f.Usados,
      estatus: estatusDe(f),
    };
  });
  const suma = (campo: keyof Unidades): number => filas.reduce((n, f) => n + f[campo], 0);
  const primera = filas[0];
  return {
    referencia,
    encontrada:   filas.length > 0,
    estatus:      primera
      ? estatusDe({ Cantidad: suma('Cantidad'), Bloqueados: suma('Bloqueados'), Usados: suma('Usados') })
      : null,
    nombre:       texto(primera?.Nombre),
    rfc:          texto(primera?.Rfc),
    fecha_pago:   texto(primera?.PagoFecha),
    no_operacion: texto(primera?.NoOperacion),
    total:        redondear(conceptos.reduce((n, c) => n + c.importe, 0)),
    conceptos,
  };
}

export function aMovimiento(m: MovimientoSatq): MovimientoDTO {
  const [, correo, , tramite] = (m.LlaveCompuesta ?? '').split(',');
  return {
    id: m.Id, fecha: m.Fecha, cantidad: m.Cantidad,
    movimiento:    MOVIMIENTOS[m.Movimiento] ?? m.Movimiento,
    realizado_por: texto(correo),
    tramite:       texto(tramite),
    folio:         texto(m.FolioDiaHora),
    cuenta:        texto(m.Usuario),
  };
}
