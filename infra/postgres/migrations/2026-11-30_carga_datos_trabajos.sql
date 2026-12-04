-- ============================================================================
-- Carga de Datos: trabajos en segundo plano
--
-- Un reporte de SATQ trae cientos de miles de filas. Procesarlo dentro de la
-- petición HTTP pasaba de los 60 s de nginx contra la base de producción: el
-- navegador recibía 504 mientras la API seguía trabajando por detrás, y la
-- persona no sabía si se había guardado o no.
--
-- Ahora la subida solo registra un trabajo y responde de inmediato; la API lo
-- procesa en segundo plano y la pantalla consulta su avance en esta tabla.
-- Aditiva: no toca satq_ingresos ni carga_datos_log.
-- ============================================================================

CREATE TABLE IF NOT EXISTS carga_datos_trabajos (
  id                BIGSERIAL    PRIMARY KEY,
  tipo              VARCHAR(40)  NOT NULL,                 -- 'satq_ingresos'
  estado            VARCHAR(20)  NOT NULL DEFAULT 'en_cola'
                    CHECK (estado IN ('en_cola', 'procesando', 'terminado', 'error')),
  fase              VARCHAR(20)  CHECK (fase IN ('leyendo', 'comparando', 'guardando')),
  dry_run           BOOLEAN      NOT NULL DEFAULT TRUE,     -- TRUE = solo previsualiza
  archivo_nombre    VARCHAR(255),
  archivo_ruta      TEXT,                                   -- copia temporal en el servidor
  usuario_id        INTEGER      REFERENCES usuarios(id),
  origen_trabajo_id BIGINT       REFERENCES carga_datos_trabajos(id), -- la previsualización que se confirma
  filas_leidas      INTEGER      NOT NULL DEFAULT 0,
  resumen           JSONB,
  error             TEXT,
  creado_en         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  actualizado_en    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  terminado_en      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_carga_datos_trabajos_estado
  ON carga_datos_trabajos (estado) WHERE estado IN ('en_cola', 'procesando');
