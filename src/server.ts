/**
 * Server entry point
 * File: src/server.ts
 */

// ── Validate env FIRST — fails fast if required vars are missing ──
import { validateApiEnv } from './utils/env';
validateApiEnv();

import http    from 'http';
import express, { Request, Response, NextFunction } from 'express';
import cors    from 'cors';
import helmet  from 'helmet';
import path    from 'path';
import jwt     from 'jsonwebtoken';
import bcrypt  from 'bcrypt';
import pinoHttp from 'pino-http';

import oficiosRouter        from './modules/oficialia_partes/oficios.routes';
import folioSalidaRouter    from './modules/oficialia_partes/folios_salida/folio-salida.routes';
import usuariosRouter       from './modules/usuarios/usuarios.routes';
import filesRouter          from './modules/files/files.routes';
import notificacionesRouter from './modules/notificaciones/notificaciones.routes';
import directorRouter       from './modules/director/director.routes';
import adminRouter          from './modules/admin/admin.routes';
import recursosRouter       from './modules/recursos/recursos.routes';
import eventosRouter        from './modules/eventos/eventos.routes';
import correspondenciaRouter from './modules/correspondencia/paquetes.routes';
import tramitesRouter       from './modules/tramites/tramites.routes';
import satqRouter           from './modules/satq/satq.routes';
import freRouter             from './modules/fre/fre.routes';
import actosRouter           from './modules/actos/actos.routes';
import productividadRouter   from './modules/productividad/productividad.routes';
import programasSocialesRouter from './modules/programas-sociales/programas-sociales.routes';
import cargaDatosRouter      from './modules/carga-datos/carga-datos.routes';
import subsidiosRouter       from './modules/subsidios/subsidios.routes';
import maquinasRouter        from './modules/maquinas/maquinas.routes';
import consultasRouter       from './modules/consultas/consultas.routes';
import ticketsRouter         from './modules/tickets/tickets.routes';
import visorDocumentosRouter from './modules/visor_documentos/visor.routes';
import { crearModuloAcervo } from './modules/acervo/acervo.module';
import gestionRouter from './modules/gestion/gestion.routes';
import foliosOficiosRouter from './modules/folios_oficios/folios-oficios.routes';
import { crearConsultaSatqRouter } from './modules/consulta_satq/consulta-satq.routes';
import reportesEstadisticosRouter from './modules/reportes-estadisticos/reportes.routes';
import cargaReportesRouter from './modules/carga-reportes/carga.routes';
import cron from 'node-cron';
import { runSiqrooSync } from './integraciones/siqroo.sync';
import { runConsultasSync } from './integraciones/consultas.sync';
import { startNotificationService } from './notifications';
import { loginLimiter } from './middleware/rate-limit.middleware';
import { AppError } from './utils/AppError';
import { logger }   from './utils/logger';
import { db }       from './db';
import { registerOficialiaPartes }    from './modules/oficialia_partes/oficios.registry';
import { registerSupervisionEventos } from './modules/eventos/eventos.registry';
import { registerTramitesSeguimiento } from './modules/tramites/tramites.registry';

const app  = express();
const PORT = Number(process.env.PORT ?? 3000);
const isProd = process.env.NODE_ENV === 'production';

/**
 * Detrás de nginx: una sola salto de proxy.
 *
 * Sin esto, `req.ip` sería siempre la IP del contenedor de nginx y cualquier
 * límite por IP caería sobre todos los usuarios a la vez en lugar de sobre
 * quien abusa. nginx envía `X-Forwarded-For` (infra/nginx/app.conf.template).
 *
 * El valor es 1 —un salto— y no `true`: confiar en toda la cadena permitiría a
 * un cliente inventar su propia IP agregando encabezados.
 */
app.set('trust proxy', 1);

// ── Security headers ──────────────────────────────────────────
app.use(helmet({
  /**
   * CSP desactivado aquí, y HOY NO LO PONE NADIE MÁS.
   *
   * El comentario anterior decía «CSP is handled by Nginx in production». No es
   * cierto en la configuración que se despliega: la directiva vive solo en
   * `infra/nginx/app.conf.https.template`, y `infra/docker/Dockerfile.web` copia
   * a la imagen `app.conf.template` —la de HTTP—, que no la tiene. La plantilla
   * con CSP y HSTS nunca entra al contenedor.
   *
   * Sí están los otros encabezados, en `infra/nginx/nginx.conf`:
   * X-Frame-Options, X-Content-Type-Options, X-XSS-Protection y Referrer-Policy.
   *
   * Pendiente de decisión: activarlo aquí para las respuestas del API, o
   * agregarlo a `app.conf.template`. Mientras se decida, que el código no
   * afirme una protección que no existe.
   */
  contentSecurityPolicy: false,
}));

// ── CORS ──────────────────────────────────────────────────────
const allowedOrigins = (process.env.CORS_ORIGINS ?? process.env.APP_URL ?? 'http://localhost')
  .split(',')
  .map((o) => o.trim());

