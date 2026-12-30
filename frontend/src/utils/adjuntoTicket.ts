/**
 * Reglas de los adjuntos de Tickets, las mismas que aplica el servidor
 * (tickets.routes.ts): se revisan antes de enviar para avisar de inmediato.
 */
const MAX_BYTES = 5 * 1024 * 1024;
const EXTENSIONES = ['.jpg', '.jpeg', '.png', '.pdf', '.doc', '.docx'];

/** Para el atributo `accept` del selector de archivos. */
export const ADJUNTO_TICKET_ACCEPT = EXTENSIONES.join(',');

/** Motivo por el que no se admite el archivo; null si es válido. */
export function errorDeAdjuntoTicket(archivo: File): string | null {
  if (archivo.size > MAX_BYTES) return 'El archivo supera el máximo permitido de 5 MB.';
  const nombre = archivo.name.toLowerCase();
  if (!EXTENSIONES.some((ext) => nombre.endsWith(ext))) {
    return 'Tipo de archivo no permitido. Solo: JPG, PNG, PDF, DOC, DOCX.';
  }
  return null;
}
