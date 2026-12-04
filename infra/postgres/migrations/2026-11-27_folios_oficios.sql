-- Folios de oficios — el generador de números de oficio de SID, ahora en PRISMA.
--
-- Hasta aquí `folios_salida` solo emitía folios desde un oficio de Oficialía
-- (Analista / Director Jurídico). SID, en cambio, los genera sueltos: la persona
-- captura destinatario y dependencia y recibe el número. Esta migración agrega
-- lo que falta para operar igual que SID desde el primer día hábil de 2027:
--
--  1. Consecutivo POR AÑO (`folio_salida_secuencia`). 2027 arranca en 0001. El
--     año sale de la fecha de generación en America/Cancun. La secuencia global
--     `folio_salida_consecutivo_seq` se deja donde está (no se borra), pero el
--     servicio ya no la usa.
--  2. Folios sin oficio: columnas `destinatario` y `dependencia_destino`, y el
--     CHECK pasa a aceptar un folio vivo con oficio O con destinatario.
--  3. Formato asignado por persona (`folio_salida_formato_usuario`). En PRISMA
--     el rol de sistema (OPERATIVO / DIRECTOR…) no dice si alguien es Jurídico,
--     Director Jurídico, Recursos Humanos o Delegación, así que el formato se
--     asigna a cada persona, igual que en SID lo daba su rol.
--  4. Abreviatura de oficina para los formatos DJ y Delegación
--     (`catalogo_unidades.abreviatura_folio_salida`): DRPPCOPB, DRPPCBJZ… — la
--     misma de SID. Playa del Carmen y Cozumel quedan vacías: SID nunca las tuvo
--     y hay que definirlas; mientras, esas unidades no pueden emitir esos formatos.
--  5. Alta del módulo `folios_oficios` en el menú.
--
-- Nada se borra ni se reescribe: los folios existentes quedan igual.
-- IDEMPOTENTE.

-- ── 1) Consecutivo por año ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS folio_salida_secuencia (
  anio   INTEGER PRIMARY KEY,
  ultimo INTEGER NOT NULL CHECK (ultimo >= 0)
);

-- Para calcular rápido el mayor consecutivo ya usado en un año (incluye lo
-- migrado de SID, ver folio-salida.service.ts::siguienteConsecutivo).
CREATE INDEX IF NOT EXISTS idx_folio_salida_anio_consecutivo
  ON folios_salida (anio, consecutivo);

-- ── 2) Folios sin oficio ────────────────────────────────────────────────────
ALTER TABLE folios_salida ADD COLUMN IF NOT EXISTS destinatario        VARCHAR(255);
ALTER TABLE folios_salida ADD COLUMN IF NOT EXISTS dependencia_destino VARCHAR(255);
-- Abreviatura con la que se armó el folio (DRPPCOPB…), para saber de qué
-- oficina salió aunque después cambie el catálogo.
ALTER TABLE folios_salida ADD COLUMN IF NOT EXISTS abreviatura         VARCHAR(20);

ALTER TABLE folios_salida DROP CONSTRAINT IF EXISTS chk_folio_salida_legacy_o_vivo;
ALTER TABLE folios_salida ADD CONSTRAINT chk_folio_salida_legacy_o_vivo CHECK (
  (es_legacy AND origen_sid_id IS NOT NULL)
  OR (NOT es_legacy AND (oficio_id IS NOT NULL OR destinatario IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_folio_salida_generado_por
  ON folios_salida (asignado_por_id, creado_en DESC);

-- ── 3) Formato por persona ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS folio_salida_formato_usuario (
  usuario_id         INTEGER PRIMARY KEY REFERENCES usuarios (id) ON DELETE CASCADE,
  rol_formato        VARCHAR(30) NOT NULL
                     CHECK (rol_formato IN ('JURIDICO', 'DIRECTOR_JURIDICO', 'RECURSOS_HUMANOS', 'DELEGACION')),
  actualizado_por_id INTEGER REFERENCES usuarios (id),
  actualizado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ── 4) Abreviatura de oficina ───────────────────────────────────────────────
ALTER TABLE catalogo_unidades ADD COLUMN IF NOT EXISTS abreviatura_folio_salida VARCHAR(20);

-- Mismas abreviaturas que SID (FolioController::generarFolioPorRol). La
-- Dirección Jurídica está en Chetumal: en SID sus folios DJ salían como DRPPCOPB.
-- Solo se llena donde está vacía, para no pisar un cambio hecho a mano.
UPDATE catalogo_unidades SET abreviatura_folio_salida = 'DRPPCOPB'
 WHERE abreviatura_folio_salida IS NULL AND codigo_folio IN ('OPB', 'DJ');
UPDATE catalogo_unidades SET abreviatura_folio_salida = 'DRPPCBJZ'
 WHERE abreviatura_folio_salida IS NULL AND codigo_folio = 'BJ';

-- ── 5) Módulo en el menú ────────────────────────────────────────────────────
-- Las asignaciones se gestionan desde Administración > Usuarios.
INSERT INTO modulos (clave, nombre_display, descripcion, activo, orden)
VALUES (
  'folios_oficios',
  'Folios de Oficios',
  'Generar el número de oficio de salida (SEGOB/DGRPPC/…) y consultar los folios emitidos',
  true,
  (SELECT COALESCE(MAX(orden), 0) + 1 FROM modulos)
)
ON CONFLICT (clave) DO NOTHING;
