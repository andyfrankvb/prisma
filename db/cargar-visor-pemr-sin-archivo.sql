-- Carga lo que dictaminó el proveedor sobre documentos que NO entregó en
-- archivo: inscripciones marcadas INEXISTENTE o "DOCUMENTO FISICO NO
-- LOCALIZADO", y libros que "FÍSICAMENTE NO SE ENCONTRÓ".
--
-- Sin archivo no hay imagen que abrir, pero el Visor tiene que decir lo que el
-- proveedor dictaminó cuando alguien busca ese documento. Se guarda en
-- `visor_notas_sin_archivo` (migración 2026-12-09_visor_notas_sin_archivo.sql):
--
--  · Inscripción que ya existe (de SID o de otra campaña): la nota se cuelga
--    de ella, junto a sus digitalizaciones.
--  · Inscripción que no existe en ningún lado: se registra la inscripción, sin
--    foja (`foja_id` nulo, como ya admite la tabla), y la nota se cuelga de
--    ella. Así aparece al buscarla, con el aviso de que no hay archivo.
--  · Libro sin páginas: nota sobre el tomo; el tomo se registra si no existe.
--
-- Mismas reglas de identidad que `cargar-visor-pemr.sql` (inscripciones) y
-- `cargar-visor-libros-pemr.sql` (libros): municipio→delegación, oficina e
-- inscripción por patrón, coincidencia sin distinguir mayúsculas. Sin carpeta,
-- el volumen es el de la columna VOLUMEN del Excel.
--
-- ── Uso ──────────────────────────────────────────────────────────────────
--   node db/preparar-listados-pemr.mjs … --salida-sin-archivo /tmp/sin_insc.csv
--   node db/preparar-libros-pemr.mjs   … --salida-sin-archivo /tmp/sin_libros.csv
--   cat /tmp/sin_insc.csv /tmp/sin_libros.csv | psql "$DATABASE_URL" -f db/cargar-visor-pemr-sin-archivo.sql
--
-- Columnas: tipo ('inscripcion' | 'libro'), campania, municipio, seccion_num,
--   asignacion, tomo, volumen, estatus, observaciones, inscripcion_inicial,
--   inscripcion_final.
--
-- IDEMPOTENTE: todos los INSERT llevan ON CONFLICT DO NOTHING.

\set ON_ERROR_STOP on

BEGIN;

CREATE TEMP TABLE sin_carga (
  tipo                text,
  campania            text,
  municipio           text,
  seccion_num         text,
  asignacion          text,
  tomo                text,
  volumen             text,
  estatus             text,
  observaciones       text,
  inscripcion_inicial text,
  inscripcion_final   text
) ON COMMIT DROP;

\copy sin_carga FROM PSTDIN WITH (FORMAT csv)

DO $$
DECLARE faltan text;
BEGIN
  SELECT string_agg(DISTINCT s.campania, ', ') INTO faltan
    FROM sin_carga s
   WHERE NOT EXISTS (SELECT 1 FROM visor_campanias c WHERE c.clave = s.campania);
  IF faltan IS NOT NULL THEN
    RAISE EXCEPTION 'Campaña no registrada en visor_campanias: %', faltan;
  END IF;
END $$;

