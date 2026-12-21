/**
 * Shared frontend types
 * File: src/frontend/types.ts
 */

export type RolUsuario = 'OFICIAL' | 'ENCARGADO' | 'JURIDICO' | 'SECRETARIA' | 'DIRECTOR' | 'SUPERADMIN' | 'OPERATIVO' | 'PARTICULAR';

export type EstatusOficio =
  | 'RECIBIDO'
  | 'ASIGNADO'
  | 'EN_REVISION'
  | 'EN_RECONSIDERACION'
  | 'VOBO_APROBADO'
  | 'FINALIZADO';

export type TipoUnidad = 'DIRECCION_GENERAL' | 'DIRECCION' | 'DELEGACION';

export interface AuthUser {
  id:          number;
  nombre:      string;
  email:       string;
  rol:         RolUsuario;
  oficina_id:  number;
  oficina_nombre: string;
  unidad_tipo: TipoUnidad; // tipo de unidad del usuario — routing sin depender de IDs
}

export interface Oficio {
  id:                    number;
  folio:                 string;
  remitente:             string;
  dependencia_origen:    string;
  unidad_interna?:       string | null;
  numero_oficio_origen?: string | null;
  /** Por dónde entró el oficio: VENTANILLA o CORREO_ELECTRONICO. */
  via_recepcion?:        string | null;
  correo_origen?:        string | null;
  correo_destino?:       string | null;
  fecha_oficio?:         string | null;
  dirigido_a_id:         number;
  oficial_registro_id:   number;
  oficina_registro_id:   number;
  fecha_registro:        string;   // ISO string
  descripcion_solicitud: string;
  tiene_termino:         boolean;
  fecha_vencimiento:     string | null;
  /** Cómo se capturó el plazo: por fecha límite, o por horas desde el ingreso. */
  termino_tipo?:         'FECHA' | 'HORAS' | null;
  /** Cuántas horas dura el plazo, de 1 a 24, cuando va por horas. */
  termino_horas?:        number | null;
  /** Instante exacto en que se agota el plazo. Lo calcula la base. */
  vence_en?:             string | null;
  pdf_original_path:     string | null;
  estatus:               EstatusOficio;
  // SIQROO
  siqroo_aplica?:          boolean;
  siqroo_control_interno?: string | null;
  siqroo_boleta_url?:      string | null;
  siger_aplica?:           boolean;
  siger_control_interno?:  string | null;
  /** Oficio informativo: se cierra sin pasar por el flujo de contestación. */
  de_conocimiento?:         boolean;
  de_conocimiento_en?:      string | null;
  /** Solo la Dirección Jurídica ve la casilla. Lo calcula el servidor. */
  puede_de_conocimiento?:   boolean;
  /**
   * El usuario responde por el área donde vive hoy el oficio —es su titular o su
   * encargado—. Ser encargado se sabe de forma global; esto lo dice por oficio,
   * que es lo que hace falta desde que un área conserva la vista de lo que mandó.
   */
  es_de_mi_area?:           boolean;
  /** ¿El oficio está en la bandeja de quien consulta, ahora mismo? */
  en_mi_bandeja?:           boolean;
  /** ¿Quien consulta es el encargado configurado de la unidad destinataria? */
  soy_encargado_del_area?:  boolean;
  /** ¿Puede corregir los datos que capturó la oficialía? Falso si ya finalizó. */
  puede_corregir?:          boolean;
  /** El encargado del área que lo tiene puede turnarlo a otra. Lo calcula el servidor. */
  puede_turnar?:            boolean;
  /**
   * Puede solicitar información a otra área sobre este oficio. Más abierto que
   * turnar: el analista que lo trabaja también puede, porque es quien descubre
   * que le falta algo. Lo calcula el servidor; la pantalla no lo deduce.
   */
  puede_solicitar?:         boolean;
  /**
   * Llegó turnado y el área todavía no lo recibe. Hasta que lo acepte puede
   * regresarlo; después, la salida es turnarlo por no competencia.
   */
  puede_aceptar_turno?:     boolean;
  /** Llegó por un turno y sigue sin aceptarse: se puede regresar a quien lo mandó. */
  puede_devolver_turno?:    boolean;
  /** Llegó a esta área desde otra, no lo capturó su propia oficialía. */
  llego_de_otra_area?:      boolean;
  /** Cuántos turnos trajeron este oficio al área que lo tiene hoy. */
  turnos_recibidos?:        number;
  /** Delegatorios de este oficio que ninguna área ha contestado todavía. */
  delegatorios_pendientes?: number;
  /** El último turno que lo trajo aquí fue una devolución por competencia. */
  llego_por_devolucion?:    boolean;
  /** Marcado en SIGER sin delegatorio a una delegación: no puede cerrarse. */
  siger_sin_delegatorio?:   boolean;
  /** El folio real electrónico ya se incorporó a SIQROO. */
  fre_incorporado?:         boolean;
  fre_incorporado_en?:      string | null;
  /** FRE marcado sin delegatorio a la Dirección de Informática: no puede cerrarse. */
  fre_sin_delegatorio?:     boolean;
  /** El asunto lo resuelve la Dirección General: la delegación avanzó y lo mandó. */
  resolucion?:              boolean;
  resolucion_en?:           string | null;
  /** true si el usuario actual puede mandarlo como resolución a la Dirección General. */
  puede_marcar_resolucion?: boolean;
  /** Búsqueda de testamentos: plazo fijo de 3 días hábiles en dos etapas. */
  testamento?:              boolean;
  testamento_en?:           string | null;
  testamento_vence_delegaciones?: string | null;
  testamento_vence_encargado?:    string | null;
  /** Marcado como testamento sin delegatorio a ninguna delegación. */
  testamento_sin_delegatorio?:    boolean;
  // computed by API
  dias_restantes?:       number | null;
  /** Horas que faltan, solo cuando el término se capturó en horas. */
  horas_restantes?:      number | null;
  /**
   * Lo regresaron a corregir desde arriba —la Directora General, la carga del
   * firmado—, así que le toca al encargado que lo aprobó y no al analista que lo
   * redactó. Se levanta sola al subir la versión corregida.
   */
  reconsideracion_al_encargado?: boolean;
  /**
   * Hay un proyecto de contestación guardado. Lo dice el servidor mirando el
   * archivo, no el estatus: un oficio turnado vuelve a RECIBIDO y aun así puede
   * traer el borrador que redactó la otra área. Al firmar se borra y esto pasa a
   * ser falso.
   */
  tiene_proyecto?:       boolean;
  /** true si el usuario actual puede dar el VoBo / reconsiderar este oficio */
  puede_vobo?:           boolean;
  /** true si el usuario actual puede subir el firmado y finalizar este oficio */
  puede_finalizar?:      boolean;
  /** Es quien da el visto bueno en su área, aunque ahora esté bloqueado. */
  es_aprobador?:         boolean;
  /**
   * Puede regresar el oficio a corregir. Alcanza a más gente que aprobar: el
   * aprobador, el titular del área —la Directora General en lo suyo— y quien
   * tiene la carga del firmado, que es el último en verlo antes de que salga.
   */
  puede_reconsiderar?:   boolean;
  /** Por qué no se puede cerrar todavía, dicho con palabras. Vacío si no hay freno. */
  bloqueo?:              string | null;
  /** el oficio está esperando la firma de la Dirección General */
  en_pase_firma?:        boolean;
  /**
   * Qué paso del flujo espera una acción del usuario actual en este oficio.
   * Vacío si ahora mismo le toca a alguien más, o si ya está cerrado.
   */
  mi_paso?:              'ASIGNAR' | 'REDACTAR' | 'VISTO_BUENO' | 'FIRMAR' | null;
  /** true si el usuario actual puede mandarlo a firma de la Dirección General */
  puede_mandar_firma?:   boolean;
  /** true si el usuario actual puede regresarlo al área sin firmarlo */
  puede_devolver_pase_firma?: boolean;
  /** por qué lo regresó la Dirección General la última vez, si pasó */
  pase_firma_devuelto_motivo?: string | null;
  /** delegación a la que corresponde el oficio (según el "dirigido a") */
  delegacion_nombre?:    string | null;
  /** nombre del usuario que tiene el oficio en su bandeja ahora */
  en_bandeja_de?:        string | null;
  // ── Usuarios del oficio (para el panel de detalle) ──
  dirigido_a_nombre?:    string | null;
  /** A quién iba dirigido el documento, aunque después se haya turnado. */
  dirigido_a_original_nombre?: string | null;
  dirigido_a_rol?:       RolUsuario | null;
  abogado_nombre?:       string | null;
  encargado_nombre?:     string | null;
  ingresado_por_nombre?: string | null;
  vobo_por_nombre?:      string | null;
  secretaria_nombre?:    string | null;
  /** fecha/hora en que se subió el documento firmado (paso a FINALIZADO) */
  fecha_firmado?:        string | null;
}

