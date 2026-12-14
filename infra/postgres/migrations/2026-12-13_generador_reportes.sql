-- Sólo registra el módulo: sus cifras siguen en el proveedor dummy del backend.
-- Los permisos de otras personas se asignan desde Administración de PRISMA.
INSERT INTO modulos (clave, nombre_display, descripcion, activo, orden)
VALUES ('reportes_estadisticos', 'Generador Reportes',
        'Trece reportes institucionales, vista previa y exportación a PDF. Datos simulados.', true, 110)
ON CONFLICT (clave) DO UPDATE SET nombre_display = EXCLUDED.nombre_display;
