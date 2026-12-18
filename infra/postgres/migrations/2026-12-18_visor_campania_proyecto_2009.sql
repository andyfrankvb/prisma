-- Nombre oficial de la primera digitalización del acervo: "Proyecto 2009".
-- La clave interna (V_SID) no cambia, porque es la que llevan las imágenes.
--
-- Solo renombra si conserva el nombre original: si alguien ya lo cambió a
-- mano, se respeta. Idempotente.
UPDATE visor_campanias SET nombre = 'Proyecto 2009' WHERE clave = 'V_SID' AND nombre = 'Primera digitalización';
