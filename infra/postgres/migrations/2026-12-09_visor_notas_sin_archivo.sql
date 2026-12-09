-- Lo que dictaminó el proveedor sobre documentos que NO entregó en archivo.
--
-- Los listados de digitalización traen renglones sin PDF: el proveedor marcó
-- la inscripción INEXISTENTE ("el registro no está en el libro físico"), o
-- comentó un tomo que no encontró ("FÍSICAMENTE NO SE ENCONTRÓ EL TOMO"). En
-- PEMR 2025 son 1,469 inscripciones y 3 tomos. Sin archivo no hay imagen que
-- registrar en `visor_imagenes_foja` —su `ruta_storage` es obligatoria y todo
-- el que la lee espera poder abrirla—, así que el dictamen se perdía y al
-- buscar el documento el Visor no decía nada.
--
-- Esta tabla guarda ese dictamen aparte, por campaña, colgado de la
-- inscripción o del tomo. El Visor lo muestra junto a las digitalizaciones,
-- sin opción de abrir. Lleva el mismo permiso que las observaciones
-- (`usuario_modulos.ver_observaciones`).
--
-- Aditiva: tabla nueva, no toca ninguna existente.
CREATE TABLE IF NOT EXISTS visor_notas_sin_archivo (
  id              serial       PRIMARY KEY,
  campania        varchar(20)  NOT NULL REFERENCES visor_campanias (clave),
  inscripcion_id  integer      REFERENCES visor_inscripciones (id) ON DELETE CASCADE,
  tomo_id         integer      REFERENCES visor_tomos (id) ON DELETE CASCADE,
  estatus         varchar(100),
  observaciones   text,
  created_at      timestamp    NOT NULL DEFAULT now(),
  -- O es de una inscripción o es de un tomo completo, nunca de los dos.
  CONSTRAINT ck_visor_notas_sin_archivo_destino
    CHECK ((inscripcion_id IS NULL) <> (tomo_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_visor_notas_sin_archivo_inscripcion
  ON visor_notas_sin_archivo (inscripcion_id, campania) WHERE inscripcion_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_visor_notas_sin_archivo_tomo
  ON visor_notas_sin_archivo (tomo_id, campania) WHERE tomo_id IS NOT NULL;
