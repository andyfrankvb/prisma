/**
 * Types: Carga de Datos (Reportes) — SATQ, estimación SEFIPLAN, integración SIQROO
 * File: src/modules/carga-datos/carga-datos.types.ts
 */

export interface ResumenCargaSatq {
  dry_run:            boolean;
  filas_total:        number;
  filas_nuevas:        number;
  filas_actualizadas:  number;
  filas_sin_cambio:    number;
  fecha_desde:         string | null;
  fecha_hasta:         string | null;
  hojas_procesadas:    string[];
  hojas_omitidas:      string[];
  /**
   * Filas que repiten un No_Operacion + id_Concepto que ya venía antes en el
   * mismo archivo. Solo la reporta la carga en segundo plano, que se queda
   * con la última aparición; la carga en una sola petición no las separa.
   */
  filas_repetidas_en_archivo?: number;
}

/** Vista previa / resultado de subir el extracto de SIQROO (líneas de captura de RPP). */
export interface ResumenCargaSiqroo {
  dry_run:               boolean;
  /** Filas útiles del archivo, ya sin repetidas. */
  filas_total:           number;
  filas_duplicadas:      number;
  filas_sin_fecha_firma: number;
  filas_incompletas:     number;
  /** Filas que no existían en satq_lineas_captura y se agregan. */
  filas_nuevas:          number;
  /** Filas que ya existían y se completan (fecha de firma) o pasan a 'Entrega'. */
  filas_actualizadas:    number;
  /** Filas del archivo que ya estaban igual en la base. */
  filas_sin_cambio:      number;
  /** Trámites (dsnci) que estaban 'En trámite' y pasan a 'Entrega'. */
  tramites_a_entrega:    number;
  /** Referencias de SATQ que hoy no concilian y con esta carga pasan a 'Conciliado'. */
  referencias_satq_conciliadas: number;
  /** Vínculos trámite → programa social que se agregan a programa_nci. */
  programas_nuevos:      number;
  fecha_desde:           string | null;
  fecha_hasta:           string | null;
  hojas_procesadas:      string[];
  hojas_omitidas:        string[];
}

/** Una fila del Excel de SATQ ya limpia, lista para `satq_ingresos`. */
export interface FilaSatqParseada {
  referencia:       string;
  no_operacion:     string;
  fecha_contable:   string;
  municipio:        string;
  id_concepto:      number;
  concepto:         string;
  importe:          number;
  total_referencia: number;
}

// ── Trabajos de carga en segundo plano ──────────────────────────

export type TipoTrabajoCarga   = 'satq_ingresos';
export type EstadoTrabajoCarga = 'en_cola' | 'procesando' | 'terminado' | 'error';
/** En qué va un trabajo que se está procesando. */
export type FaseTrabajoCarga   = 'leyendo' | 'comparando' | 'guardando';

/** Lo que la pantalla ve de un trabajo de carga (sin la ruta interna del archivo). */
export interface TrabajoCarga {
  id:                number;
  tipo:              TipoTrabajoCarga;
  estado:            EstadoTrabajoCarga;
  fase:              FaseTrabajoCarga | null;
  /** true = solo previsualiza; false = guarda. */
  dry_run:           boolean;
  archivo_nombre:    string | null;
  /** Para una confirmación: la previsualización de la que sale. */
  origen_trabajo_id: number | null;
  filas_leidas:      number;
  resumen:           ResumenCargaSatq | null;
  error:             string | null;
  creado_en:         string;
  actualizado_en:    string;
  terminado_en:      string | null;
}

export interface MesEstimacion {
  mes:             number;
  estimado:        number | null;
  reportado_excel: number | null;
}

export interface CargaDatosLogFila {
  id:                 number;
  tipo:               string;
  usuario_id:         number | null;
  usuario_nombre?:    string | null;
  archivo_nombre:     string | null;
  filas_nuevas:       number | null;
  filas_actualizadas: number | null;
  filas_total:        number | null;
  fecha_desde:        string | null;
  fecha_hasta:        string | null;
  estado:             string;
  detalle:            string | null;
  creado_en:          string;
}

export interface IntegracionSiqrooConfig {
  api_base_url:          string | null;
  api_key_ultimos4:      string | null;
  api_key_configurada:   boolean;
  activo:                boolean;
  ultima_sincronizacion: string | null;
  ultimo_estado:         string | null;
  ultimo_detalle:        string | null;
}