export interface Abogado {
  id:     number;
  nombre: string;
  email:  string;
  cargo?: string | null;
  oficina_nombre?: string | null;
  /**
   * Solo al pedir candidatos para asignar un oficio: 0 si el analista está
   * designado en el área del oficio, 1 si viene de otra que el encargado dirige.
   * Ordena la lista y le dice a la pantalla cuándo nombrar el área de dónde sale.
   */
  orden_area?: number;
}

export interface AsignacionJuridica {
  id:               number;
  oficio_id:        number;
  abogado_id:       number;
  asignado_por_id:  number;
  fecha_asignacion: string;
  observaciones:    string | null;
}

export interface GestionContestacion {
  id:                       number;
  oficio_id:                number;
  proyecto_url:             string | null;
  escaneo_firmado_url:      string | null;
  vobo_encargado:           boolean;
  fecha_vobo:               string | null;
  subido_por_secretaria_id: number | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: { total: number; page: number; limit: number };
}

// ── Módulos ───────────────────────────────────────────────────

export interface Modulo {
  id:            number;
  clave:         string;
  nombre_display: string;
  descripcion:   string | null;
  activo:        boolean;
  orden:         number;
}

export interface ModuloConEstado extends Modulo {
  habilitado:  boolean;
  asignado_en: string | null;
  /**
   * Solo del Visor de Documentos: "Ver detalles" — la transcripción, el
   * dictamen y las observaciones del proveedor. Confidencial, se concede aparte
   * de dar el módulo.
   */
  ver_observaciones: boolean;
  /** Solo del Visor: generar y corregir transcripciones. Requiere ver_observaciones. */
  generar_transcripcion: boolean;
  /** Solo del Visor: usar la barra "Digitalizaciones" para acotar las búsquedas. */
  filtrar_digitalizacion: boolean;
  /** Solo del Visor: descargar documentos y rangos de Libros. */
  puede_descargar: boolean;
  /** Solo del Visor: ids de oficinas que puede revisar; null = todas. */
  delegaciones_permitidas: number[] | null;
  /** Solo del Visor: claves de digitalizaciones que puede ver; null = todas. */
  campanias_permitidas: string[] | null;
  /**
   * Solo del Visor de Documentos: si esta persona puede generar el dictamen de
   * versión en Inscripciones. Se concede aparte de dar el módulo.
   */
  generar_dictamen: boolean;
}

export interface ResumenModulo {
  id:          number;
  clave:       string;
  nombre:      string;
  orden:       number;
  activos:     number | null;
  pendientes:  number | null;
  alertas:     number | null;
  error?:      string;
}

// ── Eventos ───────────────────────────────────────────────────

export type EstadoEvento = 'ABIERTO' | 'CERRADO';
export type EstadoTarea  = 'PENDIENTE' | 'EN_PROGRESO' | 'COMPLETADA' | 'EN_REVISION' | 'EN_REVISION_DG' | 'DEVUELTO' | 'DEVUELTO_DG' | 'FINALIZADO' | 'CANCELADA';

export interface TareaEvento {
  id:                  number;
  evento_id:           number;
  titulo:              string;
  descripcion:         string | null;
  asignado_a_id:       number;
  asignado_a_nombre:   string;
  reasignado_a_id:     number | null;
  reasignado_a_nombre: string | null;
  estado:              EstadoTarea;
  /** Opcional: una actividad puede repartirse sin plazo. */
  fecha_programada:    string | null;
  fecha_compromiso:    string | null;
  /** Por qué se canceló. Solo viene con estado CANCELADA. */
  motivo_cancelacion?: string | null;
  fecha_actualizacion: string;
  vencida:             boolean;
  proxima_a_vencer:    boolean;
  /**
   * Equipo que elabora la actividad, además del responsable. Vacío cuando la
   * trabaja una sola persona, y también para la Dirección General, que no ve
   * quién la trabaja sino el área.
   */
  colaboradores?:      { id: number; nombre: string }[];
}

