-- Folios de Oficios: qué folio genera la persona, elegido en Administración → Módulos.
--
-- Lo elegido manda sobre el rol de SID. NULL = sin elegir: el de su rol de SID o,
-- a quien no tiene cuenta de SID, el de su unidad (delegación o general).
-- Aditiva: nace en NULL para todos.
ALTER TABLE usuario_modulos ADD COLUMN IF NOT EXISTS folios_formato varchar(20);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_usuario_modulos_folios_formato') THEN
    ALTER TABLE usuario_modulos
      ADD CONSTRAINT ck_usuario_modulos_folios_formato
      CHECK (folios_formato IN ('JURIDICO', 'DIRECTOR_JURIDICO', 'RECURSOS_HUMANOS', 'DELEGACION'));
  END IF;
END $$;

COMMENT ON COLUMN usuario_modulos.folios_formato IS
  'Folios de Oficios: formato elegido; manda sobre SID. NULL = el de su rol de SID o, sin cuenta de SID, el de su unidad.';
