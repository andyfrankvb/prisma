-- Alta del módulo Consulta SATQ en el menú.
--
-- Solo la tarjeta: consulta en vivo el servicio web de SATQ y no guarda nada.
-- Cada persona necesita el módulo asignado (Administración > Usuarios) y el
-- servidor, las variables SATQ_WS_*. Aditiva e idempotente.
INSERT INTO modulos (clave, nombre_display, descripcion, activo, orden)
VALUES (
  'consulta_satq',
  'Consulta SATQ',
  'Verificar si una línea de pago está pagada, libre, bloqueada o ya usada',
  true,
  (SELECT COALESCE(MAX(orden), 0) + 1 FROM modulos)
)
ON CONFLICT (clave) DO NOTHING;
