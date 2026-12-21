-- Permisos del Visor por persona, e historial de dictámenes.
--
-- Se conceden en Administración → Usuarios → Módulos, al asignar el Visor.
-- Son tres, escalonados, y SUPERADMIN y DIRECTOR los tienen siempre (eso lo
-- decide el servidor, no estas columnas):
--
--   1. `ver_observaciones` (ya existía) — "Ver detalles": la transcripción, el
--      dictamen y las observaciones del proveedor. Antes cubría solo las
--      observaciones; la transcripción y el dictamen los veía cualquiera con el
--      módulo. Se conserva el nombre de la columna para no romper lo que ya
--      está en producción: quien la tenía no pierde nada.
--   2. `generar_transcripcion` — generar con OCR y corregir transcripciones.
--      Antes no lo validaba el servidor: cualquiera con el módulo podía.
--   3. `generar_dictamen` — dictaminar en Inscripciones qué digitalización es
--      la válida. Antes era por rol (JURIDICO/ENCARGADO).
--
-- 2 y 3 dependen de 1: quien genera tiene que poder ver lo que generó. La base
-- lo garantiza con un CHECK, y Administración enciende 1 al encender 2 o 3, y
-- apaga 2 y 3 al apagar 1.
--
-- Aparte, independiente de los tres:
--
--   4. `filtrar_digitalizacion` — la barra "Digitalizaciones" (Todas, Primera
--      digitalización, PEMR 2023…) que acota las búsquedas a una campaña. Sin
--      él, las búsquedas incluyen todas. No muestra nada confidencial, por eso
--      no depende de "Ver detalles".
--
-- Nacen en falso: se conceden a propósito, persona por persona.
ALTER TABLE usuario_modulos
  ADD COLUMN IF NOT EXISTS generar_dictamen boolean NOT NULL DEFAULT false;
ALTER TABLE usuario_modulos
  ADD COLUMN IF NOT EXISTS generar_transcripcion boolean NOT NULL DEFAULT false;
ALTER TABLE usuario_modulos
  ADD COLUMN IF NOT EXISTS filtrar_digitalizacion boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN usuario_modulos.ver_observaciones IS
  'Visor de Documentos: "Ver detalles" — la transcripción, el dictamen y las observaciones y estatus que reportó quien digitalizó cada documento. Confidencial; nace en falso.';
COMMENT ON COLUMN usuario_modulos.generar_dictamen IS
  'Visor de Documentos: generar el dictamen de qué versión de digitalización es la válida, en Inscripciones. Requiere ver_observaciones. Nace en falso.';
COMMENT ON COLUMN usuario_modulos.filtrar_digitalizacion IS
  'Visor de Documentos: usar la barra "Digitalizaciones" para acotar las búsquedas a una campaña. Sin él, las búsquedas incluyen todas. Nace en falso.';
COMMENT ON COLUMN usuario_modulos.generar_transcripcion IS
  'Visor de Documentos: generar (OCR) y corregir transcripciones. Requiere ver_observaciones. Nace en falso.';

-- Por si alguna fila ya tenía un permiso de generar sin el de ver.
UPDATE usuario_modulos
   SET ver_observaciones = true
 WHERE (generar_dictamen OR generar_transcripcion) AND NOT ver_observaciones;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_usuario_modulos_generar_requiere_ver') THEN
    ALTER TABLE usuario_modulos
      ADD CONSTRAINT ck_usuario_modulos_generar_requiere_ver
      CHECK (ver_observaciones OR NOT (generar_dictamen OR generar_transcripcion));
  END IF;
END $$;