-- ── 1. Normalización ──────────────────────────────────────────────────────
CREATE TEMP TABLE sin_norm ON COMMIT DROP AS
SELECT
  s.tipo,
  s.campania,
  CASE lower(normalize(btrim(s.municipio), NFC))
    WHEN 'othón p. blanco' THEN 'Chetumal'
    WHEN 'benito juárez'   THEN 'Cancun'
    WHEN 'solidaridad'     THEN 'Playa del Carmen'
    ELSE btrim(s.municipio)
  END                                                                   AS delegacion,
  CASE WHEN s.tipo = 'libro' THEN nullif(btrim(s.seccion_num), '')::int
       ELSE (regexp_match(v.asignacion, '^[^-]*-([0-9]+)-'))[1]::int END AS seccion_num,
  btrim(s.tomo)                                                         AS numero_romano,
  -- Inscripciones: el volumen del Excel, como lo escribe el proveedor (01_02),
  -- igual que las que tienen archivo. Libros: al estilo del SID (1_2).
  CASE WHEN s.tipo = 'libro'
       THEN regexp_replace(regexp_replace(btrim(s.volumen), '^0+([0-9])', '\1'), '_0+([0-9])', '_\1')
       ELSE btrim(s.volumen) END                                        AS volumen,
  v.asignacion,
  coalesce((regexp_match(v.asignacion, '-[0-9]{2}-([0-9]{2})-[0-9]{2}_[0-9]{2}-(.+)$'))[1],
           (string_to_array(v.asignacion, '-'))[array_length(string_to_array(v.asignacion, '-'), 1) - 2]) AS oficina_codigo,
  coalesce((regexp_match(v.asignacion, '-[0-9]{2}-([0-9]{2})-[0-9]{2}_[0-9]{2}-(.+)$'))[2],
           (string_to_array(v.asignacion, '-'))[array_length(string_to_array(v.asignacion, '-'), 1)])     AS inscripcion_texto,
  nullif(btrim(s.estatus), '')                                          AS estatus,
  nullif(btrim(s.observaciones), '')                                    AS observaciones,
  nullif(btrim(s.inscripcion_inicial), '')::int                         AS inscripcion_inicial,
  nullif(btrim(s.inscripcion_final), '')::int                           AS inscripcion_final
  FROM sin_carga s
  -- La asignación se reescribe con el volumen del Excel, como hace el cargador
  -- de inscripciones con el de la carpeta: hay renglones cuyo nombre trae otro
  -- volumen que su columna (`DXLIII-01-01-01_01-0060` en el volumen 01_02).
  CROSS JOIN LATERAL (
    SELECT CASE WHEN s.tipo = 'inscripcion' AND btrim(s.volumen) ~ '^[0-9]{2}_[0-9]{2}$'
                THEN regexp_replace(btrim(s.asignacion), '(-[0-9]{2}-[0-9]{2}-)[0-9]{2}_[0-9]{2}-', '\1' || btrim(s.volumen) || '-')
                ELSE nullif(btrim(s.asignacion), '') END AS asignacion
  ) v
 WHERE btrim(coalesce(s.tomo, '')) <> ''
   AND (s.tipo = 'libro' OR v.asignacion ~ '^[^-]*-[0-9]+-');

-- ── 2. Inscripciones ──────────────────────────────────────────────────────
-- Existentes sin distinguir mayúsculas (`XXVB` = `XXVb`).
CREATE TEMP TABLE sin_insc ON COMMIT DROP AS
SELECT n.*, e.id AS inscripcion_id
  FROM sin_norm n
  LEFT JOIN LATERAL (
    SELECT i.id FROM visor_inscripciones i
     WHERE lower(i.asignacion) = lower(n.asignacion)
     ORDER BY i.id LIMIT 1
  ) e ON true
 WHERE n.tipo = 'inscripcion';

-- Las que no existen: primero su tomo (misma identidad que con archivo)…
INSERT INTO visor_tomos (delegacion_id, seccion_id, numero_romano, volumen, oficina_codigo)
SELECT DISTINCT d.id, sc.id, n.numero_romano, n.volumen, n.oficina_codigo
  FROM sin_insc n
  JOIN visor_delegaciones d ON lower(d.nombre) = lower(n.delegacion)
  JOIN visor_secciones   sc ON sc.numero = n.seccion_num
 WHERE n.inscripcion_id IS NULL
ON CONFLICT (delegacion_id, seccion_id, numero_romano, volumen, oficina_codigo) DO NOTHING;

-- …y luego la inscripción, sin foja: no hay documento que abrir.
INSERT INTO visor_inscripciones (
  tomo_id, foja_id, numero_inscripcion, numero_inscripcion_texto, numero_final,
  volumen, asignacion, estatus)
