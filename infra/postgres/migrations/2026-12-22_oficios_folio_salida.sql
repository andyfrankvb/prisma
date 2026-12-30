-- Número de oficio de salida con el que se respondió cada oficio.
--
-- Es solo la referencia (SEGOB/DGRPPC/0025/I/2027): el folio, quién lo generó y
-- a quién va dirigido se guardan en la base de SID, que no tiene dónde anotar a
-- qué oficio de PRISMA pertenece. Aditiva e idempotente; las tablas
-- `folios_salida` y `folio_salida_historial` dejan de usarse, no se borran aquí.
ALTER TABLE oficios ADD COLUMN IF NOT EXISTS folio_salida varchar(160);

CREATE UNIQUE INDEX IF NOT EXISTS uq_oficios_folio_salida
  ON oficios (folio_salida) WHERE folio_salida IS NOT NULL;

COMMENT ON COLUMN oficios.folio_salida IS 'Número de oficio de la respuesta, generado en la base de SID (folios.folio_generado).';
