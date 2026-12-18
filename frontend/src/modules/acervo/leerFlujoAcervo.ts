type Evento<T> = { tipo: 'procesando' } | { tipo: 'principales' | 'fin'; datos: T }
  | { tipo: 'error'; codigo: number; message: string };

/** TextDecoder conserva caracteres UTF-8 que llegan repartidos entre paquetes. */
export async function leerFlujoAcervo<T>(respuesta: Response, avance?: (datos: T) => void): Promise<T> {
  if (!respuesta.body) throw new Error('La respuesta de Acervo llegó vacía.');
  const lector = respuesta.body.getReader();
  const texto = new TextDecoder();
  let pendiente = '';
  try {
    for (;;) {
      const bloque = await lector.read();
      pendiente += texto.decode(bloque.value, { stream: !bloque.done });
      const lineas = pendiente.split('\n');
      pendiente = lineas.pop() ?? '';
      for (const linea of lineas) {
        if (!linea.trim()) continue;
        const evento = JSON.parse(linea) as Evento<T>;
        if (evento.tipo === 'error') throw new Error(evento.message);
        if (evento.tipo === 'principales') avance?.(evento.datos);
        if (evento.tipo === 'fin') return evento.datos;
      }
      if (bloque.done) throw new Error('Se interrumpió la consulta de Acervo. Vuelve a intentar.');
    }
  } finally {
    await lector.cancel().catch(() => {});
    lector.releaseLock();
  }
}
