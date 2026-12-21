-- Nombres oficiales de las entregas de 2023 y 2024: "PEMR", con R, como
-- PEMR 2025. Las carpetas de la 175 se llaman PEM2023 / PEM2024 (sin R) y así
-- se quedan; la clave interna (V_PEM2023, V_PEM2024) tampoco cambia, porque es
-- la que llevan las imágenes.
--
-- Solo renombra si conserva el nombre original: si alguien ya lo cambió a
-- mano, se respeta. Idempotente.
UPDATE visor_campanias SET nombre = 'PEMR 2023' WHERE clave = 'V_PEM2023' AND nombre = 'PEM 2023';
UPDATE visor_campanias SET nombre = 'PEMR 2024' WHERE clave = 'V_PEM2024' AND nombre = 'PEM 2024';