export interface EventoResumen {
  id:                 number;
  titulo:             string;
  descripcion:        string | null;
  estado:             EstadoEvento;
  fecha_creacion:     string;
  fecha_cierre:       string | null;
  fecha_programada:   string | null;
  creado_por_id?:     number;
  responsable_id?:    number | null;
  total_tareas:       number;
  tareas_pendiente:   number;
  tareas_en_progreso: number;
  tareas_completada:  number;
  tareas_vencidas:    number;
  tareas_proximas:    number;
  /** Título del último avance enviado — el "en qué va" que los contadores no dicen. */
  ultimo_avance?:     string | null;
  ultimo_avance_en?:  string | null;
  /** Prioridad manual en la lista: menor valor, más arriba. */
  orden?:             number | null;
  /** Si esta persona puede cambiar la prioridad del evento. */
  puede_ordenar?:     boolean;
  /** Lugares que se movió hace poco: positivo subió, negativo bajó, 0 sin cambio reciente. */
  movimiento?:        number;
}

export interface RegistroHistorial {
  id:            number;
  tarea_id:      number;
  autor_id:      number;
  autor_nombre:  string;
  tipo:          'AVANCE' | 'DEVOLUCION' | 'APROBACION_N1' | 'APROBACION_N2' | 'REASIGNACION';
  contenido:     string | null;
  documento_url: string | null;
  creado_en:     string;
}

export interface EventoDetalle {
  id:               number;
  titulo:           string;
  descripcion:      string | null;
  estado:           EstadoEvento;
  fecha_creacion:   string;
  fecha_cierre:     string | null;
  fecha_programada: string | null;
  responsable_id?:    number | null;
  responsable_nombre?: string | null;
  es_responsable?:    boolean;
  justificacion_cierre?: string | null;
  cerrado_por_id?:       number | null;
  cerrado_por_nombre?:   string | null;
  tareas:           TareaEvento[];
  directores_participantes?: { id: number; nombre: string }[];
  /** true en los eventos de la Dirección General; false en el evento propio de
   *  un director de área, donde los participantes son su equipo operativo. */
  requiere_aprobacion_dg?: boolean;
}

// ── Configuración de Flujos ───────────────────────────────────

export interface ConfiguracionFlujo {
  modulo_clave:           string;
  modulo_nombre:          string;
  rol_flujo:              string;
  usuario_id:             number | null;
  usuario_nombre:         string | null;
  usuario_email:          string | null;
  usuario_rol:            RolUsuario | null;
  actualizado_en:         string | null;
  actualizado_por_nombre: string | null;
  regla_compatibilidad:   { rol_sistema_requerido: string; unidad_tipo_requerida?: string; descripcion: string };
}

export interface UsuarioDisponible {
  id:           number;
  nombre:       string;
  email:        string;
  rol:          RolUsuario;
  unidad_nombre: string;
}

// ── SATQ — ingresos y conciliación con RPP ──────────────────────

export interface SatqDetalleFila {
  id:                number;
  referencia:        string;
  no_operacion:      string;
  fecha_contable:    string;
  municipio:         string;
  id_concepto:       number;
  concepto:          string;
  importe:           number;
  total_referencia:  number;
  conciliado:        boolean;
  programa:          string;
  tipo_acto:         string;
  es_subsidio:       boolean;
  /** 'Conciliado' | 'En trámite en RPP' | 'Cancelado en RPP' | 'No ha ingresado a RPP' */
  estatus_conciliacion: string;
  /** delegación de RPP (Benito Juárez, Playa del Carmen, Cozumel, Othón P. Blanco); null si no está en RPP */
  delegacion:        string | null;
}

export interface SatqConcepto {
  id_concepto: number;
  concepto:    string;
}

export interface SatqDetalleResponse {
  data: SatqDetalleFila[];
  meta: { total: number; page: number; limit: number; suma_importe: number };
}

export interface ConceptoResumenSatq {
  id_concepto: number | null;
  concepto:    string;
  monto:       number;
  cantidad:    number;
}

export interface MunicipioResumenSatq {
  municipio: string;
  monto:     number;
  cantidad:  number;
  monto_anio_anterior: number | null;
  pct_variacion_anio_anterior: number | null;
}

export interface DelegacionResumenSatq {
  delegacion: string;
  monto:      number;
  cantidad:   number;
}

export interface ConciliacionResumenSatq {
  conciliado:           number;
  en_tramite_rpp:        number;
  cancelado_rpp:         number;
  no_ingresado_rpp:      number;
  pct_conciliado:        number;
  pct_en_tramite_rpp:    number;
  pct_cancelado_rpp:     number;
  pct_no_ingresado_rpp:  number;
  monto_conciliado:        number;
  monto_en_tramite_rpp:     number;
  monto_cancelado_rpp:      number;
  monto_no_ingresado_rpp:   number;
}

export interface ComparativoAnioAnteriorSatq {
  periodo:       { desde: string; hasta: string };
  ingreso_total: number;
  pct_variacion: number | null;
}

export interface DesgloseCategoriaSatq {
  categoria:      string;
  cargo_bruto:    number;
  subsidio:       number;
  neto:           number;
  pct_subsidiado: number;
  cantidad:       number;
  tramites_rpp_cargo:    number;
  tramites_rpp_subsidio: number;
  neto_anio_anterior: number | null;
  pct_variacion_anio_anterior: number | null;
}

export interface ComparativoAnualSatq {
  anio:              number;
  cargo_bruto:       number | null;
  subsidio:          number | null;
  ingreso_neto:      number | null;
  tiene_datos_satq:  boolean;
  rango_satq:        { desde: string; hasta: string } | null;
  tramites_rpp:      number;
  rango_rpp:         { desde: string; hasta: string } | null;
}

export interface DiagnosticoDiaSatq {
  fecha:         string;
  total:         number;
  sin_match:     number;
  pct_sin_match: number;
}

export interface DiagnosticoConceptoSatq {
  id_concepto:      number | null;
  concepto:         string;
  total:            number;
  sin_match:        number;
  pct_sin_match:    number;
  monto_sin_match:  number;
}

export interface DiagnosticoConciliacionSatq {
  periodo:      { desde: string; hasta: string };
  por_dia:      DiagnosticoDiaSatq[];
  por_concepto: DiagnosticoConceptoSatq[];
}

export interface EstimacionMesSatq {
  anio:     number;
  mes:      number;
  estimado: number;
  reportado_excel: number | null;
  recaudado_bd:    number | null;
  diferencia_bd_vs_estimado: number | null;
  pct_diferencia_bd_vs_estimado: number | null;
  es_decremento: boolean;
  diferencia_bd_vs_excel: number | null;
  monto_subsidios: number | null;
  gran_total: number | null;
  diferencia_gran_total_vs_estimado: number | null;
  pct_diferencia_gran_total_vs_estimado: number | null;
}

export interface EscenarioAnualSatq {
  proyeccion_restante: number;
  total_anual:         number;
  diferencia_vs_meta_anual: number;
  pct_vs_meta_anual:        number;
}

