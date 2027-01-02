/**
 * Types: Consulta SATQ — estado de una línea de pago, en vivo
 * File: src/modules/consulta_satq/consulta-satq.types.ts
 *
 * No confundir con `modules/satq`, que hace reportes sobre ingresos ya cargados.
 */

/** Renglón que devuelve `obtenerConceptosPagados` (solo los campos que se usan). */
export interface ConceptoSatq {
  IdDetalle:      number;
  Referencia:     string;
  NoOperacion:    string | null;
  PagoFecha:      string | null;
  Rfc:            string | null;
  Nombre:         string | null;
  Concepto:       string;
  PrecioUnitario: number;
  /** Unidades que QUEDAN disponibles; SATQ la descuenta al bloquear. No es el total pagado. */
  Cantidad:       number;
  Bloqueados:     number;
  Usados:         number;
}

/** Renglón que devuelve `obtenerConceptosLog`. */
export interface MovimientoSatq {
  Id:             number;
  Fecha:          string;
  /** B = bloqueo, D = desbloqueo, U = uso. Otra letra se muestra tal cual. */
  Movimiento:     string;
  /** `idDetalle,correo de quien lo hizo,fecha[,id del trámite]` */
  LlaveCompuesta: string | null;
  FolioDiaHora:   string | null;
  Usuario:        string | null;
  Cantidad:       number;
}

/**
 * LIBRE: nada usado ni apartado. PARCIAL: queda algo, pero ya se usó o apartó una
 * parte. BLOQUEADA: no queda nada y hay unidades apartadas. QUEMADA: todo usado.
 */
export type EstatusLinea = 'LIBRE' | 'PARCIAL' | 'BLOQUEADA' | 'QUEMADA';

export interface ConceptoDTO {
  id:              number;
  concepto:        string;
  fecha_pago:      string | null;
  precio_unitario: number;
  /** precio × unidades pagadas; negativo en los renglones de subsidio */
  importe:         number;
  pagados:         number;
  disponibles:     number;
  bloqueados:      number;
  usados:          number;
  estatus:         EstatusLinea;
}

export interface LineaPagoDTO {
  referencia:   string;
  /**
   * false: SATQ no la devolvió. No prueba que falte el pago: de 240 referencias ya
   * cobradas que se probaron el 2/01/2027, su servicio omitió 4.
   */
  encontrada:   boolean;
  /** de toda la línea; null si no se encontró */
  estatus:      EstatusLinea | null;
  nombre:       string | null;
  rfc:          string | null;
  fecha_pago:   string | null;
  no_operacion: string | null;
  total:        number;
  conceptos:    ConceptoDTO[];
}

export interface MovimientoDTO {
  id:            number;
  /** hora local tal como la da SATQ, sin zona */
  fecha:         string;
  movimiento:    string;
  cantidad:      number;
  realizado_por: string | null;
  tramite:       string | null;
  folio:         string | null;
  cuenta:        string | null;
}

/** Lo que el servicio necesita de SATQ; permite probarlo sin salir a la red. */
export interface ClienteSatq {
  conceptosPagados(referencia: string): Promise<ConceptoSatq[]>;
  movimientos(conceptoId: number): Promise<MovimientoSatq[]>;
}
