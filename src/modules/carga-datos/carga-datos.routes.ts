/**
 * Routes: Carga de Datos (Reportes)
 * File: src/modules/carga-datos/carga-datos.routes.ts
 */

import { Router } from 'express';
import multer      from 'multer';
import fs          from 'fs';
import { authenticate } from '../../middleware/auth.middleware';
import {
  postSatqIngresos,
  postSiqrooLineas,
  getEstimacion,
  putEstimacion,
  getIntegracionSiqroo,
  putIntegracionSiqroo,
  postSincronizarSiqroo,
  getLog,
} from './carga-datos.controller';
import { postSatqTrabajo, postConfirmarTrabajo, getTrabajo } from './carga-datos.trabajos.controller';
import { DIR_CARGAS } from './satq-trabajos.service';

const router = Router();

router.use(authenticate);

// Los reportes SATQ pueden traer varios años de historia en un solo archivo
// (una hoja por mes) — hasta 80 MB da margen sin ser un riesgo real.
const uploadSatq = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 80 * 1024 * 1024 },
});

router.post('/satq-ingresos', uploadSatq.single('archivo'), postSatqIngresos);

// Extracto de SIQROO: un mes son ~40 mil filas y < 1 MB; el mismo límite sobra.
router.post('/siqroo-lineas', uploadSatq.single('archivo'), postSiqrooLineas);

// Carga en segundo plano: el archivo va a disco (no a memoria) y se procesa
// fuera de la petición, así un reporte grande no choca con el límite de nginx.
// El nombre en disco lo pone multer (aleatorio); el original queda en la base.
fs.mkdirSync(DIR_CARGAS, { recursive: true });
const uploadSatqADisco = multer({
  dest:   DIR_CARGAS,
  limits: { fileSize: 80 * 1024 * 1024 },
});

router.post('/satq-ingresos/trabajos',  uploadSatqADisco.single('archivo'), postSatqTrabajo);
router.post('/trabajos/:id/confirmar',  postConfirmarTrabajo);
router.get ('/trabajos/:id',            getTrabajo);

router.get('/estimacion', getEstimacion);
router.put('/estimacion', putEstimacion);

router.get ('/integracion-siqroo',              getIntegracionSiqroo);
router.put ('/integracion-siqroo',              putIntegracionSiqroo);
router.post('/integracion-siqroo/sincronizar',  postSincronizarSiqroo);

router.get('/log', getLog);

export default router;
