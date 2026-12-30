/**
 * Types: Folio de salida (Oficialía de Partes)
 * File: src/modules/oficialia_partes/folios_salida/folio-salida.types.ts
 *
 * Número del oficio de RESPUESTA. No confundir con `oficios.folio`, que es el
 * número de control de ENTRADA.
 */

/** Folio de un oficio. Los detalles vienen de SID; son null si no se pudo consultar. */
export interface FolioSalidaDTO {
  folio_generado: string;
  fecha_hora:     string | null;
  destinatario:   string | null;
  dependencia:    string | null;
  generado_por:   string | null;
}

/** Folio del oficio y lo que puede hacer quien lo consulta. */
export interface EstadoFolioSalidaDTO {
  data:           FolioSalidaDTO | null;
  /** Le corresponde trabajar la respuesta de este oficio. */
  autorizado:     boolean;
  puede_generar:  boolean;
  /** Por qué no puede generar aunque le corresponda, o null. */
  motivo_bloqueo: string | null;
  /** Cómo saldría el folio, con #### en lugar del número. */
  ejemplo:        string | null;
}
