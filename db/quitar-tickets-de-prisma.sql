-- Quita de la base de PRISMA las tablas y los datos de Tickets.
--
-- Los tickets viven solo en la base de SID (BD_CONSULTAS, esquema `sid`). Lo que
-- hay en PRISMA es la copia que se migró en septiembre de 2026 y ya no se usa.
--
-- NO es una migración: `db/migrate.mjs` no lo corre. Se ejecuta a mano y una sola vez:
--   1. Publicar primero el código que ya no usa estas tablas. El anterior escribe en
--      `notificaciones.ticket_id`: sin esa columna fallarían TODOS los avisos.
--   2. Respaldar:
--        pg_dump -Fc -t public.tickets -t public.ticket_archivos \
--          -t public.ticket_code_counters -f tickets-prisma.dump <base de PRISMA>
--   3. psql -v ON_ERROR_STOP=1 -d <base de PRISMA> -f db/quitar-tickets-de-prisma.sql
--
-- Es una sola transacción y se detiene sin cambiar nada si:
--   - hay tickets o adjuntos creados en PRISMA (sin id de SID), que se perderían;
--   - algún otro objeto depende de estas tablas (no usa CASCADE);
--   - se corre contra las tablas de SID (no tienen `origen_id`).
-- No toca el módulo Tickets, sus asignaciones, `usuarios_sid` ni los avisos.

BEGIN;

SET LOCAL search_path = public;
SET LOCAL lock_timeout = '10s';

LOCK TABLE tickets, ticket_archivos IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  propios  integer;
  adjuntos integer;
BEGIN
  SELECT count(*) INTO propios  FROM tickets         WHERE origen_id IS NULL;
  SELECT count(*) INTO adjuntos FROM ticket_archivos WHERE origen_id IS NULL;
  IF propios > 0 OR adjuntos > 0 THEN
    RAISE EXCEPTION 'Hay % tickets y % adjuntos creados en PRISMA que no vienen de SID. Pásalos a SID antes de quitar las tablas.', propios, adjuntos;
  END IF;
END $$;

ALTER TABLE notificaciones DROP COLUMN ticket_id;
DROP TABLE ticket_archivos;
DROP TABLE tickets;
DROP TABLE ticket_code_counters;

COMMIT;
