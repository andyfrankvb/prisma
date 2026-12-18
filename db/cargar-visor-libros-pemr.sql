-- Carga los LIBROS de una campaña PEMR en el Visor: una imagen por página.
--
-- Cuarto de la familia, junto a `cargar-visor-sid.sql` (libros del SID),
-- `cargar-visor-inscripciones-sid.sql` y `cargar-visor-pemr.sql`
-- (inscripciones PEMR). El CSV lo arma antes `db/preparar-libros-pemr.mjs`.
--
-- ── Cómo convive con lo que ya está ───────────────────────────────────────
-- Igual que los libros del SID: un tomo de libro es (delegación, sección,
-- número romano, volumen) con `oficina_codigo` vacío, y una foja es una página
-- de ese tomo, numerada como en el SID ("1", "2", …).
--
-- Cancelaciones entra igual, en el renglón "Cancelaciones" de
-- visor_secciones (migración 2026-12-09_visor_seccion_cancelaciones.sql),
-- que en pantalla no lleva número: el tomo es su consecutivo.
--
-- La foja normalmente es el número de página; el preparador deja el nombre
-- literal (`00211 (2)`) solo cuando dos archivos caerían en el mismo número.
--
-- Si el tomo y la página ya existen (libros del SID de Cozumel), la página de
-- PEMR NO crea otra foja: se cuelga de la misma como otra versión, y el usuario
-- elige cuál ver con el selector de campaña. Un tomo en varios proyectos es
-- normal: cada proyecto es otra digitalización del mismo libro.
--
-- Diferencias con el SID que resuelve este script:
--
--  · Volumen: el proveedor escribe `01_02`, el SID `1_2`. Se guarda como el
--    SID para que el mismo volumen sea el mismo tomo.
--  · Número de tomo: coincidencia sin distinguir mayúsculas (`XXVB` = `XXVb`).
--  · Delegación: la carpeta del proveedor es el MUNICIPIO (Othón P. Blanco →
--    Chetumal), con la misma tabla que `cargar-visor-pemr.sql`.
--  · Comentario: el Listado General del proveedor comenta el LIBRO, no la
--    página; se copia en `observaciones` de cada página de ese volumen para
--    que se vea al consultar cualquiera de ellas.
--  · Tomos nuevos: llevan el rango de inscripciones del Listado General. Los
--    que ya existían no se tocan.
--
-- ── Uso ──────────────────────────────────────────────────────────────────
--   node db/preparar-libros-pemr.mjs … --salida /tmp/libros_pemr2025.csv
--   psql "$DATABASE_URL" -f db/cargar-visor-libros-pemr.sql < /tmp/libros_pemr2025.csv
--
-- IDEMPOTENTE: todos los INSERT llevan ON CONFLICT DO NOTHING. Volver a
-- correrlo con una entrega más completa solo agrega lo nuevo.

\set ON_ERROR_STOP on

BEGIN;

-- ── 1. Tabla de paso ──────────────────────────────────────────────────────
CREATE TEMP TABLE libros_carga (
  campania            text,
  municipio           text,
  seccion_num         int,
  tomo                text,
  volumen             text,
  carpeta             text,
  numero_foja         text,
  orden               int,
  inscripcion_inicial text,
  inscripcion_final   text,
  observaciones       text,
  ruta_storage        text
) ON COMMIT DROP;

\copy libros_carga FROM PSTDIN WITH (FORMAT csv)

DO $$
DECLARE faltan text;
BEGIN
  SELECT string_agg(DISTINCT l.campania, ', ') INTO faltan
    FROM libros_carga l
   WHERE NOT EXISTS (SELECT 1 FROM visor_campanias c WHERE c.clave = l.campania);
  IF faltan IS NOT NULL THEN
    RAISE EXCEPTION 'Campaña no registrada en visor_campanias: %', faltan;
  END IF;
END $$;

-- ── 2. Normalización ──────────────────────────────────────────────────────
CREATE TEMP TABLE libros_norm ON COMMIT DROP AS
SELECT
  l.campania,
  visor_nombre_delegacion(btrim(l.municipio))                           AS delegacion,
  l.seccion_num,
  btrim(l.tomo)                                                         AS numero_romano,
  -- 01_02 → 1_2, como los libros del SID.
  regexp_replace(regexp_replace(btrim(l.volumen), '^0+([0-9])', '\1'), '_0+([0-9])', '_\1') AS volumen,
  btrim(l.numero_foja)                                                  AS numero_foja,
  l.orden,
  nullif(btrim(l.inscripcion_inicial), '')::int                         AS inscripcion_inicial,
  nullif(btrim(l.inscripcion_final), '')::int                           AS inscripcion_final,
  nullif(btrim(l.observaciones), '')                                    AS observaciones,
  l.ruta_storage
  FROM libros_carga l
 WHERE btrim(coalesce(l.numero_foja, '')) <> '' AND btrim(coalesce(l.tomo, '')) <> '';