export interface ProyeccionAnualSatq {
  anio: number;
  meses_con_datos: number;
  meses_restantes: number;
  recaudado_acumulado: number;
  estimado_transcurrido: number;
  deficit_acumulado: number;
  pct_variacion_promedio: number;
  estimado_restante: number;
  estimado_total_anual: number;
  escenario_meta:      EscenarioAnualSatq;
  escenario_tendencia: EscenarioAnualSatq;
  monto_necesario_resto_anio: number;
  pct_necesario_sobre_estimado_restante: number;
}

export interface ResumenSatq {
  periodo:             { desde: string; hasta: string };
  ingreso_total:       number;
  /** ingreso_total + monto_subsidios — valor total del trabajo de RPP, cobrado o subsidiado */
  ingreso_bruto:       number;
  total_referencias:   number;
  monto_subsidios:     number;
  pct_subsidios:       number;
  tramites_rpp:        number;
  tramites_subsidiados: number;
  pct_conciliado:      number;
  referencias_conciliadas: number;
  monto_no_conciliado: number;
  alerta_conciliacion: boolean;
  conciliacion:        ConciliacionResumenSatq;
  comparativo_anio_anterior: ComparativoAnioAnteriorSatq;
  top_conceptos:       ConceptoResumenSatq[];
  por_municipio:       MunicipioResumenSatq[];
  por_delegacion:      DelegacionResumenSatq[];
  por_programa:        DesgloseCategoriaSatq[];
  por_tipo_acto:       DesgloseCategoriaSatq[];
}

// ── FRE (Folio Registral Electrónico) ───────────────────────────

export interface TipoFolioResumen {
  tipo_folio: string;
  cantidad:   number;
  pct:        number;
}

export interface OficinaFolioResumen {
  oficina:  string;
  cantidad: number;
  pct:      number;
}

export interface AnioFolioResumen {
  anio:     number;
  cantidad: number;
  por_tipo: Record<string, number>;
}

export interface CruceOficinaTipo {
  oficina:    string;
  tipo_folio: string;
  cantidad:   number;
}

export interface ComparativoAnioFolio {
  anio:          number;
  cantidad:      number;
  anio_anterior: number;
  cantidad_anio_anterior: number | null;
  pct_variacion: number | null;
}

export interface ResumenFre {
  filtros: {
    anio_desde: number | null;
    anio_hasta: number | null;
    tipo_folio: string | null;
    oficina:    string | null;
  };
  total_folios:      number;
  folios_sin_anio:   number;
  oficinas_activas:  number;
  comparativo_anio_anterior: ComparativoAnioFolio | null;
  por_tipo:      TipoFolioResumen[];
  por_oficina:   OficinaFolioResumen[];
  tendencia_anual: AnioFolioResumen[];
  cruce_oficina_tipo: CruceOficinaTipo[];
}

export interface FreDetalleFila {
  id:            number;
  fre:           string;
  tipo_folio:    string;
  oficina:       string;
  anio:          number | null;
  fecha:         string | null;
  razon_social:  string | null;
}

export interface FreDetalleResponse {
  data: FreDetalleFila[];
  meta: { total: number; page: number; limit: number };
}

// ── Universo de Actos Registrales (RPPC) ─────────────────────────

export interface TipoTramiteResumen {
  tipo_tramite: string;
  cantidad:     number;
  pct:          number;
}

export interface ActoResumen {
  acto:     string;
  des_acto: string;
  cantidad: number;
  pct:      number;
}

export interface OficinaActoResumen {
  oficina:  string;
  cantidad: number;
  pct:      number;
}

export interface EstatusActoResumen {
  estatus_acto: string;
  cantidad:     number;
  pct:          number;
}

export interface AnioActoResumen {
  anio:     number;
  cantidad: number;
  por_tipo: Record<string, number>;
}

export interface ComparativoAnioActo {
  anio:          number;
  cantidad:      number;
  anio_anterior: number;
  cantidad_anio_anterior: number | null;
  pct_variacion: number | null;
}

export interface ResumenActos {
  filtros: {
    anio_desde:   number | null;
    anio_hasta:   number | null;
    mes_desde:    number | null;
    mes_hasta:    number | null;
    tipo_tramite: string | null;
    acto:         string | null;
    oficina:      string | null;
    estatus_acto: string | null;
  };
  total_actos:  number;
  actos_acervo: number;
  pct_acervo:   number;
  oficinas_activas: number;
  comparativo_anio_anterior: ComparativoAnioActo | null;
  por_tipo:     TipoTramiteResumen[];
  top_actos:    ActoResumen[];
  por_oficina:  OficinaActoResumen[];
  por_estatus:  EstatusActoResumen[];
  tendencia_anual: AnioActoResumen[];
}

export interface ActoCatalogoFila {
  acto:         string;
  des_acto:     string;
  tipo_tramite: string;
  cantidad:     number;
}

export interface ActoDetalleFila {
  id:             number;
  id_origen:      number | null;
  acto:           string;
  des_acto:       string;
  tipo_tramite:   string;
  fecha_registro: string | null;
  anio:           number | null;
  es_acervo:      boolean;
  oficina:        string;
  fre:            string | null;
  estatus_acto:   string | null;
}

export interface ActoDetalleResponse {
  data: ActoDetalleFila[];
  meta: { total: number; page: number; limit: number };
}

// ── Productividad por Delegación ─────────────────────────────────

export interface ProductividadDelegacionResumen {
  delegacion:              string;
  ingresados:              number;
  terminados:              number;
  firmadas:                number;
  rechazadas:              number;
  dias_atencion_promedio:  number | null;
  pendiente_total:         number;
}

export interface ResumenProductividad {
  filtros: {
    delegacion: string | null;
    desde:      string | null;
    hasta:      string | null;
    categoria:  'certificacion' | 'inscripcion' | null;
  };
  data: ProductividadDelegacionResumen[];
}

export interface ProductividadMensualFila {
  anio:     number;
  mes:      number;
  cantidad: number;
}

export interface DistribucionFila {
  etiqueta: string;
  cantidad: number;
}

export interface BandejaResumen {
  total:      number;
  por_mes:    ProductividadMensualFila[];
  por_etapa:  DistribucionFila[];
  por_tipo:   DistribucionFila[];
  por_origen: DistribucionFila[];
}

export interface TerminadosResumen {
  total:                   number;
  dias_atencion_promedio:  number | null;
  por_mes:                 ProductividadMensualFila[];
  por_estatus:             DistribucionFila[];
  por_origen:              DistribucionFila[];
  por_tipo_solicitud:      DistribucionFila[];
}

