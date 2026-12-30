-- Permisos de Tickets por persona.
--
-- Se conceden en Administración → Módulos, al asignar Tickets, igual que los del
-- Visor. NULL = "según SID": se aplica la regla de su rol de SID, como hasta ahora.
-- Todas nacen en NULL, así que esta migración no le cambia el acceso a nadie.
--
--   `tickets_enviar`  — crear tickets.
--   `tickets_atender` — recibir tickets, registrar avances y cerrarlos.
--   `tickets_alcance` — qué tickets ve: PROPIOS, OFICINA o TODOS.
ALTER TABLE usuario_modulos ADD COLUMN IF NOT EXISTS tickets_enviar  boolean;
ALTER TABLE usuario_modulos ADD COLUMN IF NOT EXISTS tickets_atender boolean;
ALTER TABLE usuario_modulos ADD COLUMN IF NOT EXISTS tickets_alcance varchar(10);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_usuario_modulos_tickets_alcance') THEN
    ALTER TABLE usuario_modulos
      ADD CONSTRAINT ck_usuario_modulos_tickets_alcance
      CHECK (tickets_alcance IN ('PROPIOS', 'OFICINA', 'TODOS'));
  END IF;
END $$;

COMMENT ON COLUMN usuario_modulos.tickets_enviar IS
  'Tickets: puede crear tickets. NULL = según su rol de SID.';
COMMENT ON COLUMN usuario_modulos.tickets_atender IS
  'Tickets: puede recibirlos, registrar avances y cerrarlos. NULL = según su rol de SID.';
COMMENT ON COLUMN usuario_modulos.tickets_alcance IS
  'Tickets: qué tickets ve (PROPIOS, OFICINA, TODOS). NULL = según su rol de SID.';
