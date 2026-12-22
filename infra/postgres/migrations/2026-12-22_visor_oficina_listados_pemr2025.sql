-- Oficina correcta de 16 tomos del Visor, según los listados PEMR 2025.
--
-- SID guardó algunos archivos de una oficina en la carpeta de otra, y el tomo
-- se cargó con la oficina de la carpeta. Los listados de PEMR 2025 (solo hay de
-- Cozumel y de Othón P. Blanco) identifican 31 de esas inscripciones, en estos
-- 16 tomos (CXXXVI-…-0007 viene en el listado con volumen 01_01 y en SID 01_02). El código de oficina de su nombre (01, 04) dice lo mismo que el
-- listado en los 98,595 renglones.
--
-- Si el tomo ya existe en la oficina correcta, sus fojas e inscripciones pasan
-- a él y se quita el renglón de tomo que quedó vacío; si no, solo cambia de
-- oficina. No se borra ninguna foja, inscripción ni imagen. Si dos fojas
-- chocan, se detiene todo para revisarlo a mano.
--
-- Idempotente: si ya está aplicada no hace nada.

DO $$
DECLARE
  tm           record;
  tomo_destino integer;
  choques      integer;
  corregidos   integer := 0;
BEGIN
  FOR tm IN
    SELECT t.id, t.seccion_id, t.numero_romano, t.volumen, t.oficina_codigo, bien.id AS delegacion_correcta
      FROM (VALUES
        ('Benito Juárez',    'CCLXXIX', '03_04', '01', 'Othón P. Blanco'),
        ('Benito Juárez',    'CCCXCIX', '01_03', '01', 'Othón P. Blanco'),
        ('Playa del Carmen', 'CDVI',    '01_02', '01', 'Othón P. Blanco'),
        ('Cozumel',          'DXXIV',   '01_01', '01', 'Othón P. Blanco'),
        ('Othón P. Blanco',  'CXXXVI',  '01_02', '04', 'Cozumel'),
        ('Othón P. Blanco',  'CXLIV',   '01_02', '04', 'Cozumel'),
        ('Playa del Carmen', 'I',       '01_02', '04', 'Cozumel'),
        ('Playa del Carmen', 'X',       '01_02', '04', 'Cozumel'),
        ('Playa del Carmen', 'XIa',     '02_02', '04', 'Cozumel'),
        ('Playa del Carmen', 'XVII',    '01_01', '04', 'Cozumel'),
        ('Playa del Carmen', 'XVIII',   '01_01', '04', 'Cozumel'),
        ('Playa del Carmen', 'XIX',     '01_01', '04', 'Cozumel'),
        ('Playa del Carmen', 'XXVIII',  '02_02', '04', 'Cozumel'),
        ('Playa del Carmen', 'XXXI',    '01_01', '04', 'Cozumel'),
        ('Playa del Carmen', 'XXXIII',  '01_02', '04', 'Cozumel'),
        ('Playa del Carmen', 'XXXIX',   '01_01', '04', 'Cozumel')
      ) AS c (oficina_actual, numero_romano, volumen, oficina_codigo, oficina_correcta)
      JOIN visor_delegaciones mal  ON mal.nombre  = c.oficina_actual
      JOIN visor_delegaciones bien ON bien.nombre = c.oficina_correcta
      JOIN visor_secciones    s    ON s.numero = 1
      JOIN visor_tomos        t    ON t.delegacion_id  = mal.id
                                  AND t.seccion_id     = s.id
                                  AND t.numero_romano  = c.numero_romano
                                  AND t.volumen        = c.volumen
                                  AND t.oficina_codigo = c.oficina_codigo
  LOOP
    SELECT t.id INTO tomo_destino
      FROM visor_tomos t
     WHERE t.delegacion_id  = tm.delegacion_correcta
       AND t.seccion_id     = tm.seccion_id
       AND t.numero_romano  = tm.numero_romano
       AND t.volumen        = tm.volumen
       AND t.oficina_codigo = tm.oficina_codigo;

    IF tomo_destino IS NULL THEN
      UPDATE visor_tomos SET delegacion_id = tm.delegacion_correcta WHERE id = tm.id;
    ELSE
      SELECT count(*) INTO choques
        FROM visor_fojas a
        JOIN visor_fojas b ON b.tomo_id = tomo_destino AND b.numero_foja = a.numero_foja
       WHERE a.tomo_id = tm.id;
      IF choques > 0 THEN
        RAISE EXCEPTION 'Tomo % vol. %: % foja(s) ya existen en la oficina correcta; revisar a mano',
          tm.numero_romano, tm.volumen, choques;
      END IF;
      UPDATE visor_fojas             SET tomo_id = tomo_destino WHERE tomo_id = tm.id;
      UPDATE visor_inscripciones     SET tomo_id = tomo_destino WHERE tomo_id = tm.id;
      UPDATE visor_notas_sin_archivo SET tomo_id = tomo_destino WHERE tomo_id = tm.id;
      DELETE FROM visor_tomos WHERE id = tm.id;  -- ya vacío
    END IF;
    corregidos := corregidos + 1;
  END LOOP;
  RAISE NOTICE 'Tomos corregidos: %', corregidos;
END $$;
