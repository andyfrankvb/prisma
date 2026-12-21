-- Nombre visible de cada proyecto de digitalización: "Digitalización" y el
-- año que le corresponde. Deja de usarse "PEMR 2023…" y "Proyecto 2009".
-- La clave interna (V_SID, V_PEM2023, V_PEM2024, V_PEMR2025, V_PEMR2026) no
-- cambia, porque es la que llevan las imágenes y los permisos.
--
-- Solo renombra si conserva el nombre anterior: si alguien ya lo cambió a
-- mano, se respeta. Idempotente.
UPDATE visor_campanias SET nombre = 'Digitalización 2009' WHERE clave = 'V_SID'      AND nombre = 'Proyecto 2009';
UPDATE visor_campanias SET nombre = 'Digitalización 2023' WHERE clave = 'V_PEM2023'  AND nombre = 'PEMR 2023';
UPDATE visor_campanias SET nombre = 'Digitalización 2024' WHERE clave = 'V_PEM2024'  AND nombre = 'PEMR 2024';
UPDATE visor_campanias SET nombre = 'Digitalización 2025' WHERE clave = 'V_PEMR2025' AND nombre = 'PEMR 2025';
UPDATE visor_campanias SET nombre = 'Digitalización 2026' WHERE clave = 'V_PEMR2026' AND nombre = 'PEMR 2026';

-- La descripción de la primera digitalización nombraba a la de 2025 con el
-- nombre anterior.
UPDATE visor_campanias
   SET descripcion = replace(descripcion, 'empieza con PEMR 2025', 'empieza con la Digitalización 2025')
 WHERE clave = 'V_SID' AND descripcion LIKE '%empieza con PEMR 2025%';