-- Volúmenes de la carga, con su delegación y sección ya resueltas.
CREATE TEMP TABLE libros_vol ON COMMIT DROP AS
SELECT d.id AS delegacion_id, sc.id AS seccion_id, n.numero_romano, n.volumen,
       min(n.inscripcion_inicial) AS inscripcion_inicial,
       max(n.inscripcion_final)   AS inscripcion_final,
       NULL::int AS tomo_id
  FROM libros_norm n
  JOIN visor_delegaciones d ON lower(d.nombre) = lower(n.delegacion)
  JOIN visor_secciones   sc ON sc.numero = n.seccion_num
 GROUP BY 1, 2, 3, 4;

-- ── 3. Tomos ──────────────────────────────────────────────────────────────
-- Primero los que ya existen como libro (sin distinguir mayúsculas); si hay
-- dos que solo difieren en la caja, gana el más antiguo.
UPDATE libros_vol v SET tomo_id = t.id
  FROM (SELECT DISTINCT ON (delegacion_id, seccion_id, upper(numero_romano), volumen)
               id, delegacion_id, seccion_id, upper(numero_romano) AS romano, volumen
          FROM visor_tomos WHERE oficina_codigo = ''
         ORDER BY delegacion_id, seccion_id, upper(numero_romano), volumen, id) t
 WHERE t.delegacion_id = v.delegacion_id AND t.seccion_id = v.seccion_id
   AND t.romano = upper(v.numero_romano) AND t.volumen = v.volumen;

\echo 'Volúmenes que ya existían como libro (se agregan como otra versión):'
SELECT count(*) FILTER (WHERE tomo_id IS NOT NULL) AS existentes,
       count(*) FILTER (WHERE tomo_id IS NULL)     AS nuevos
  FROM libros_vol;

INSERT INTO visor_tomos (delegacion_id, seccion_id, numero_romano, volumen, oficina_codigo,
                         inscripcion_inicial, inscripcion_final)
SELECT delegacion_id, seccion_id, numero_romano, volumen, '', inscripcion_inicial, inscripcion_final
  FROM libros_vol WHERE tomo_id IS NULL
ON CONFLICT (delegacion_id, seccion_id, numero_romano, volumen, oficina_codigo) DO NOTHING;

UPDATE libros_vol v SET tomo_id = t.id
  FROM visor_tomos t
 WHERE v.tomo_id IS NULL AND t.oficina_codigo = ''
   AND t.delegacion_id = v.delegacion_id AND t.seccion_id = v.seccion_id
   AND t.numero_romano = v.numero_romano AND t.volumen = v.volumen;

CREATE TEMP TABLE libros_pag ON COMMIT DROP AS
SELECT v.tomo_id, n.campania, n.numero_foja, n.orden, n.observaciones, n.ruta_storage
  FROM libros_norm n
  JOIN visor_delegaciones d ON lower(d.nombre) = lower(n.delegacion)
  JOIN visor_secciones   sc ON sc.numero = n.seccion_num
  JOIN libros_vol         v ON v.delegacion_id = d.id AND v.seccion_id = sc.id
                           AND v.numero_romano = n.numero_romano AND v.volumen = n.volumen;
CREATE INDEX ON libros_pag (tomo_id, numero_foja);
ANALYZE libros_pag;

-- ── 4. Fojas ──────────────────────────────────────────────────────────────
INSERT INTO visor_fojas (tomo_id, numero_foja, orden_secuencial)
SELECT DISTINCT tomo_id, numero_foja, orden
  FROM libros_pag
ON CONFLICT (tomo_id, numero_foja) DO NOTHING;

-- ── 5. Imágenes ───────────────────────────────────────────────────────────
INSERT INTO visor_imagenes_foja (foja_id, version, ruta_storage, formato, observaciones)
SELECT f.id, p.campania, p.ruta_storage, 'pdf', p.observaciones
  FROM libros_pag p
  JOIN visor_fojas f ON f.tomo_id = p.tomo_id AND f.numero_foja = p.numero_foja
ON CONFLICT (foja_id, version) DO NOTHING;

-- ── 6. Cuentas ────────────────────────────────────────────────────────────
\echo ''
\echo '── Resultado de la carga de libros ──────────────────────────────────'
SELECT
  (SELECT count(*) FROM libros_carga)                               AS renglones_del_csv,
  (SELECT count(*) FROM libros_norm)                                AS aprovechables,
  (SELECT count(*) FROM libros_pag)                                 AS con_tomo,
  (SELECT count(*) FROM libros_vol)                                 AS volumenes;

-- Cada página debe tener su imagen de esta campaña. Si no da cero, hay
-- renglones que no encontraron dónde colgarse (delegación o sección ajenas).
SELECT count(*) AS sin_registrar
  FROM libros_norm n
 WHERE NOT EXISTS (SELECT 1 FROM visor_imagenes_foja i
                    WHERE i.ruta_storage = n.ruta_storage AND i.version = n.campania);
-- La campaña ya tiene documentos en PRISMA: deja de verse "pendiente" en el
-- filtro. Va aquí y no en una migración para que nunca se encienda antes de
-- que su acervo esté cargado.
UPDATE visor_campanias SET estado = 'cargada'
 WHERE estado = 'pendiente'
   AND clave IN (SELECT DISTINCT campania FROM libros_carga)
   AND EXISTS (SELECT 1 FROM visor_imagenes_foja i WHERE i.version = visor_campanias.clave);

COMMIT;
