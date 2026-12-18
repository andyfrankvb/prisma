import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TerminosResaltados } from './MotivosAcervo';

interface Props {
  valor: string;
  etiqueta: string;
  terminos: string[];
  abrirDetalle?: (origen: HTMLButtonElement) => void;
  deshabilitada?: boolean;
}

/** El globo reutiliza el texto del listado y sólo se habilita cuando se recorta. */
export function CeldaAcervo({ valor, etiqueta, terminos, abrirDetalle, deshabilitada = false }: Props) {
  const id = useId();
  const ancla = useRef<HTMLSpanElement>(null);
  const texto = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const temporizador = useRef<ReturnType<typeof setTimeout>>();
  const [recortada, setRecortada] = useState(false);
  const [posicion, setPosicion] = useState<{ left: number; top: number; fontFamily: string } | null>(null);
  const detener = () => clearTimeout(temporizador.current);
  const cerrar = () => { detener(); setPosicion(null); };
  const medir = () => {
    const elemento = texto.current;
    const desborda = Boolean(elemento && elemento.scrollWidth > elemento.clientWidth + 1);
    setRecortada(desborda);
    return desborda;
  };
  const abrir = () => {
    detener();
    if (deshabilitada || !medir() || !ancla.current) return;
    const rect = ancla.current.getBoundingClientRect();
    setPosicion({ left: Math.max(8, Math.min(rect.left, innerWidth - Math.min(560, innerWidth - 16) - 8)),
      top: rect.bottom + 5, fontFamily: getComputedStyle(ancla.current).fontFamily });
  };
  const demorar = () => { detener(); if (medir()) temporizador.current = setTimeout(abrir, 800); };
  const salir = () => { detener(); temporizador.current = setTimeout(cerrar, 180); };
  const fueraDeFoco = (evento: React.FocusEvent) => {
    const destino = evento.relatedTarget as Node | null;
    if (!ancla.current?.contains(destino) && !panel.current?.contains(destino)) cerrar();
  };
  useLayoutEffect(() => {
    medir();
    const observador = new ResizeObserver(medir);
    if (texto.current) observador.observe(texto.current);
    return () => observador.disconnect();
  }, [valor]);
  useEffect(() => () => detener(), []);
  useEffect(() => { cerrar(); }, [valor, deshabilitada]);
  const abierta = posicion !== null;
  useLayoutEffect(() => {
    if (!abierta) return;
    const colocar = (evento?: Event) => {
      if (evento && panel.current?.contains(evento.target as Node)) return;
      if (!ancla.current || !panel.current) return;
      const rect = ancla.current.getBoundingClientRect();
      const alto = panel.current.getBoundingClientRect().height;
      setPosicion(p => p && ({ ...p,
        left: Math.max(8, Math.min(rect.left, innerWidth - Math.min(560, innerWidth - 16) - 8)),
        top: Math.max(8, Math.min(rect.bottom + 5, innerHeight - alto - 8)) }));
    };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar(); };
    const fuera = (e: PointerEvent) => {
      if (!ancla.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node)) cerrar();
    };
    colocar();
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', colocar, true);
    window.addEventListener('keydown', escape);
    window.addEventListener('pointerdown', fuera);
    return () => {
      window.removeEventListener('resize', colocar);
      window.removeEventListener('scroll', colocar, true);
      window.removeEventListener('keydown', escape);
      window.removeEventListener('pointerdown', fuera);
    };
  }, [abierta]);

  const contenido = <TerminosResaltados texto={valor} terminos={terminos}/>;
  return <span ref={ancla} className="acervo-celda-contenido" onMouseLeave={salir} onFocus={e => { if (e.target.matches(":focus-visible")) demorar(); }} onBlur={fueraDeFoco}>
    <span ref={texto} className="acervo-celda-truncada">
      {abrirDetalle ? <button type="button" className="acervo-enlace-folio" disabled={deshabilitada}
        aria-label={'Ver folio ' + valor} onClick={e => { e.stopPropagation(); cerrar(); abrirDetalle(e.currentTarget); }}>
        {contenido}
      </button> : contenido}
    </span>
    {recortada && <button type="button" className="acervo-celda-ampliar" disabled={deshabilitada}
      aria-label={'Ver contenido completo de ' + etiqueta} aria-expanded={abierta} aria-describedby={abierta ? id : undefined}
      onClick={e => { e.stopPropagation(); if (abierta) cerrar(); else abrir(); }}>⋯</button>}
    {posicion && createPortal(<div ref={panel} id={id} role="tooltip" tabIndex={0}
      className="acervo-globo-celda" style={posicion} onMouseEnter={detener} onMouseLeave={salir}
      onFocus={detener} onBlur={fueraDeFoco} onClick={e => e.stopPropagation()}>
      <strong>{etiqueta}</strong><div>{contenido}</div>
    </div>, document.body)}
  </span>;
}
