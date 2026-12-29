/**
 * Tipos: Folios de Oficios (módulo de SID operado desde PRISMA)
 * File: src/modules/folios_oficios/folios-oficios.types.ts
 */

export const FORMATOS_FOLIO = ['JURIDICO', 'DIRECTOR_JURIDICO', 'RECURSOS_HUMANOS', 'DELEGACION'] as const;

/**
 * Plantilla con la que sale el número. Manda la que un administrador haya elegido
 * en PRISMA (`usuario_modulos.folios_formato`); si no hay, la da el rol de SID o,
 * a quien no tiene cuenta de SID, su unidad de PRISMA.
 */
export type FormatoFolio = (typeof FORMATOS_FOLIO)[number];

/** Qué folios ve la persona. GENERALES = los suyos y los de formato general. */
export type AlcanceFolios = 'TODOS' | 'GENERALES' | 'PROPIOS' | 'NINGUNO';

/** Quien usa el módulo, como lo identifica SID (ver `sid/sid-identidad.ts`). */
export interface CuentaFoliosSid {
  /** Número con el que se guardan sus folios. */
  sidId:        number;
  /** Todos sus números: el de su cuenta de SID y el de PRISMA. */
  numeros:      readonly number[];
  /** Vive solo en PRISMA: nunca tuvo cuenta en SID. */
  soloPrisma:   boolean;
  /** El elegido en Administración; a falta de él, el de su unidad si vive solo en PRISMA, o null si lo da su rol de SID. */
  formatoPrisma: FormatoFolio | null;
  nombre:       string | null;
  rolId:        number | null;
  rol:          string | null;
  oficinaId:    number | null;
  oficina:      string | null;
  cabezaSector: string | null;
  dependencia:  string | null;
  /** SID le quitó Folios a esta persona (permisos_especiales), aunque su rol lo permita. */
  foliosRevocado: boolean;
}

export interface FolioOficioDTO {
  /** null en el histórico 2020–2024, que SID guarda en otra tabla. */
  folio_id:       number | null;
  num_folio:      number | null;
  folio_generado: string;
  /** ISO 8601 con zona. En el histórico solo se conoce el día. */
  fecha_hora:     string | null;
  destinatario:   string | null;
  dependencia:    string | null;
  generado_por:   string | null;
  area:           string | null;
  delegacion:     string | null;
  origen:         'actual' | 'historico';
}

export interface ContextoFoliosDTO {
  nombre_sid:     string | null;
  rol_sid:        string | null;
  oficina_sid:    string | null;
  formato:        FormatoFolio | null;
  /** Cómo saldría su siguiente folio, con #### en lugar del número. */
  ejemplo:        string | null;
  /** Por qué no puede generar, o null si sí puede. */
  motivo_bloqueo: string | null;
  alcance:        AlcanceFolios;
  ve_historico:   boolean;
}

export interface DatosNuevoFolio {
  destinatario: string;
  dependencia:  string;
}

export interface FiltrosFolios {
  busqueda?:  string;
  /** AAAA-MM-DD, día de Cancún. */
  desde?:     string;
  hasta?:     string;
  soloMios?:  boolean;
  page?:      number;
  limit?:     number;
}

export interface ListaFoliosDTO {
  data:  FolioOficioDTO[];
  total: number;
  page:  number;
  limit: number;
}