export interface ProductividadDetalleFila {
  id:                 number;
  nci:                string;
  fecha_ingreso:      string;
  fecha_firma?:       string | null;
  delegacion:         string;
  acto?:              string | null;
  des_acto?:          string | null;
  etapa?:             string | null;
  estatus?:           string | null;
  estatus_solicitud?: string | null;
  dias_en_bandeja?:   number | null;
  dias_atencion?:     number | null;
  origen?:            string | null;
  notario?:           string | null;
  no_notaria?:        string | null;
  solicitante?:       string | null;
  folio?:             string | null;
  fre?:               string | null;
  oficialia?:         string | null;
  asignado_a?:        string | null;
}

export interface ProductividadDetalleResponse {
  data: ProductividadDetalleFila[];
  meta: { total: number; page: number; limit: number };
}

export interface RezagoBucket {
  bucket:        string;
  certificacion: number;
  inscripcion:   number;
  total:         number;
}

export interface AvanceRezago {
  mismo_mes:               number;
  de_rezago:               number;
  mismo_mes_pct:           number;
  de_rezago_pct:           number;
  mismo_mes_certificacion: number;
  mismo_mes_inscripcion:   number;
  de_rezago_certificacion: number;
  de_rezago_inscripcion:   number;
}

export interface RezagoResumen {
  antiguedad: RezagoBucket[];
  avance:     AvanceRezago;
}

// ── Programas Sociales ───────────────────────────────────────────

export interface ProgramaCatalogoFila {
  programa:   string;
  tramites:   number;
  pendientes: number;
  recaudado:  number;
}

export interface ProgramaResumenFila {
  programa:                string;
  ingresados:              number;
  terminados:              number;
  firmadas:                number;
  rechazadas:              number;
  dias_atencion_promedio:  number | null;
  pendiente_total:         number;
  recaudado:               number;
  subsidio:                number;
  pct_conciliado:          number;
}

export interface ResumenProgramasSociales {
  filtros: {
    programa:   string | null;
    delegacion: string | null;
    desde:      string | null;
    hasta:      string | null;
    categoria:  'certificacion' | 'inscripcion' | null;
  };
  data: ProgramaResumenFila[];
}

export interface BandejaProgramaResumen {
  total:      number;
  por_mes:    ProductividadMensualFila[];
  por_etapa:  DistribucionFila[];
  por_tipo:   DistribucionFila[];
  por_origen: DistribucionFila[];
}

export interface TerminadosProgramaResumen {
  total:                   number;
  dias_atencion_promedio:  number | null;
  por_mes:                 ProductividadMensualFila[];
  por_estatus:             DistribucionFila[];
  por_origen:              DistribucionFila[];
  por_tipo_solicitud:      DistribucionFila[];
}

export interface SerieMensualMontoFila { anio: number; mes: number; monto: number }
export interface DistribucionMontoFila { etiqueta: string; cantidad: number; monto: number }

export interface DineroProgramaResumen {
  total_lineas:              number;
  recaudado:                 number;
  subsidio:                  number;
  pct_conciliado:            number;
  por_mes:                   SerieMensualMontoFila[];
  por_estatus_conciliacion:  DistribucionMontoFila[];
}

export interface RezagoProgramaResumen {
  antiguedad: RezagoBucket[];
  avance:     AvanceRezago;
}

export interface ProgramasDetalleFila {
  id:                     number;
  nci?:                   string;
  fecha_ingreso?:         string;
  fecha_firma?:           string | null;
  delegacion?:            string | null;
  acto?:                  string | null;
  des_acto?:              string | null;
  etapa?:                 string | null;
  estatus?:               string | null;
  estatus_solicitud?:     string | null;
  dias_en_bandeja?:       number | null;
  dias_atencion?:         number | null;
  origen?:                string | null;
  notario?:               string | null;
  no_notaria?:            string | null;
  solicitante?:           string | null;
  folio?:                 string | null;
  fre?:                   string | null;
  oficialia?:             string | null;
  asignado_a?:            string | null;
  referencia?:            string;
  no_operacion?:          string;
  fecha_contable?:        string;
  municipio?:             string;
  concepto?:              string;
  importe?:               number;
  es_subsidio?:           boolean;
  estatus_conciliacion?:  string;
}

export interface ProgramasDetalleResponse {
  data: ProgramasDetalleFila[];
  meta: { total: number; page: number; limit: number };
}

// ── Carga de Datos (Reportes) ───────────────────────────────────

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

// ── Máquinas ─────────────────────────────────────────────────────

export interface Maquina {
  id_maquina:     number;
  numero_maquina: string;
  oficina:        string;
  libre:          boolean;
  fecha_registro: string;
}

/** Alta y edición usan el mismo payload — la edición reemplaza el recurso completo. */
export interface MaquinaPayload {
  numero_maquina: string;
  oficina:        string;
  libre:          boolean;
}

// ── Consulta Pública SIQROO ────────────────────────────────────────

/**
 * Una fila del histórico de búsquedas — migrado desde SID (`consulta_publica`).
 * Esquema limpio: sin `nombres`/`apellido` (redundantes con `nombre_completo`),
 * sin `usuario`/`tramite` (redundantes con `tipo_usuario`) ni `fecha_registro`
 * (duplicado de `hora_busqueda` con desfase de huso horario) — ver
 * consultas.types.ts en el backend para el detalle verificado contra la BD real.
 */
export interface Consulta {
  id:              number;
  /** Id del registro en SID, cuando esta fila vino de la migración de datos. `null` si nació en PRISMA. */
  origen_id:       number | null;
  nombre_completo: string;
  codigo_acceso:   string;
  busqueda:        Record<string, string | number | boolean | null>;
  filtro_busqueda: string | null;
  tipo_usuario:    string | null;
  /** Código de oficina — texto, igual que la columna real (no es un id numérico). */
  oficina:         string | null;
  folio:           string | null;
  estado_contador: string | null;
  hora_busqueda:   string;
}

export interface ConsultasMeta {
  current_page: number;
  per_page:     number;
  total:        number;
  last_page:    number;
  from:         number | null;
  to:           number | null;
}

export interface ConsultasResponse {
  data: Consulta[];
  meta: ConsultasMeta;
}

// ── Integración con la API de Consulta Pública (SID) ──────────────

