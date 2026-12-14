# Generador Reportes y Carga de Datos de Reportes

Entrega acumulada aprobada localmente hasta el paquete 41. Frontend en `frontend/src/`; backend en `src/modules/reportes-estadisticos/` y `src/modules/carga-reportes/`.

## Comportamiento que debe conservarse

- Generador: trece reportes, cuatro grupos, selección de semana L–V, vista previa, PDF individual y conjunto de trece páginas. La semana identifica la edición; los indicadores acumulados incluyen las semanas anteriores hasta el corte.
- Portal Ciudadano acumula perfiles desde **14/03/2025** hasta el corte local de Quintana Roo. Cada fila es un perfil; el total no depende de CURP. No se limita al rango semanal.
- Carga de Datos es exclusiva de **SUPERADMIN**, tanto en la pantalla como en las rutas del backend. El selector oculta esa tarjeta a otros roles, incluso si tienen una asignación anterior.
- El responsable se toma de la sesión JWT verificada por el servidor. El campo es de sólo lectura; el servidor impone su nombre y su ID al guardar. Cambiar `fuente` o el nombre en el almacenamiento del navegador no permite atribuir una carga a otra persona. El historial anterior se conserva.
- La consulta administrativa de la API completa los campos vacíos. Antes de reemplazar una cifra escrita diferente, incluido cero, pide confirmación. Las ediciones hechas durante la consulta también se consideran. La consulta no guarda la versión.
- Validar, guardar, previsualizar en el Generador y descargar el PDF utilizan las cifras de la captura guardada. No ejecutan consultas ocultas para sustituirlas. Los porcentajes y sumas derivados siguen calculándose a partir de esos campos.
- No se necesita la antigua marca `usuariosRevisados`; se admite en entradas históricas y se elimina al validar de nuevo.
- El Generador no muestra controles API, diagnósticos o enlaces de carga. Sin versión para el corte muestra **Sin datos. Contacte al administrador.** Los cuatro reportes de datos fijos conservan su vigencia desde el período en que se guardaron; los nueve reportes por período requieren la captura exacta.
- El Top de trámites de Ciudadano, Portal Notarios y Foráneos ofrece 73 nombres únicos. La búsqueda ignora acentos y mayúsculas; admite ratón, flechas, Enter, Escape y texto libre. No muestra los prefijos técnicos BI/PM/T con número. Conserva los sufijos PM que distinguen personas morales.

## Integración y permisos

Rutas de pantalla: `/reportes-estadisticos` y `/carga-reportes-estadisticos`.
APIs: `/api/v1/reportes-estadisticos` y `/api/v1/carga-reportes-estadisticos`.
El Generador requiere sesión y asignación activa de `reportes_estadisticos`, con el bypass de SUPERADMIN ya existente. La Carga exige además SUPERADMIN. Las nuevas rutas se montan **antes** del router genérico `/api/v1` de oficios para evitar que éste intercepte sus solicitudes.

El selector añade dos entradas sin sustituir las demás. Conserva la navegación habitual del administrador; `?elegir=1` permite abrir deliberadamente el selector con ese rol.

No se cambian Acervo, Gestión, Oficialía, Conciliación, Subsidios, usuarios o sus permisos existentes. No se modifica el middleware compartido de autenticación. No hay paquetes npm nuevos ni cambios en locks. Los estilos del módulo son los ya revisados en QA local.

## Datos y migraciones

Sobre la **base principal de PRISMA**, mediante el runner vigente, en este orden:

1. `2026-12-13_carga_reportes_estadisticos.sql`: tabla `reportes_capturas` y alta del módulo de carga.
2. `2026-12-13_generador_reportes.sql`: alta de Generador Reportes.
3. `2026-12-13_reportes_captura_provisional_13.sql`: amplía el CHECK de reportes capturables a trece; conserva las versiones existentes.
4. `2026-12-13_reportes_produccion.sql`: descripciones finales, sin etiquetas de datos simulados; conserva el estado activo/inactivo de filas existentes.

Se conserva el SQL histórico y se añade la corrección final en otra migración. No hay INSERT de cifras, datos dummy, cuentas ni asignaciones a `usuario_modulos`. No ejecutar estas migraciones contra Motor BI, GISNET, bases registrales ni otra base auxiliar.

El runner `npm run db:migrate` aplica **todas** las migraciones pendientes del repositorio. Antes de ejecutarlo, comparar los nombres de `infra/postgres/migrations/` con `schema_migrations`, confirmar respaldo y coordinar cualquier pendiente ajena a esta entrega. No volver a ejecutar seeds de administrador ni hacer sincronizaciones/importaciones de otros módulos.

