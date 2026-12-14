-- Extiende la captura existente; conserva todas las versiones y permisos.
-- El runner local ejecuta este archivo en una transacción independiente.
ALTER TABLE public.reportes_capturas
  DROP CONSTRAINT IF EXISTS reportes_capturas_reporte_check;
ALTER TABLE public.reportes_capturas
  ADD CONSTRAINT reportes_capturas_reporte_check CHECK (
    reporte IN ('pemr','cear','catastro','satq','costos','autoridades','infonavit',
                'ciudadano','portal-notarios','notarios','foraneos','alertas','vivienda')
  );