/** Estado de la sincronización que trae a PRISMA lo que el kiosco sigue registrando en SID. */
export interface EstadoIntegracionConsultas {
  activo:                boolean;
  api_base_url:          string | null;
  ultima_sincronizacion: string | null;
  ultimo_estado:         string | null;
  ultimo_detalle:        string | null;
  /** Búsquedas ya guardadas en PRISMA. */
  total_local:           number;
  /** Id de SID más alto guardado. */
  ultimo_origen_id:      number;
  /** Marca de agua: por debajo de este id el histórico está completo, sin huecos. */
  origen_id_continuo:    number;
}

export interface ResultadoSyncConsultas {
  estado:  'exitoso' | 'error' | 'omitido';
  detalle: string;
}

/**
 * Una entrada de la bitácora del evento.
 *
 * Dos orígenes en una sola línea de tiempo: los COMENTARIOS que se escriben en
 * el evento, y los AVANCES que manda quien trabaja cada actividad al enviarla
 * a revisión. Los avances no se escriben aquí: llegan del trabajo real.
 */
export interface EntradaBitacoraEvento {
  id:            number;
  tipo:          'COMENTARIO' | 'AVANCE';
  contenido:     string | null;
  /** Solo en los avances; nulo en los enviados antes de que el título existiera. */
  titulo:        string | null;
  /** Actividad de la que viene el avance. */
  tarea_id:      number | null;
  tarea_titulo:  string | null;
  documento_url: string | null;
  creado_en:     string;
  autor_nombre:  string;
  autor_rol:     string;
}

// ── Catálogo de Vigilancia y Alertas ─────────────────────────────

export type TipoSujetoVigilado = 'PERSONA' | 'EMPRESA';

export interface SujetoVigilado {
  id:                  number;
  nombre_razon_social: string;
  nombre_normalizado:  string;
  tipo:                TipoSujetoVigilado;
  activo:              boolean;
  creado_por:          number;
  fecha_creacion:      string;
}

export interface CrearSujetoVigiladoPayload {
  nombre_razon_social: string;
  tipo:                TipoSujetoVigilado;
}

export interface EditarSujetoVigiladoPayload {
  nombre_razon_social?: string;
  tipo?:                TipoSujetoVigilado;
}

export interface AlertaConsultaConDetalle {
  id:                         number;
  consulta_id:                number;
  sujeto_vigilado_id:         number;
  coincidencia_detectada:     string;
  fecha_alerta:               string;
  leido:                      boolean;
  sujeto_nombre_razon_social: string;
  sujeto_tipo:                TipoSujetoVigilado;
  consulta_nombre_completo:   string;
  consulta_codigo_acceso:     string;
  consulta_hora_busqueda:     string;
}

export interface AlertasConsultaResponse {
  data: AlertaConsultaConDetalle[];
  meta: ConsultasMeta;
}

// ── Tickets ───────────────────────────────────────────────────
//
// Migrado desde SID (src/app/views/pages/tickets/tickets.component.ts,
// backend/app/Http/Controllers/TicketController.php). Valores en
// MAYÚSCULAS, igual convención que el resto de catálogos de PRISMA.

export type TipoTicket      = 'APERTURA' | 'MODIFICACION';
export type EstadoTicket    = 'NUEVO' | 'ABIERTO' | 'EN_PROCESO' | 'EN_ESPERA' | 'RESUELTO' | 'CERRADO';
export type UrgenciaTicket  = 'URGENTE' | 'MEDIA' | 'BAJA' | 'INDEFINIDA';
export type PrioridadTicket = 'ALTA' | 'MEDIA' | 'BAJA';
export type ImpactoTicket   = 'ALTO' | 'MEDIO' | 'BAJO';
export type CategoriaTicket =
  | 'TRASPASO_FOLIO' | 'REPOSICION' | 'CARGA_ACTO'
  | 'UNIFICACION_FOLIO' | 'ACTUALIZACION_IMAGEN' | 'INTEGRACION';

/**
 * Valores que solo existen en tickets históricos migrados de SID (15 años de
 * captura libre) — un ticket nuevo nunca los recibe, pero hay que poder
 * pintarlos: son miles de filas reales, no ruido. Ver ticket.dto.ts en el
 * backend para el detalle completo.
 */
export type UrgenciaTicketHistorica  = UrgenciaTicket | 'MUY_URGENTE' | 'ALTA';
export type PrioridadTicketHistorica = PrioridadTicket | 'URGENTE';
export type ImpactoTicketHistorica   = ImpactoTicket | 'MUY_ALTO';

export interface CategoriaTicketOpcion {
  value: CategoriaTicket;
  label: string;
  rol_asignado: string;
}

/** Estados en los que se admite `solucion` — EN_PROCESO como avance, CERRADO como definitiva. */
export const ESTADOS_CON_SOLUCION_TICKET: EstadoTicket[] = ['EN_PROCESO', 'CERRADO'];

export const TIPO_TICKET_LABEL: Record<TipoTicket, string> = {
  APERTURA:     'Apertura de folio',
  MODIFICACION: 'Modificación de datos',
};

export const ESTADO_TICKET_LABEL: Record<EstadoTicket, string> = {
  NUEVO:      'Nuevo',
  ABIERTO:    'Abierto',
  EN_PROCESO: 'En Proceso',
  EN_ESPERA:  'En Espera',
  RESUELTO:   'Resuelto',
  CERRADO:    'Cerrado',
};

export const URGENCIA_TICKET_LABEL: Record<UrgenciaTicketHistorica, string> = {
  URGENTE:     'Urgente',
  MUY_URGENTE: 'Muy urgente',
  ALTA:        'Alta',
  MEDIA:       'Mediana',
  BAJA:        'Baja',
  INDEFINIDA:  'Indefinida',
};

export const PRIORIDAD_TICKET_LABEL: Record<PrioridadTicketHistorica, string> = {
  URGENTE: 'Urgente',
  ALTA:    'Alta',
  MEDIA:   'Media',
  BAJA:    'Baja',
};

export const IMPACTO_TICKET_LABEL: Record<ImpactoTicketHistorica, string> = {
  MUY_ALTO: 'Muy alto',
  ALTO:     'Alto',
  MEDIO:    'Medio',
  BAJO:     'Bajo',
};

export const CATEGORIAS_TICKET_OPCIONES: CategoriaTicketOpcion[] = [
  { value: 'TRASPASO_FOLIO',       label: 'Traspaso de folio',        rol_asignado: 'Director Jurídico' },
  { value: 'REPOSICION',           label: 'Reposición',               rol_asignado: 'Director Jurídico' },
  { value: 'CARGA_ACTO',           label: 'Carga de acto',            rol_asignado: 'Director Jurídico' },
  { value: 'UNIFICACION_FOLIO',    label: 'Unificación de folio',     rol_asignado: 'Mesa de Control' },
  { value: 'ACTUALIZACION_IMAGEN', label: 'Actualización de imagen',  rol_asignado: 'Mesa de Control' },
  { value: 'INTEGRACION',          label: 'Integración',              rol_asignado: 'Mesa de Control' },
];

