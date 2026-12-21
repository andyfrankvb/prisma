-- Nombres oficiales de las delegaciones del Visor.
--
-- Los catálogos y carpetas usan indistintamente el nombre de la ciudad o el
-- del municipio. La delegación se llama por su municipio:
--   Chetumal                  → Othón P. Blanco
--   Cancún                    → Benito Juárez
--   Solidaridad / Playa       → Playa del Carmen   (se queda así)
--   Cozumel                   → Cozumel
-- Productividad, SATQ y Folios ya usan esos nombres; el Visor era el único
-- con "Chetumal" y "Cancun".
--
-- 1) `visor_nombre_delegacion(texto)` traduce cualquiera de los nombres al
--    oficial. Los cargadores la usan, así una carga nueva con la carpeta
--    "CHETUMAL" o "Othón P. Blanco" cae en la misma delegación y nunca vuelve
--    a crear una "Chetumal" aparte.
-- 2) Si ya existían DOS delegaciones para la misma oficina (p. ej. "Chetumal"
--    y una "Othón P. Blanco" creada por una carga), los tomos de la segunda
--    pasan a la primera. Ninguna imagen ni inscripción se borra: solo cambia
--    de tomo. Si una foja choca con otra del mismo número, se detiene todo
--    para revisarlo a mano en vez de decidir cuál gana.
-- 3) Se renombra. El id de la delegación no cambia.
--
-- Idempotente: si ya está aplicada no hace nada.

CREATE OR REPLACE FUNCTION visor_nombre_delegacion(nombre text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE regexp_replace(
                translate(lower(normalize(btrim(coalesce(nombre, '')), NFC)), 'áéíóú.', 'aeiou '),
                '\s+', ' ', 'g')
           WHEN 'chetumal'                     THEN 'Othón P. Blanco'
           WHEN 'othon p blanco'               THEN 'Othón P. Blanco'
           WHEN 'cancun'                       THEN 'Benito Juárez'
           WHEN 'benito juarez'                THEN 'Benito Juárez'
           WHEN 'solidaridad'                  THEN 'Playa del Carmen'
           WHEN 'playa'                        THEN 'Playa del Carmen'
           WHEN 'playa del carmen'             THEN 'Playa del Carmen'
           WHEN 'cozumel'                      THEN 'Cozumel'
           ELSE normalize(btrim(nombre), NFC)
         END
$$;

DO $$
DECLARE
  dup     record;  -- delegación sobrante
  destino integer; -- delegación que se queda
  tm      record;
  tomo_destino integer;
  choques integer;
BEGIN
  FOR dup IN
    SELECT d.id, d.nombre, visor_nombre_delegacion(d.nombre) AS oficial
      FROM visor_delegaciones d
  LOOP
    -- La que se queda: la que tiene más tomos (la original) entre las que
    -- traducen al mismo nombre oficial.
    SELECT d.id INTO destino
      FROM visor_delegaciones d
     WHERE visor_nombre_delegacion(d.nombre) = dup.oficial
     ORDER BY (SELECT count(*) FROM visor_tomos t WHERE t.delegacion_id = d.id) DESC, d.id
     LIMIT 1;
    CONTINUE WHEN destino = dup.id;

    FOR tm IN SELECT * FROM visor_tomos WHERE delegacion_id = dup.id LOOP
      SELECT t.id INTO tomo_destino
        FROM visor_tomos t
       WHERE t.delegacion_id = destino AND t.seccion_id = tm.seccion_id
         AND t.numero_romano = tm.numero_romano AND t.volumen = tm.volumen
         AND t.oficina_codigo = tm.oficina_codigo;

      IF tomo_destino IS NULL THEN
        UPDATE visor_tomos SET delegacion_id = destino WHERE id = tm.id;
      ELSE
        SELECT count(*) INTO choques
          FROM visor_fojas a JOIN visor_fojas b ON b.tomo_id = tomo_destino AND b.numero_foja = a.numero_foja
         WHERE a.tomo_id = tm.id;
        IF choques > 0 THEN
          RAISE EXCEPTION 'Tomo % % vol % de "%" choca con % foja(s) del de "%": revisar a mano',
            tm.numero_romano, tm.seccion_id, tm.volumen, dup.nombre, choques, dup.oficial;
        END IF;
        UPDATE visor_fojas        SET tomo_id = tomo_destino WHERE tomo_id = tm.id;
        UPDATE visor_inscripciones SET tomo_id = tomo_destino WHERE tomo_id = tm.id;
        DELETE FROM visor_tomos WHERE id = tm.id;  -- ya vacío
      END IF;
    END LOOP;

    RAISE NOTICE 'Delegación "%" (id %) unida a la id %', dup.nombre, dup.id, destino;
    DELETE FROM visor_delegaciones WHERE id = dup.id;  -- ya sin tomos
  END LOOP;

  UPDATE visor_delegaciones
     SET nombre = visor_nombre_delegacion(nombre)
   WHERE nombre <> visor_nombre_delegacion(nombre);
END $$;
