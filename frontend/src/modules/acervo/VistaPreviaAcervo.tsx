import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { mostrarFoliosRpp } from './campos';
import { agruparMotivos, superficieFicha, TerminoResaltado } from './MotivosAcervo';
import type { FilaAcervo, InmuebleResultado } from './types';

type Resumen = FilaAcervo & Partial<InmuebleResultado> & { resumen?: InmuebleResultado };
interface Ancla { fila: Resumen; elemento: HTMLElement; x: number; }

export function useVistaPreviaAcervo() {
  const [ancla, mostrar] = useState<Ancla | null>(null);
  const id = useId();
  const reloj = useRef<ReturnType<typeof setTimeout>>();
  const detener = useCallback(() => clearTimeout(reloj.current), []);
  const cerrar = useCallback(() => { detener(); mostrar(null); }, [detener]);
  const programar = (fila: Resumen, elemento: HTMLElement, x: number) => {
    cerrar();
    reloj.current = setTimeout(() => {
      if (elemento.isConnected && elemento.matches(':hover, :focus-visible')) mostrar({ fila, elemento, x });
    }, 1000);
  };
  const salir = () => { detener(); reloj.current = setTimeout(cerrar, 160); };
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(); };
    const mover = (e: Event) => { if (e.type === "scroll" && !ancla) return; if (!(e.target instanceof Element && e.target.closest('.acervo-previa'))) cerrar(); };
    window.addEventListener('keydown', tecla);
    window.addEventListener('scroll', mover, true);
    window.addEventListener('resize', cerrar);
    window.addEventListener('pointerdown', mover, true);
    return () => {
      detener();
      window.removeEventListener('keydown', tecla);
      window.removeEventListener('scroll', mover, true);
      window.removeEventListener('resize', cerrar);
      window.removeEventListener('pointerdown', mover, true);
    };
  }, [cerrar, detener, ancla]);
  return { id, ancla, programar, salir, cerrar, detener };
}

export function VistaPreviaAcervo({ previa }: { previa: ReturnType<typeof useVistaPreviaAcervo> }) {
  const panel = useRef<HTMLDivElement>(null);
  const { ancla, id, detener, salir } = previa;
  useLayoutEffect(() => {
    if (!panel.current || !ancla) return;
    const nodo = panel.current;
    const fila = ancla.elemento.getBoundingClientRect();
    nodo.style.fontFamily = getComputedStyle(ancla.elemento).fontFamily;
    const arriba = fila.top > innerHeight - fila.bottom;
    nodo.style.maxHeight = Math.min(370, Math.max(80, (arriba ? fila.top : innerHeight - fila.bottom) - 16)) + 'px';
    nodo.style.left = Math.max(8, Math.min(ancla.x - 48, innerWidth - nodo.offsetWidth - 8)) + 'px';
    nodo.style.top = Math.max(8, arriba ? fila.top - nodo.offsetHeight - 5 : fila.bottom + 5) + 'px';
  }, [ancla]);
  if (!ancla) return null;
  const fila = ancla.fila.resumen ?? ancla.fila;
  const motivos = agruparMotivos(fila.coincidencias ?? []).slice(0, 3);
  const ubicacion = [fila.calle, fila.no_exterior && 'Ext. ' + fila.no_exterior,
    fila.no_interior && 'Int. ' + fila.no_interior, fila.colonia, fila.localidad].filter(Boolean).join(' · ');
  return createPortal(<div className="acervo-globo-celda acervo-previa" role="tooltip" ref={panel}
    id={id} onMouseEnter={detener} onMouseLeave={salir}>
    <strong>Folio {fila.folio}　·　F.R.E. {mostrarFoliosRpp(fila, true)}</strong>
    <div>{fila.propietarios?.join(' · ') || 'Sin titular identificado'}</div>
    {ubicacion && <div>{ubicacion}</div>}
    <div>{[fila.clave_catastral && 'Clave ' + fila.clave_catastral, fila.lote && 'Lote ' + fila.lote,
      fila.manzana && 'Manzana ' + fila.manzana, fila.superficie_total && superficieFicha(fila.superficie_total, fila.unidad_superficie)]
      .filter(Boolean).join(' · ')}</div>
    {motivos.map((m, i) => <div className="acervo-previa-motivo" key={i}><b>{m.etiqueta}: </b>
      <TerminoResaltado texto={m.fragmento} termino={m.criterio} /></div>)}
  </div>, document.body);
}
