import { AppError } from '../../utils/AppError';
export const SIN_DATOS_REPORTES = 'Sin datos. Contacte al administrador.';
export function errorPublicoReportes(error: unknown): AppError {
  if (error instanceof AppError && [400, 404].includes(error.statusCode)) return error;
  if (error instanceof AppError && error.statusCode === 409 && error.message.startsWith('Los datos cambiaron')) return error;
  return new AppError(SIN_DATOS_REPORTES, error instanceof AppError && error.statusCode === 409 ? 409 : 503);
}