SELECT t.id, NULL,
       coalesce((regexp_match(n.inscripcion_texto, '^(\d+)'))[1]::int, 0),
       n.inscripcion_texto,
       (regexp_match(n.inscripcion_texto, '^\d+_(\d+)'))[1]::int,
       n.volumen, n.asignacion, 'SIN ARCHIVO'
  FROM sin_insc n
  JOIN visor_delegaciones d ON lower(d.nombre) = lower(n.delegacion)
  JOIN visor_secciones   sc ON sc.numero = n.seccion_num
  JOIN visor_tomos        t ON t.delegacion_id  = d.id
                           AND t.seccion_id     = sc.id
                           AND t.numero_romano  = n.numero_romano
                           AND t.volumen        = n.volumen
                           AND t.oficina_codigo = n.oficina_codigo
 WHERE n.inscripcion_id IS NULL
ON CONFLICT (asignacion) DO NOTHING;

UPDATE sin_insc n SET inscripcion_id = i.id
  FROM visor_inscripciones i
 WHERE n.inscripcion_id IS NULL AND i.asignacion = n.asignacion;

-- La nota. Si la inscripción ya tiene imagen de esta misma campaña, no hace
-- falta: el dictamen ya viaja con la imagen.
INSERT INTO visor_notas_sin_archivo (campania, inscripcion_id, estatus, observaciones)
SELECT DISTINCT ON (n.inscripcion_id, n.campania)
       n.campania, n.inscripcion_id, n.estatus, n.observaciones
  FROM sin_insc n
  JOIN visor_inscripciones i ON i.id = n.inscripcion_id
 WHERE NOT EXISTS (SELECT 1 FROM visor_imagenes_foja im
                    WHERE im.foja_id = i.foja_id AND im.version = n.campania)
 ORDER BY n.inscripcion_id, n.campania
ON CONFLICT (inscripcion_id, campania) WHERE inscripcion_id IS NOT NULL DO NOTHING;

-- ── 3. Libros ─────────────────────────────────────────────────────────────
INSERT INTO visor_tomos (delegacion_id, seccion_id, numero_romano, volumen, oficina_codigo,
                         inscripcion_inicial, inscripcion_final)
SELECT DISTINCT d.id, sc.id, n.numero_romano, n.volumen, '', n.inscripcion_inicial, n.inscripcion_final
  FROM sin_norm n
  JOIN visor_delegaciones d ON lower(d.nombre) = lower(n.delegacion)
  JOIN visor_secciones   sc ON sc.numero = n.seccion_num
 WHERE n.tipo = 'libro'
   AND NOT EXISTS (SELECT 1 FROM visor_tomos t
                    WHERE t.delegacion_id = d.id AND t.seccion_id = sc.id AND t.oficina_codigo = ''
                      AND upper(t.numero_romano) = upper(n.numero_romano) AND t.volumen = n.volumen)
ON CONFLICT (delegacion_id, seccion_id, numero_romano, volumen, oficina_codigo) DO NOTHING;

INSERT INTO visor_notas_sin_archivo (campania, tomo_id, estatus, observaciones)
SELECT DISTINCT ON (t.id, n.campania) n.campania, t.id, n.estatus, n.observaciones
  FROM sin_norm n
  JOIN visor_delegaciones d ON lower(d.nombre) = lower(n.delegacion)
  JOIN visor_secciones   sc ON sc.numero = n.seccion_num
  JOIN visor_tomos        t ON t.delegacion_id = d.id AND t.seccion_id = sc.id AND t.oficina_codigo = ''
                           AND upper(t.numero_romano) = upper(n.numero_romano) AND t.volumen = n.volumen
 WHERE n.tipo = 'libro'
 ORDER BY t.id, n.campania, t.id
ON CONFLICT (tomo_id, campania) WHERE tomo_id IS NOT NULL DO NOTHING;

-- ── 4. Cuentas ────────────────────────────────────────────────────────────
\echo ''
\echo '── Dictámenes sin archivo ───────────────────────────────────────────'
SELECT
  (SELECT count(*) FROM sin_carga)                                        AS renglones_del_csv,
  (SELECT count(*) FROM sin_norm WHERE tipo = 'inscripcion')              AS inscripciones,
  (SELECT count(*) FROM sin_norm WHERE tipo = 'libro')                    AS libros,
  (SELECT count(*) FROM sin_insc WHERE inscripcion_id IS NULL)            AS inscripciones_sin_registrar,
  (SELECT count(*) FROM visor_notas_sin_archivo)                          AS notas_totales;

COMMIT;