-- ── Alcance por persona: oficinas, digitalizaciones y descarga ──────────────
-- Qué puede revisar cada quien. No se copian las reglas del SID (fijas por rol
-- y oficina, escritas en la pantalla): aquí se conceden y se quitan persona
-- por persona, y el servidor las aplica en cada búsqueda, documento y descarga.
-- SUPERADMIN y DIRECTOR siempre tienen todo.
--
--   `delegaciones_permitidas` — ids de `visor_delegaciones`. NULL = todas.
--   `campanias_permitidas`    — claves de `visor_campanias`. NULL = todas.
--   `puede_descargar`         — Descargar del visor y Descargar rango de Libros,
--                               solo de lo que puede revisar.
--
-- Para no quitarle nada a nadie al desplegar: las dos listas nacen en NULL
-- (todo, como hoy) y la descarga se enciende a quienes hoy ven el botón
-- (JURIDICO y ENCARGADO; SUPERADMIN y DIRECTOR ya la tienen siempre). El
-- relleno corre solo cuando se crea la columna.
ALTER TABLE usuario_modulos ADD COLUMN IF NOT EXISTS delegaciones_permitidas integer[];
ALTER TABLE usuario_modulos ADD COLUMN IF NOT EXISTS campanias_permitidas   varchar(30)[];

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'usuario_modulos' AND column_name = 'puede_descargar'
  ) THEN
    ALTER TABLE usuario_modulos ADD COLUMN puede_descargar boolean NOT NULL DEFAULT false;
    UPDATE usuario_modulos um
       SET puede_descargar = true
      FROM usuarios u, modulos m
     WHERE u.id = um.usuario_id
       AND m.id = um.modulo_id
       AND m.clave = 'visor_documentos'
       AND u.rol IN ('JURIDICO', 'ENCARGADO');
  END IF;
END $$;

COMMENT ON COLUMN usuario_modulos.delegaciones_permitidas IS
  'Visor de Documentos: ids de visor_delegaciones que la persona puede revisar. NULL = todas.';
COMMENT ON COLUMN usuario_modulos.campanias_permitidas IS
  'Visor de Documentos: claves de visor_campanias (digitalizaciones) que la persona puede ver. NULL = todas.';
COMMENT ON COLUMN usuario_modulos.puede_descargar IS
  'Visor de Documentos: descargar documentos y rangos de Libros, solo de lo que puede revisar.';

-- ── Nombre de quien dictaminó ─────────────────────────────────────────────
-- Se guarda el nombre como estaba al dictaminar: si después se corrige el
-- nombre del usuario, o se desactiva, el dictamen sigue diciendo quién lo firmó.
ALTER TABLE visor_dictamenes_versiones_foja
  ADD COLUMN IF NOT EXISTS usuario_nombre varchar(150);

UPDATE visor_dictamenes_versiones_foja d
   SET usuario_nombre = u.nombre
  FROM usuarios u
 WHERE u.id = d.usuario_id
   AND d.usuario_nombre IS NULL;

-- ── Historial ─────────────────────────────────────────────────────────────
-- `visor_dictamenes_versiones_foja` guarda el dictamen vigente (uno por foja).
-- Al corregirlo se sobrescribía y se perdía quién había dictaminado antes y
-- por qué. El historial conserva cada dictamen emitido; nunca se modifica.
CREATE TABLE IF NOT EXISTS visor_dictamenes_historial (
  id                     serial PRIMARY KEY,
  foja_id                integer      NOT NULL REFERENCES visor_fojas(id) ON DELETE CASCADE,
  version_seleccionada   varchar(20)  NOT NULL,
  justificacion_juridica text         NOT NULL,
  usuario_id             integer      NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  usuario_nombre         varchar(150) NOT NULL,
  fecha_dictamen         timestamp    NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_visor_dictamenes_historial_foja
  ON visor_dictamenes_historial (foja_id, fecha_dictamen DESC);

COMMENT ON TABLE visor_dictamenes_historial IS
  'Visor de Documentos: cada dictamen de versión emitido, con la observación, quién lo hizo y cuándo. Solo se agregan filas.';

-- Los dictámenes que ya existen entran al historial una sola vez.
INSERT INTO visor_dictamenes_historial
       (foja_id, version_seleccionada, justificacion_juridica, usuario_id, usuario_nombre, fecha_dictamen)
SELECT d.foja_id, d.version_seleccionada, d.justificacion_juridica, d.usuario_id,
       coalesce(d.usuario_nombre, u.nombre, ''), d.fecha_dictamen
  FROM visor_dictamenes_versiones_foja d
  LEFT JOIN usuarios u ON u.id = d.usuario_id
 WHERE NOT EXISTS (
         SELECT 1 FROM visor_dictamenes_historial h
          WHERE h.foja_id = d.foja_id AND h.fecha_dictamen = d.fecha_dictamen
       );
