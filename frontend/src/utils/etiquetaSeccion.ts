/**
 * Cómo se nombra una sección del Visor en pantalla.
 *
 * Las secciones registrales se muestran por número ("Sección 4"), como siempre.
 * Los grupos que no son sección registral —hoy solo "Cancelaciones"— se
 * muestran por su nombre: su `numero` es una clave interna que no debe verse.
 */
export function etiquetaSeccion(numero: number, nombre: string | null | undefined): string {
  if (nombre && !/^secci[oó]n\b/i.test(nombre.trim())) return nombre.trim();
  return `Sección ${numero}`;
}