app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (curl, Postman, server-to-server)
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin) || !isProd) return callback(null, true);
    callback(new Error(`CORS: origin ${origin} not allowed`));
  },
  credentials: true,
  methods:     ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Gestion-Consulta'],
}));

// ── Request logging (pino-http) ───────────────────────────────
app.use(pinoHttp({
  logger,
  // No loguear health checks — demasiado ruido
  autoLogging: {
    ignore: (req) => req.url === '/health',
  },
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400)        return 'warn';
    return 'info';
  },
}));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// ── Static: uploaded files ────────────────────────────────────
app.use('/files', express.static(path.join(process.cwd(), 'storage')));

// ── Health check ──────────────────────────────────────────────
app.get('/health', (_req, res) => res.json({ status: 'ok', ts: new Date() }));

// ── Auth: login ───────────────────────────────────────────────
app.post('/api/v1/auth/login', loginLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body;

    // Se inicia sesión con el usuario (sin dominio). Si escriben el correo
    // completo (usuario@dominio), tomamos solo la parte anterior al '@'.
    if (!email || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({ message: 'Usuario inválido' });
    }
    if (!password || typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ message: 'Contraseña inválida' });
    }

    const usuario = email.toLowerCase().trim().split('@')[0];

    const user = await db('usuarios as u')
      .join('catalogo_unidades as cu', 'cu.id', 'u.unidad_id')
      .where({ 'u.email': usuario })
      .select(
        'u.id', 'u.nombre', 'u.email', 'u.password_hash',
        'u.rol', 'u.unidad_id', 'u.activo', 'u.password_debe_cambiar',
        'cu.tipo as unidad_tipo',
      )
      .first();

    // Constant-time comparison to prevent timing attacks
    const dummyHash = '$2b$10$invalidhashfortimingprotection000000000000000000000000';
    const valid = user
      ? await bcrypt.compare(password, user.password_hash)
      : await bcrypt.compare(password, dummyHash).then(() => false);

    if (!user || !valid) {
      return res.status(401).json({ message: 'Credenciales inválidas' });
    }

    if (user.activo === false) {
      return res.status(403).json({ message: 'Usuario inactivo. Contacta al administrador.' });
    }

    const token = jwt.sign(
      {
        id:          user.id,
        nombre:      user.nombre,
        email:       user.email,
        rol:         user.rol,
        oficina_id:  user.unidad_id,   // mantiene compatibilidad con código existente
        unidad_id:   user.unidad_id,
        unidad_tipo: user.unidad_tipo, // tipo de unidad para routing sin depender de IDs
      },
      process.env.JWT_SECRET!,
      { expiresIn: process.env.JWT_EXPIRES_IN ?? '8h' },
    );

    res.json({
      token,
      // La pantalla necesita saberlo aquí para llevarlo directo al cambio. Si no,
      // entraría al tablero y recibiría un 403 detrás de otro sin entender por qué.
      debe_cambiar_password: Boolean(user.password_debe_cambiar),
      user: {
        id:          user.id,
        nombre:      user.nombre,
        email:       user.email,
        rol:         user.rol,
        oficina_id:  user.unidad_id,
        unidad_id:   user.unidad_id,
        unidad_tipo: user.unidad_tipo,
      },
    });
  } catch (err) { next(err); }
});

// ── API routes ────────────────────────────────────────────────
// OJO: recursos va PRIMERO porque tiene rutas públicas (las consume el login sin
// token) y `oficiosRouter` está montado en /api/v1 con authenticate, por lo que
// interceptaría cualquier ruta declarada después.
app.use('/api/v1/recursos',       recursosRouter);
// Correspondencia va aquí arriba por lo mismo: sus rutas del QR se abren desde la
// cámara del teléfono y NO piden token. Montado después de `oficiosRouter`, el
// `authenticate` de aquel las alcanzaba y respondían «Token requerido» — que es
// justo el aviso del comentario de arriba, cumpliéndose.
app.use('/api/v1/correspondencia', correspondenciaRouter);
// Consultas también va aquí arriba por lo mismo: `POST /consultas` la llama el
// kiosco de Consulta Pública (SIQROO) sin sesión — montada después de
// `oficiosRouter` respondía «Token requerido» aunque su propio router no pide
// autenticación para esa ruta.
app.use('/api/v1/consultas',      consultasRouter);
app.use('/api/v1/reportes-estadisticos', reportesEstadisticosRouter);
app.use('/api/v1/carga-reportes-estadisticos', cargaReportesRouter);
app.use('/api/v1/gestion',        gestionRouter);
app.use('/api/v1/folios-oficios', foliosOficiosRouter);
app.use('/api/v1/consulta-satq',  crearConsultaSatqRouter());
app.use('/api/v1/subsidios',      subsidiosRouter);
app.use('/api/v1',                oficiosRouter);
app.use('/api/v1',                folioSalidaRouter);
app.use('/api/v1/usuarios',       usuariosRouter);
app.use('/api/v1/files',          filesRouter);
app.use('/api/v1/notificaciones', notificacionesRouter);
app.use('/api/v1/director',       directorRouter);
app.use('/api/v1/admin',          adminRouter);
app.use('/api/v1/eventos',        eventosRouter);
app.use('/api/v1/tramites',       tramitesRouter);
app.use('/api/v1/satq',           satqRouter);
app.use('/api/v1/fre',            freRouter);
app.use('/api/v1/actos',          actosRouter);
app.use('/api/v1/productividad',  productividadRouter);
app.use('/api/v1/programas-sociales', programasSocialesRouter);
app.use('/api/v1/carga-datos',    cargaDatosRouter);
app.use('/api/v1/maquinas',       maquinasRouter);
app.use('/api/v1/tickets',        ticketsRouter);
app.use('/api/v1/visor-documentos', visorDocumentosRouter);
app.use('/api/v1/acervo', crearModuloAcervo());

