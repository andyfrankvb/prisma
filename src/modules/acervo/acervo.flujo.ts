import type { Request, Response } from 'express';
import { AppError } from '../../utils/AppError';

/** El cliente solicita explícitamente el listado progresivo. El resto sigue recibiendo JSON. */
export function flujoAcervo(req: Request, res: Response) {
  res.set('Cache-Control', 'private, no-store, no-transform');
  res.vary('Accept');
  const activo = req.get('accept') === 'application/x-ndjson';
  let pulso: ReturnType<typeof setInterval> | undefined;
  const emitir = (evento: object) => {
    if (res.writableEnded || res.destroyed) return;
    if (!res.headersSent) {
      res.set('X-Accel-Buffering', 'no');
      res.type('application/x-ndjson');
    }
    res.write(JSON.stringify(evento) + '\n');
  };
  const detener = () => { if (pulso) clearInterval(pulso); };
  res.once('close', detener);
  return {
    iniciar() {
      if (!activo || pulso || res.destroyed || res.writableEnded) return;
      if (!res.headersSent) emitir({ tipo: 'procesando' });
      pulso = setInterval(() => {
        if (!res.writableNeedDrain) emitir({ tipo: 'procesando' });
      }, 10000);
    },
    avance: activo ? (datos: object) => emitir({ tipo: 'principales', datos }) : undefined,
    terminar(datos: unknown) {
      if (res.writableEnded || res.destroyed) return;
      if (!activo) { res.json(datos); return; }
      emitir({ tipo: 'fin', datos });
      res.end();
    },
    error(error: AppError) {
      if (!res.headersSent) return false;
      emitir({ tipo: 'error', codigo: error.statusCode, message: error.message });
      if (!res.writableEnded && !res.destroyed) res.end();
      return true;
    },
    detener,
  };
}
