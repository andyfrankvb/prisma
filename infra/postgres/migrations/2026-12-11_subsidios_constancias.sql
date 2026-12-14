-- Módulos independientes. No asigna permisos nuevos a usuarios existentes.
INSERT INTO modulos (clave, nombre_display, descripcion, activo, orden)
SELECT 'carga_datos_subsidios', 'Carga de Datos de Subsidios',
       'Importación validada de constancias, vista previa y bitácora de cargas', true, 30
WHERE NOT EXISTS (SELECT 1 FROM modulos WHERE clave = 'carga_datos_subsidios');
INSERT INTO modulos (clave, nombre_display, descripcion, activo, orden)
SELECT 'reportes_subsidios', 'Reportes de Subsidios',
       'Solicitudes de constancia por periodo, mes y delegación', true, 31
WHERE NOT EXISTS (SELECT 1 FROM modulos WHERE clave = 'reportes_subsidios');

CREATE TABLE IF NOT EXISTS subsidios_estado (
  id smallint PRIMARY KEY CHECK (id = 1), revision bigint NOT NULL DEFAULT 0
);
INSERT INTO subsidios_estado(id) VALUES (1) ON CONFLICT DO NOTHING;

-- Original privado en bytea: no se publica a través de /files.
CREATE TABLE IF NOT EXISTS subsidios_cargas (
  id uuid PRIMARY KEY, usuario_id integer NOT NULL REFERENCES usuarios(id),
  archivo_nombre varchar(255) NOT NULL, archivo_sha256 char(64) NOT NULL,
  archivo_original bytea NOT NULL, hoja varchar(255) NOT NULL,
  estado varchar(20) NOT NULL CHECK (estado IN ('previsualizada', 'confirmada', 'caducada')),
  revision_base bigint NOT NULL, metadata jsonb NOT NULL,
  resumen jsonb NOT NULL, solicitudes jsonb,
  creado_en timestamptz NOT NULL DEFAULT now(), confirmado_en timestamptz,
  caduca_en timestamptz NOT NULL DEFAULT now() + interval '24 hours'
);
CREATE INDEX IF NOT EXISTS subsidios_cargas_fecha ON subsidios_cargas(creado_en DESC);

CREATE TABLE IF NOT EXISTS subsidios_solicitudes (
  id bigserial PRIMARY KEY,
  tipo varchar(20) NOT NULL DEFAULT 'constancias' CHECK (tipo = 'constancias'),
  delegacion varchar(30) NOT NULL CHECK (delegacion IN ('chetumal', 'cancun', 'playa_del_carmen', 'cozumel')),
  llsolicitud bigint NOT NULL, llacto integer NOT NULL CHECK (llacto = 27),
  nci text NOT NULL, folio_real_electronico text, dsacto text NOT NULL,
  fecha_ingreso timestamp(3) without time zone NOT NULL,
  fecha_resuelto timestamp(3) without time zone, dias_diferencia integer,
  referencias jsonb NOT NULL DEFAULT '[]', conceptos jsonb NOT NULL DEFAULT '[]',
  alertas jsonb NOT NULL DEFAULT '[]',
  alcance varchar(20) NOT NULL CHECK (alcance IN ('por_confirmar', 'confirmado')),
  programa varchar(30), cobertura varchar(30) NOT NULL,
  contenido_sha256 char(64) NOT NULL,
  ultima_carga uuid NOT NULL REFERENCES subsidios_cargas(id),
  creado_en timestamptz NOT NULL DEFAULT now(), actualizado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tipo, delegacion, llsolicitud)
);
CREATE INDEX IF NOT EXISTS subsidios_solicitudes_ingreso ON subsidios_solicitudes(fecha_ingreso, delegacion);
CREATE TABLE IF NOT EXISTS subsidios_procedencia (
  carga_id uuid NOT NULL REFERENCES subsidios_cargas(id),
  solicitud_id bigint NOT NULL REFERENCES subsidios_solicitudes(id),
  filas jsonb NOT NULL, cambio varchar(20) NOT NULL,
  contenido_anterior jsonb,
  PRIMARY KEY (carga_id, solicitud_id)
);
