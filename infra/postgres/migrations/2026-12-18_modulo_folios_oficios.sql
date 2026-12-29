-- Alta del módulo Folios de Oficios en el menú.
--
-- Solo la tarjeta: los folios se leen y se guardan en la base de SID (tablas
-- `folios` y `registros`), PRISMA no crea tablas propias. Cada persona necesita
-- el módulo asignado (Administración > Usuarios) y su cuenta en `usuarios_sid`.
-- Aditiva e idempotente.
INSERT INTO modulos (clave, nombre_display, descripcion, activo, orden)
VALUES (
  'folios_oficios',
  'Folios de Oficios',
  'Generar el número de oficio de salida (SEGOB/DGRPPC/…) y consultar los folios emitidos',
  true,
  (SELECT COALESCE(MAX(orden), 0) + 1 FROM modulos)
)
ON CONFLICT (clave) DO NOTHING;
