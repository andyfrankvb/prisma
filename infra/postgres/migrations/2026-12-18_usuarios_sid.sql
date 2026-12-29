-- Vínculo entre cada usuario de PRISMA y su cuenta en SID.
--
-- Los módulos que se operan desde PRISMA pero guardan en la base de SID
-- (empezando por Tickets) tienen que escribir ahí el usuario de SID: quién
-- abrió el ticket, a quién va y quién lo modificó. Los correos de las dos bases
-- no coinciden, así que el vínculo se registra a mano, una persona a la vez.
--
-- Un usuario de PRISMA tiene a lo más una cuenta de SID, y una cuenta de SID
-- pertenece a lo más a un usuario de PRISMA. No hay llave foránea hacia SID
-- porque es otra base. Aditiva e idempotente.
CREATE TABLE IF NOT EXISTS usuarios_sid (
  usuario_id     integer     PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  sid_usuario_id integer     NOT NULL UNIQUE,
  vinculado_en   timestamptz NOT NULL DEFAULT now(),
  notas          text
);

COMMENT ON TABLE  usuarios_sid IS 'Cuenta de SID de cada usuario de PRISMA, para los módulos que guardan en la base de SID.';
COMMENT ON COLUMN usuarios_sid.sid_usuario_id IS 'usuarios.usuario_id en la base de SID.';
