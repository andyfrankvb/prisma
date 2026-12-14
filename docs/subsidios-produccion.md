# Subsidios: publicación y despliegue

Dos módulos independientes: **Carga de Datos de Subsidios** y **Reportes de
Subsidios**. Frontend en `frontend/src/` y API en `src/modules/subsidios/`.
Se entregan constancias y cancelaciones; inscripciones queda fuera del alcance.

## Comportamiento aprobado

- Constancias: una solicitud por delegación y `llsolicitud`; contrato de 11 columnas.
- Cancelaciones: contrato de 10 columnas; **conteo provisional de trámites por
  delegación y NCI**, no conteo de actos individuales. Solo `BI38` / `Cancelación
  de gravamen`. Ambas fuentes fueron confirmadas como exclusivamente subsidiadas.
- NCI con varias referencias: se cuenta una vez; detalle muestra cada referencia
  y un icono de advertencia en todas las filas correspondientes al NCI.
- Mismo NCI y referencia con/sin folio: se absorbe la fila vacía en la que tiene
  folio. La procedencia y el original privado permiten revisar la información.
- Sin folio y sin pareja identificable: conservar y señalar. Dos folios distintos
  informados para el mismo NCI: conservar ambos y señalar; no elegir uno arbitrariamente.
- Recargas acumulativas: actualizar por la clave correspondiente, sin multiplicar
  trámites ni borrar los ausentes del archivo nuevo; conservar referencias previas.
  Retirar una referencia histórica en una corrección posterior exige revisión
  específica; no se presenta una carga acumulativa como sustitución integral.
- La previsualización no afecta reportes. El usuario confirma expresamente la carga.
- No se cargan datos, permisos de usuarios ni configuraciones de producción al publicar código.

## Archivos de esquema

En este orden, con los mismos nombres que registra el runner del repositorio:

1. `infra/postgres/migrations/2026-12-11_subsidios_constancias.sql`
2. `infra/postgres/migrations/2026-12-14_subsidios_cancelaciones.sql`

La segunda amplía el esquema de constancias sin reconstruirlo. No se editan
migraciones de otros módulos. El despliegue requiere la BD principal de PRISMA,
con `usuarios`, `modulos` y `usuario_modulos`; no las bases externas de consultas.

## Aplicación dirigida en el entorno de despliegue

Usar el runtime de la **imagen API nueva** y su `DATABASE_URL` ya configurada.
No copiar `.env` local, credenciales, seeds de administrador ni bases de pruebas.

```sh
node db/migrate-subsidios.mjs --check
node db/migrate-subsidios.mjs --apply
node db/migrate-subsidios.mjs --check
```

El primer comando es de solo lectura. `--apply` aplica únicamente las dos
migraciones de este módulo que falten en `schema_migrations`, en una transacción,
con bloqueo para evitar doble ejecución. No ejecuta baseline ni migraciones ajenas.
Si ambas ya están registradas, verifica las estructuras y no vuelve a aplicarlas.
El segundo `--check` debe mostrar `pendientes: []`.

Si el despliegue usa Docker Compose, conservar sus archivos, proyecto, overrides,
variables y conexión a la BD externa. Con la configuración efectiva del servidor,
ejecutar lo equivalente a lo siguiente; `COMPOSE` representa **el comando ya
utilizado allí**, no una variable que este documento configure:

```sh
$COMPOSE build app_api app_web
$COMPOSE run --rm --no-deps -T app_api node db/migrate-subsidios.mjs --check
$COMPOSE run --rm --no-deps -T app_api node db/migrate-subsidios.mjs --apply
$COMPOSE run --rm --no-deps -T app_api node db/migrate-subsidios.mjs --check
$COMPOSE up -d --no-deps app_api app_web
```

Aplicar el procedimiento habitual de respaldo de la BD principal antes del DDL.
No levantar `db_prod`, redis u otros servicios nuevos si el servidor ya dispone de
ellos. Este cambio no requiere reconstruir el worker, borrar volúmenes ni importar
la BD local. Registrar el commit y la imagen anterior para la recuperación operativa.

**Detalle de la base revisada:** `infra/scripts/deploy.sh` llama a
`node dist/db/migrate.js`, que no es la ubicación del runner en esa revisión.
El runner general vive en `db/migrate.mjs`. Este módulo ofrece el comando dirigido
anterior para no ejecutar accidentalmente pendientes ajenos. No ejecutar el
script general sin que el responsable revise ese punto y la configuración real.

## Imágenes, proxy y acceso

- `infra/docker/Dockerfile.api` compila backend y copia `db/` y las migraciones:
  incluye `db/migrate-subsidios.mjs` y los logos `db/recursos/subsidios/*.png`.
