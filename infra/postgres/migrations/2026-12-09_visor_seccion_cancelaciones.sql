-- Grupo "Cancelaciones" del Visor.
--
-- PEMR 2025 entrega, junto a los libros de las secciones I–V de Cozumel, 17
-- libros de cancelaciones (1991–2002, unas 15 mil páginas). No son una sección
-- registral, pero el Visor organiza todo el acervo por `visor_secciones`: sin
-- un renglón propio no habría dónde consultarlos.
--
-- En pantalla se llama solo "Cancelaciones", sin número. `numero` es
-- obligatorio en la tabla, así que lleva 99 como clave interna: fuera de la
-- serie de las secciones registrales (1–7) para no ocupar el lugar de una
-- "octava" ni presentarse como tal, y al final de los filtros, que ordenan por
-- este campo. El frontend muestra el nombre cuando no es una "Sección …".
--
-- Aditiva e idempotente.
INSERT INTO visor_secciones (numero, nombre)
SELECT 99, 'Cancelaciones'
 WHERE NOT EXISTS (SELECT 1 FROM visor_secciones WHERE numero = 99 OR nombre = 'Cancelaciones');
