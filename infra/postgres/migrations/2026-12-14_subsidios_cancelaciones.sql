-- Mantiene intactas las constancias existentes. Cancelaciones usa NCI textual:
-- ni NCI ni BI38 se convierten a un número de solicitud/acto inventado.
ALTER TABLE subsidios_solicitudes DROP CONSTRAINT IF EXISTS subsidios_solicitudes_tipo_check;
ALTER TABLE subsidios_solicitudes DROP CONSTRAINT IF EXISTS subsidios_solicitudes_llacto_check;
ALTER TABLE subsidios_solicitudes ALTER COLUMN llsolicitud DROP NOT NULL;
ALTER TABLE subsidios_solicitudes ALTER COLUMN llacto DROP NOT NULL;
ALTER TABLE subsidios_solicitudes ADD COLUMN IF NOT EXISTS codigo_acto text;
ALTER TABLE subsidios_solicitudes ADD COLUMN IF NOT EXISTS detalle_referencias jsonb NOT NULL DEFAULT '[]';
ALTER TABLE subsidios_solicitudes ADD CONSTRAINT subsidios_solicitudes_tipo_check CHECK (tipo IN ('constancias', 'cancelaciones'));
ALTER TABLE subsidios_solicitudes ADD CONSTRAINT subsidios_solicitudes_llacto_check CHECK (
  (tipo = 'constancias' AND llacto IS NOT NULL AND llacto = 27 AND llsolicitud IS NOT NULL AND codigo_acto IS NULL) OR
  (tipo = 'cancelaciones' AND llacto IS NULL AND llsolicitud IS NULL AND codigo_acto IS NOT NULL AND codigo_acto = 'BI38')
);
CREATE UNIQUE INDEX IF NOT EXISTS subsidios_cancelaciones_nci ON subsidios_solicitudes(tipo, delegacion, nci) WHERE tipo = 'cancelaciones';
CREATE INDEX IF NOT EXISTS subsidios_tipo_ingreso ON subsidios_solicitudes(tipo, fecha_ingreso, delegacion);
UPDATE modulos SET descripcion = 'Importación validada de constancias y cancelaciones con vista previa e historial' WHERE clave = 'carga_datos_subsidios';
UPDATE modulos SET descripcion = 'Trámites de constancias y cancelaciones por periodo, mes y delegación' WHERE clave = 'reportes_subsidios';