**Las capturas locales no viajan en el bundle.** Para publicar una edición en producción, un administrador debe capturar, validar y guardar allí las cifras revisadas de cada reporte. El caso 19,612 al 11/12/2026 es una prueba de conservación de valores; no es una constante del sistema ni una carga automática. Si se requiere transportar datos históricos locales, preparar una transferencia de datos separada, con usuarios y períodos verificados.

## Motor BI y límites conocidos

Sólo el backend usa `REPORTES_BI_URL` y, si se requiere Bearer, `REPORTES_BI_TOKEN`. La plantilla `.env.example` contiene los nombres, sin credenciales. El entorno privado de `app_api` debe tener acceso a la red institucional. No usar variables `VITE_*` para la URL privada o el token.

El backend consume esquema y filas crudas de `/api/report/dataset/:id` y `/api/report/execute`. Ordena y pagina explícitamente y comprueba dos pasadas iguales antes de publicar un resumen. No publica totales parciales. La lectura de cada página tiene su propio límite de tiempo; una extracción administrativa dura como máximo quince minutos.

Los trabajos se inician con respuesta 202 y se consultan mediante peticiones breves. El sondeo muestra progreso y permite cancelar; cambiar reporte/período cancela la consulta. Los trabajos pertenecen al usuario que los inicia. No se envían perfiles, CURP o folios al navegador.

Los trabajos viven **en memoria de un proceso**: el compose actual tiene una sola API. Reiniciar la API cancela consultas pendientes. Para varias réplicas se necesita afinidad de solicitudes o almacenamiento compartido de trabajos; esta entrega no implementa una cola distribuida. Las capturas guardadas permanecen en PostgreSQL.

Actualmente sólo hay equivalencia confirmada para pegar **Usuarios de Portal Ciudadano** en su campo. Las demás cantidades son de revisión; faltan fuentes o reglas para consultas, firmas, clasificación de inscripciones/certificaciones, padrón de notarios, vigencias y CONAVI. No asignar todos los actos de SIQROO a un indicador de otro significado. La lentitud institucional de Notarios sigue pendiente del diagnóstico 37; no está corregida en esta entrega.

No se llevan instaladores PowerShell locales, guardias `prisma_local`, cambios transitorios de Nginx ni aumentos globales de timeout al servidor. El flujo administrativo en segundo plano no necesita mantener abierta una petición de quince minutos.

## Verificación antes de integrar

Desde la raíz:

```sh
npm run build
npx vitest run src/tests/unit/reportes-estadisticos.test.ts src/tests/unit/carga-reportes.test.ts src/tests/unit/motor-bi.test.ts src/tests/unit/origen-bi.test.ts src/tests/unit/resumen-bi.test.ts src/tests/unit/tareas-bi.test.ts src/tests/unit/reportes-completo.test.ts
```

Desde `frontend/`:

```sh
npm run build
npm test -- --run
```

Los Dockerfiles vigentes ya separan frontend y backend; construir `app_api` y `app_web` con el flujo del proyecto. No sustituirlos por los contenedores de desarrollo `app_vite` o `prisma_local_*`.

Las pruebas de navegador y PostgreSQL de preparación se describen en `VERIFICACION.json`. Los fixtures permanecen fuera del despliegue y no constituyen validación de la red institucional. La puesta en servicio debe comprobar `/health`, login, permisos, lectura de capturas y PDF con la base de producción.

## Puesta en servicio y reversión

1. Revisar el diff de la rama respecto de `main` actual, preservar integraciones posteriores y pasar las compilaciones/pruebas. Integrar por PR, sin push directo a `main` ni force push.
2. Registrar SHA e imágenes actuales y tener respaldo verificable de la base. Configurar las variables BI únicamente en el entorno privado del backend.
3. Revisar pendientes y aplicar las cuatro migraciones por el procedimiento vigente. Construir/desplegar API y web con `docker-compose.prod.yml` y las opciones del servidor real, conservando redes, volúmenes, SMB y Redis existentes.
4. Asignar Generador sólo a las cuentas autorizadas desde Administración. SUPERADMIN carga las cifras del corte en producción; validar y guardar cada reporte que vaya a entregarse.
5. Probar un administrador y un lector: responsable no editable; 19,612 escrito permanece en campo/vista/PDF; una propuesta API diferente pide confirmación; búsqueda de nombres sin BI; lector sin botón de API o carga; 401 sin sesión, 403 sin autorización; falta de captura muestra el mensaje genérico; PDF conjunto sólo cuando estén los trece reportes completos. Comprobar navegación de módulos ajenos.
6. Si falla, volver a las imágenes/SHA previos por el flujo del servidor y deshabilitar los dos módulos desde Administración según corresponda. Conservar `reportes_capturas` y su historial. No borrar tablas ni revertir los trece identificadores mientras existan capturas. Las migraciones de esta entrega son aditivas respecto del resto del sistema.
