-- Captura independiente de los módulos SATQ/Subsidios. Sin datos ni permisos precargados.
CREATE TABLE IF NOT EXISTS public.reportes_capturas (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporte text NOT NULL CHECK (reporte IN ('pemr','cear','catastro','satq','costos','autoridades','infonavit')),
  desde date NOT NULL CHECK (desde >= DATE '2000-01-01'),
  hasta date NOT NULL CHECK (hasta >= desde),
  version integer NOT NULL CHECK (version > 0),
  fuente varchar(200) NOT NULL CHECK (length(trim(fuente)) > 0),
  observaciones varchar(500) NOT NULL DEFAULT '',
  captura jsonb NOT NULL CHECK (jsonb_typeof(captura) = 'object'),
  datos jsonb NOT NULL CHECK (jsonb_typeof(datos) = 'object'),
  usuario_id integer NOT NULL REFERENCES public.usuarios(id),
  responsable varchar(150) NOT NULL,
  creada_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (reporte, desde, hasta, version)
);
INSERT INTO modulos (clave, nombre_display, descripcion, activo, orden)
VALUES ('carga_reportes_estadisticos', 'Carga de Datos de Reportes',
        'Captura por período de datos fijos y manuales del Generador Reportes, con historial de versiones.', true, 111)
ON CONFLICT (clave) DO UPDATE SET nombre_display = EXCLUDED.nombre_display;