// ── 404 handler ───────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ message: 'Ruta no encontrada' });
});

// ── Global error handler ──────────────────────────────────────
app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
  let status  = err.statusCode ?? 500;
  let message = err.message    ?? 'Error interno del servidor';

  // Errores de subida (multer) → mensajes claros en español, status correcto
  if (err?.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      status  = 413;
      message = 'El archivo supera el tamaño máximo permitido (20 MB).';
    } else {
      status  = 400;
      message = `No se pudo procesar el archivo: ${err.message}`;
    }
  }

  // Log all errors in production; only 5xx in development
  if (isProd || status >= 500) {
    logger.error({ err, method: req.method, path: req.path, status }, err.message);
  } else if (status >= 400) {
    logger.warn({ method: req.method, path: req.path, status }, err.message);
  }

  // Never leak stack traces to the client. `detalles` es la única carga extra
  // que se propaga, y solo si el propio error la puso a propósito (por ejemplo,
  // la lista de oficios parecidos al detectar un posible duplicado).
  res.status(status).json(err.detalles ? { message, detalles: err.detalles } : { message });
});

// ── Start ─────────────────────────────────────────────────────
const server = http.createServer(app);
startNotificationService(server);

// ── Sincronización mensual con SIQROO ──────────────────────────
// Corre aquí (dentro de app_api) y no en el worker separado porque, a
// diferencia del scheduler de vencimientos, este proyecto no tiene un
// contenedor de worker corriendo en local todavía — para un cron mensual
// (muy baja frecuencia) vale más tenerlo garantizado corriendo que "en el
// proceso correcto". Si más adelante se conteneriza el worker, mover este
// registro a src/worker/index.ts es un cambio de una línea: runSiqrooSync
// ya vive en src/integraciones/, no acoplado a este archivo.
// runSiqrooSync ya revisa sola si la integración está configurada/activa —
// si no, no hace nada (no falla, no manda alertas de más).
const CRON_SYNC_SIQROO = '0 3 1 * *'; // 03:00, día 1 de cada mes
if (cron.validate(CRON_SYNC_SIQROO)) {
  cron.schedule(CRON_SYNC_SIQROO, () => {
    logger.info('Cron: iniciando sincronización mensual con SIQROO…');
    runSiqrooSync(null).catch((err) => logger.error({ err }, 'Error inesperado en la sincronización mensual con SIQROO'));
  });
  logger.info(`Cron de sincronización SIQROO registrado (${CRON_SYNC_SIQROO})`);
} else {
  logger.error('Expresión de cron inválida para la sincronización SIQROO — no se registró');
}

// ── Sincronización con la API de Consulta Pública (SID) ─────────
// Cada 5 minutos, no mensual como la de SIQROO: SID recibe ~11 búsquedas por
// minuto y el Catálogo de Vigilancia pierde sentido si sus alertas llegan al
// día siguiente. Una corrida en régimen normal son 1 o 2 páginas de 50.
// runConsultasSync también revisa sola si la integración está activa.
const CRON_SYNC_CONSULTAS = '*/5 * * * *';
if (cron.validate(CRON_SYNC_CONSULTAS)) {
  cron.schedule(CRON_SYNC_CONSULTAS, () => {
    runConsultasSync(null).catch((err) => logger.error({ err }, 'Error inesperado en la sincronización con la API de Consulta Pública'));
  });
  logger.info(`Cron de sincronización de Consulta Pública registrado (${CRON_SYNC_CONSULTAS})`);
} else {
  logger.error('Expresión de cron inválida para la sincronización de Consulta Pública — no se registró');
}

// ── Registrar módulos en el ModuleRegistry ────────────────────
registerOficialiaPartes();
registerSupervisionEventos();
registerTramitesSeguimiento();

server.listen(PORT, () => {
  logger.info(`Servidor corriendo en http://localhost:${PORT} (${process.env.NODE_ENV ?? 'development'})`);
});
