-- Metadatos finales: la publicación utiliza capturas revisadas y guardadas.
-- No carga cifras, no asigna usuarios y no cambia la activación existente.
INSERT INTO public.modulos (clave, nombre_display, descripcion, activo, orden)
VALUES
  ('reportes_estadisticos', 'Generador Reportes',
   'Trece reportes institucionales a partir de capturas revisadas, con vista previa y exportación a PDF.', true, 110),
  ('carga_reportes_estadisticos', 'Carga de Datos de Reportes',
   'Captura y revisión de cifras al corte por administradores, con responsable de sesión e historial de versiones.', true, 111)
ON CONFLICT (clave) DO UPDATE SET
  nombre_display = EXCLUDED.nombre_display,
  descripcion = EXCLUDED.descripcion;