- `infra/docker/Dockerfile.web` compila `frontend/`; ambos servicios deben usar
  la misma revisión. No se agregaron dependencias ni se alteraron lockfiles.
- API: `POST /api/v1/subsidios/cargas/previsualizar`, multipart con `archivo` y
  `tipo=constancias|cancelaciones`; contrato e historial admiten `?tipo=...`.
  Reportes, Excel y PDF también filtran `tipo` en el servidor.
- Máximo de importación: 20 MB comprimidos, 100,000 filas y límites de XLSX
  descomprimido. Proxy y balanceador deben aceptar el multipart y su tiempo de proceso.
  Las plantillas Nginx revisadas permiten 200 MB y lectura de API de 60 segundos;
  verificar los valores efectivos del servidor y de cualquier proxy adicional.
- PDF: texto y tablas propios en carta horizontal, logos y márgenes; máximo
  20,000 filas de detalle. Para mayor volumen, usar Excel o reducir el periodo.
- Las migraciones crean las claves `carga_datos_subsidios` y `reportes_subsidios`.
  Asignar cada una desde la administración existente a las personas correspondientes.
  Carga y consulta se protegen de forma independiente en la API; SUPERADMIN conserva
  su acceso. Publicar el código no da acceso automáticamente a usuarios normales.
- Originales Excel privados en la BD, sin exponerlos mediante `/files`; descarga
  autenticada con permiso de carga. El historial toma el usuario de la sesión.

## Verificación después del despliegue

1. API saludable, sin errores de tablas/columnas faltantes. Primer acceso sin
   importaciones: estado vacío, no datos de prueba.
2. Usuario con carga: puede consultar contratos de 11 y 10 columnas y previsualizar.
   Usuario solo de reportes: consulta permitida, carga rechazada con HTTP 403.
3. Seleccionar pestaña correcta, previsualizar el Excel autorizado, revisar y
   confirmar manualmente. No adjuntar los Excel reales a PRs ni al repositorio.
4. Comprobar totales, meses, delegaciones, búsqueda y ambas reglas de duplicados.
   Repetir el mismo Excel: cero nuevos y cero actualizados si la información no cambió.
5. Exportar PDF de cada apartado y Excel del detalle, comprobando texto completo de
   NCI/referencias, logos, horizontal, márgenes y ausencia de mezcla entre tipos.

Reconciliación de QA con los archivos privados proporcionados:

| Fuente | Filas de entrada | Trámites únicos | Resultado |
|---|---:|---:|---|
| Constancias | 15,473 | 5,696 | 1,436 / 1,766 / 2,025 / 469 por delegación |
| Cancelaciones | 14,512 | 14,472 | 1,343 / 10,059 / 2,842 / 228 por delegación |

Orden: Chetumal / Cancún / Playa del Carmen / Cozumel. Cancelaciones: 23 filas
sin folio absorbidas, 17 NCI con varias referencias, 14,489 filas efectivas de
detalle. Son controles del archivo revisado, **no cifras que deban sembrarse**.

## Validación reproducible de código

```sh
npm run build
npm test -- src/tests/unit/subsidios.excel.test.ts src/tests/unit/subsidios.cancelaciones.test.ts --poolOptions.threads.singleThread
cd frontend
npm run build
npm test -- src/modules/subsidios/periodo.test.ts --poolOptions.threads.singleThread
```

Integración: PostgreSQL 15 descartable, base **`subsidios_prueba`**, nunca una base
del usuario. Desde la raíz del repositorio:

```sh
DATABASE_URL='postgresql://USUARIO:CLAVE@HOST:PUERTO/subsidios_prueba' \
SUBSIDIOS_TEST_DB=1 JWT_SECRET='solo-pruebas-descartables' \
npm test -- src/tests/integration/subsidios.integration.test.ts --poolOptions.threads.singleThread
```

La suite crea tablas mínimas y trunca sus datos entre pruebas; por eso exige esa
base aislada. Sin `SUBSIDIOS_TEST_DB=1` se omite; una suite omitida no demuestra
integración. Dos pruebas de reconciliación privada se omiten si no se aportan
`SUBSIDIOS_XLSX` y `SUBSIDIOS_CANCELACIONES_XLSX`; no versionar esos archivos.
Se validaron 34 pruebas unitarias, 5 de periodo y 13 de integración con los dos
archivos reales, además de navegador y PDF. No se accedió al servidor de producción.

## Recuperación

Las migraciones son aditivas y los originales permanecen privados. No eliminar
tablas ni registros para recuperar una versión de código. Una versión previa que
no distingue `tipo` puede contar las cancelaciones como constancias: si ya se
importaron cancelaciones, no volver a esa versión sin adaptación. Preferir corregir
hacia adelante o usar una versión compatible; cualquier restauración de la BD
requiere el procedimiento operativo que conserva las cargas posteriores.
