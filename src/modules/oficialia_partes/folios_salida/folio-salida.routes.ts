/**
 * Routes: Folio de salida (Oficialía de Partes)
 * File: src/modules/oficialia_partes/folios_salida/folio-salida.routes.ts
 *
 * Mount in your main app:
 *   app.use('/api/v1', folioSalidaRouter);
 * (Después de `oficiosRouter`, que ya aplica `authenticate` — mismo montaje.)
 */
import { Router } from 'express';
import { authenticate } from '../../../middleware/auth.middleware';
import { generarFolioSalidaHandler, getFolioSalida } from './folio-salida.controller';

const router = Router();
router.use(authenticate);

/** GET /oficios/:id/folio-salida — folio del oficio + qué puede hacer el usuario */
router.get('/oficios/:id/folio-salida', getFolioSalida);

/** POST /oficios/:id/folio-salida — genera el folio en SID y lo anota en el oficio */
router.post('/oficios/:id/folio-salida', generarFolioSalidaHandler);

export default router;