export interface ActorTicket {
  id:            number;
  nombre:        string;
  email:         string | null;
  rol:           string;
  unidad_id:     number;
  unidad_nombre: string | null;
}

export interface CambioCampoTicket { old: unknown; new: unknown; }

export interface HistorialTicketEntry {
  at:     string;
  action: string;
  user:   ActorTicket;
  diff:   Record<string, CambioCampoTicket>;
}

export interface AdjuntoTicket {
  id:            number;
  ticket_id:     number;
  file_path:     string;
  original_name: string;
  file_size:     number;
  file_type:     string;
  created_at:    string;
}

export interface Ticket {
  id:                      number;
  ticket_code:             string;
  titulo:                  string;
  descripcion:             string;
  tipo:                    TipoTicket | null;
  estado:                  EstadoTicket;
  urgencia:                UrgenciaTicketHistorica;
  prioridad:               PrioridadTicketHistorica | null;
  impacto:                 ImpactoTicketHistorica | null;
  categoria:               CategoriaTicket | null;
  categoria_legacy:        string | null;
  remitente_id:            number | null;
  remitente_nombre:        string;
  remitente_unidad_id:     number | null;
  remitente_unidad_nombre: string | null;
  destinatario_id:         number | null;
  destinatario_nombre:     string | null;
  solucion:                string | null;
  fecha_solucion:          string | null;
  last_action:             string | null;
  created_at:              string;
  updated_at:              string;
}

export interface TicketDetalle extends Ticket {
  change_log: HistorialTicketEntry[];
  archivos:   AdjuntoTicket[];
}

export interface FiltrosTicket {
  estado?:    EstadoTicket;
  categoria?: CategoriaTicket;
  search?:    string;
  page?:      number;
  limit?:     number;
}

export interface CrearTicketPayload {
  titulo:          string;
  descripcion:     string;
  tipo:            TipoTicket;
  urgencia:        UrgenciaTicket;
  categoria?:      CategoriaTicket | null;
  destinatario_id?: number | null;
}

export interface ActualizarTicketPayload {
  titulo?:          string;
  descripcion?:     string;
  estado?:          EstadoTicket;
  urgencia?:        UrgenciaTicket;
  categoria?:       CategoriaTicket | null;
  destinatario_id?: number | null;
  solucion?:        string;
}

export interface TicketListResponse {
  data: Ticket[];
  meta: { total: number; page: number; limit: number; puede_gestionar: boolean };
}

// ── Folio de salida (Oficialía de Partes) ───────────────────────────────────
//
// Consecutivo del oficio de RESPUESTA (Analista Jurídico / Director Jurídico).
// No confundir con `Oficio.folio`, que es el número de control de ENTRADA.

export type EstatusFolioSalida = 'RESERVADO' | 'ASIGNADO' | 'CANCELADO';
export type RolFormatoFolio    = 'JURIDICO' | 'DIRECTOR_JURIDICO' | 'LEGACY';

export interface FolioSalida {
  id:                   number;
  oficio_id:            number | null;
  consecutivo:          number;
  folio_formateado:     string;
  rol_formato:          RolFormatoFolio;
  anio:                 number;
  mes_romano:           string;
  estatus:              EstatusFolioSalida;
  reservado_por_id:     number | null;
  reservado_por_nombre?: string | null;
  reservado_en:         string | null;
  asignado_por_id:      number | null;
  asignado_por_nombre?: string | null;
  asignado_en:          string | null;
  cancelado_por_id:     number | null;
  cancelado_en:         string | null;
  motivo_cancelacion:   string | null;
  es_legacy:            boolean;
  origen_sid_tabla:     string | null;
  origen_sid_id:        number | null;
  creado_en:            string;
}

export interface PermisosFolioSalida {
  puede_reservar:   boolean;
  puede_formalizar: boolean;
  puede_cancelar:   boolean;
}

export type EventoHistorialFolio = 'RESERVADO' | 'ASIGNADO' | 'CANCELADO' | 'MIGRADO_SID';

export interface FolioSalidaHistorialEntry {
  id:               number;
  folio_salida_id:  number;
  oficio_id:        number | null;
  fecha_evento:     string;
  evento:           EventoHistorialFolio;
  usuario_id:       number | null;
  usuario_nombre?:  string | null;
  rol_usuario:      string | null;
  estado_oficio:    string | null;
  version_proyecto: number | null;
  hash_documento:   string | null;
}

// ── Visor de Documentos ──────────────────────────────────────────────────────
//
// Migrado desde SID (visor de PDF por tomo/libro) + VISAR (prototipo con
// zoom profundo y varias versiones de digitalización por foja). Modelo:
// tomo → foja → imagen (una por versión), con curaduría (dictamen de qué
// versión es la válida) y transcripción IA/humana.

/**
 * Clave de la campaña de digitalización ('V_SID', 'V_PEMR2025', …). No es un
 * conjunto cerrado: el catálogo vive en la base, y el nombre que se muestra
 * viene con cada imagen en `campania_nombre`.
 */
export type VersionDigitalizacion = string;
export type OrigenTranscripcion   = 'IA' | 'HUMANO';

export interface VisorDelegacion {
  id:     number;
  nombre: string;
  activo: boolean;
}

export interface VisorSeccion {
  id:     number;
  numero: number;
  nombre: string;
}

export interface VisorTomo {
  id:                  number;
  delegacion_id:       number;
  seccion_id:          number;
  numero_romano:       string;
  indice_orden:        number;
  anio_registro:       number;
  cajon:               string | null;
  id_libro:            number | null;
  inscripcion_inicial: number | null;
  inscripcion_final:   number | null;
}

export interface VisorFoja {
  id:               number;
  tomo_id:          number;
  numero_foja:      string;
  inscripcion:      string | null;
  orden_secuencial: number;
}

export interface VisorImagenFoja {
  id:           number;
  foja_id:      number;
  version:      VersionDigitalizacion;
  ruta_storage: string;
  formato:      string;
  /** Lo que reportó quien digitalizó este archivo. */
  estatus:         string | null;
  observaciones:   string | null;
  campania_nombre: string | null;
  campania_anio:   number | null;
}

/** Un documento encontrado por su contenido transcrito. */
export interface VisorResultadoTexto {
  foja_id:         number;
  tomo_id:         number;
  numero_foja:     string;
  numero_romano:   string;
  volumen:         string | null;
  delegacion:      string;
  seccion_numero:  number;
  /** Nombre de la sección; para los grupos sin número ("Cancelaciones") es lo que se muestra. */
  seccion_nombre:  string;
  /** La asignación cuando la foja es una inscripción; nula si es página de libro. */
  asignacion:      string | null;
  version:         string;
  campania_nombre: string | null;
  /** El trozo donde aparece lo buscado, con `<b>` en las coincidencias. */
  fragmento:       string;
  relevancia:      number;
}

/** Una campaña de digitalización del catálogo. */
export interface VisorCampania {
  id:          number;
  clave:       string;
  nombre:      string;
  anio:        number | null;
  descripcion: string | null;
  orden:       number;
  /** 'cargada' si su acervo ya está en PRISMA; 'pendiente' si todavía no. */
  estado:      'cargada' | 'pendiente';
  activo:      boolean;
}

/** Cuántos documentos aportó cada campaña a un tomo. Cero es un dato, no una ausencia. */
export interface VisorCampaniaDelTomo {
  clave:      string;
  nombre:     string;
  anio:       number | null;
  orden:      number;
  estado:     'cargada' | 'pendiente';
  documentos: number;
}

export interface VisorFojaDetalle extends VisorFoja {
  imagenes: VisorImagenFoja[];
}

export interface VisorDictamenVersion {
  id:                     number;
  foja_id:                number;
  version_seleccionada:   VersionDigitalizacion;
  /** La observación de quien dictaminó: por qué esta versión es la válida. */
  justificacion_juridica: string;
  usuario_id:             number;
  /** Nombre de quien dictaminó, como estaba al momento de hacerlo. */
  usuario_nombre?:        string | null;
  /** Fecha y hora del dictamen. */
  fecha_dictamen:         string;
}

/** Un dictamen emitido, tal como quedó en el historial (nunca se modifica). */
export interface VisorDictamenHistorial {
  id:                     number;
  foja_id:                number;
  version_seleccionada:   VersionDigitalizacion;
  justificacion_juridica: string;
  usuario_id:             number;
  usuario_nombre:         string;
  fecha_dictamen:         string;
}

/** Lo que la persona puede hacer en el Visor además de consultar. */
export interface VisorMisPermisos {
  /** "Ver detalles": transcripción, dictamen y observaciones del proveedor. */
  ver_observaciones:     boolean;
  generar_transcripcion: boolean;
  generar_dictamen:      boolean;
  /** Usar la barra "Digitalizaciones" para acotar las búsquedas. */
  filtrar_digitalizacion: boolean;
  /** Descargar documentos y rangos de Libros (de lo que puede revisar). */
  puede_descargar: boolean;
}

export interface VisorInscripcion {
  id:                 number;
  tomo_id:            number;
  foja_id:            number | null;
  /** Número de arranque; para mostrar usa `etiquetaInscripcion`. */
  numero_inscripcion: number;
  /** Nombre literal del acervo: "0078", "0001_1857", "0513_0513_jpg". */
  numero_inscripcion_texto: string;
  /** Cierre del rango, nulo cuando cubre una sola inscripción. */
  numero_final:       number | null;
  volumen:            string | null;
  asignacion:         string;
  estatus:            string | null;
  observaciones:      string | null;
}

/** Una digitalización concreta de una inscripción, con lo que reportó quien la hizo. */
export interface VisorDigitalizacionDeInscripcion {
  clave:         string;
  nombre:        string;
  anio:          number | null;
  orden:         number;
  estatus:       string | null;
  observaciones: string | null;
  /**
   * Verdadero cuando el proveedor dictaminó esta inscripción SIN entregar
   * archivo (INEXISTENTE, "documento físico no localizado"…): se muestra el
   * dictamen, pero no hay documento que abrir de esta campaña.
   */
  sin_archivo:   boolean;
}

/** Lo que una campaña dictaminó sobre un tomo completo del que no entregó páginas. */
export interface VisorNotaSinArchivoDeTomo {
  clave:         string;
  nombre:        string;
  orden:         number;
  estatus:       string | null;
  observaciones: string | null;
}

export interface VisorInscripcionConTomo extends VisorInscripcion {
  numero_romano:  string;
  seccion_numero: number;
  /** De qué campañas hay documento, con sus observaciones. */
  digitalizaciones: VisorDigitalizacionDeInscripcion[];
}

/** Un renglón de la tabla "Libros Disponibles" (estilo SID), con fojas/inscripciones ya contadas. */
export interface VisorLibroResumen {
  id:                  number;
  seccion_numero:      number;
  seccion_nombre:      string;
  numero_romano:       string;
  /** Volumen del libro tal como lo guarda el SID (`1_2`); vacío si el tomo es de un solo cuerpo. */
  volumen:             string;
  cajon:               string | null;
  id_libro:            number | null;
  total_fojas:         number;
  foja_inicial:        string | null;
  foja_final:          string | null;
  total_inscripciones: number;
  /** De qué digitalizaciones tiene documentos este tomo. */
  campanias:           VisorCampaniaDelTomo[];
  /** Dictámenes del proveedor sobre el tomo sin páginas entregadas. */
  notas_sin_archivo:   VisorNotaSinArchivoDeTomo[];
}

export interface VisorTranscripcion {
  id:                  number;
  foja_id:             number;
  texto_transcrito:    string;
  origen:              OrigenTranscripcion;
  modelo_ia:           string | null;
  creado_por:          number;
  ultimo_editor_id:    number | null;
  fecha_actualizacion: string;
}


/** Seis indicadores de la propuesta, para una unidad (solicitudes = nci distintos, actos = filas). */
export interface IndicadoresUnidad {
  ingresadas:      number;        // fecha_ingreso dentro del periodo
  terminadas:      number;        // fecha_firma dentro del periodo (cualquier ingreso)
  mismo_periodo:   number;        // ingresadas en el periodo y firmadas al cierre
  rezago:          number;        // firmadas en el periodo con > 30 días desde el ingreso
  otras_firmadas:  number;        // firmadas en el periodo, de ingreso anterior y ≤ 30 días (cuadra el total)
  pendientes:      number;        // ingresadas en el periodo sin firma al cierre
  promedio_dias:   number | null; // días ingreso→firma sobre "mismo periodo"
}

export interface IndicadoresDelegacion {
  delegacion:  string;
  solicitudes: IndicadoresUnidad;
  actos:       IndicadoresUnidad;
}

export interface IndicadoresProductividad {
  filtros:     ResumenProductividad['filtros'];
  dias_rezago: number;
  data:        IndicadoresDelegacion[];
  total:       { solicitudes: IndicadoresUnidad; actos: IndicadoresUnidad };
}
