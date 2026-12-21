/**
 * Component: VisorPdfViewer (+ useHerramientasPdf, BarraHerramientasPdf)
 * File: src/frontend/components/visor/VisorPdfViewer.tsx
 *
 * Visor de PDF con herramientas propias — el equivalente en React de lo que
 * SID tenía con `ngx-extended-pdf-viewer` (Angular): ambos son una envoltura
 * sobre PDF.js que le da a la app control total de los botones, en vez del
 * visor nativo (opaco) del navegador que se usaba antes en un `<iframe>`.
 *
 * A propósito NO se usa `defaultLayoutPlugin` de @react-pdf-viewer — ese
 * trae de fábrica un panel de miniaturas/outline que quitaba espacio útil al
 * documento. Con los plugins sueltos (zoom/rotate/get-file) ese panel
 * nunca existe.
 *
 * Está partido en tres para que las herramientas vivan lejos de la hoja (en
 * el panel izquierdo del visor) y la hoja ocupe todo su lado:
 *   - `useHerramientasPdf`: crea los plugins, el recorrido de la página
 *     (Bajar/Subir) y el paso de página en página.
 *   - `VisorPdfViewer`: solo la hoja.
 *   - `BarraHerramientasPdf`: los botones, agrupados y en orden de uso:
 *     tamaño y giro, ajuste, Bajar/Subir y descargar.
 *   - `BarraPaginasPdf`: página anterior / siguiente.
 *
 * Sin imprimir, a propósito: los documentos del acervo no se imprimen desde el
 * Visor (ver el bloqueo de impresión del navegador en VisorModal).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Worker, Viewer, SpecialZoomLevel, RotateDirection } from '@react-pdf-viewer/core';
import type { Plugin, PluginFunctions } from '@react-pdf-viewer/core';
import { zoomPlugin } from '@react-pdf-viewer/zoom';
import type { ZoomPlugin } from '@react-pdf-viewer/zoom';
import { rotatePlugin } from '@react-pdf-viewer/rotate';
import type { RotatePlugin } from '@react-pdf-viewer/rotate';
import { getFilePlugin } from '@react-pdf-viewer/get-file';
import type { GetFilePlugin } from '@react-pdf-viewer/get-file';
// @ts-ignore — Vite resuelve `?url` a la ruta del asset servido; sin tipos propios.
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.js?url';
import { Icono } from '../Icono';
import type { NombreIcono } from '../Icono';
import { theme } from '../../theme';

import '@react-pdf-viewer/core/lib/styles/index.css';
import '@react-pdf-viewer/zoom/lib/styles/index.css';

/** Lo que comparten la hoja y la barra de herramientas. */
export interface HerramientasPdf {
  plugins:       Plugin[];
  zoom:          ZoomPlugin;
  rotar:         RotatePlugin;
  archivo:       GetFilePlugin;
  /** Contenedor de la hoja. */
  contenedorRef: React.RefObject<HTMLDivElement>;
  ajustarAncho:          () => void;
  ajustarPaginaCompleta: () => void;
  tamanoReal:            () => void;
  /** Bajar/Subir dentro de la página que se está viendo (ver `useHerramientasPdf`). */
  recorrerPagina:  () => void;
  accionRecorrer:  { texto: string; icono: NombreIcono; titulo: string };
  /** Página que se está viendo (desde 1) y cuántas tiene el documento (0 mientras carga). */
  pagina:          number;
  totalPaginas:    number;
  paginaAnterior:  () => void;
  paginaSiguiente: () => void;
  /** Giro actual en grados (0, 90, 180 o 270). */
  rotacion:        number;
  /** Deja la hoja como abrió: sin giro y al ancho. */
  restaurarPosicion: () => void;
}

/**
 * Los factories de @react-pdf-viewer usan Hooks por dentro (useState/useMemo
 * propios) para mantenerse estables entre renders — por eso se llaman directo
 * aquí, nunca envueltos en un useMemo/useEffect nuestro (rompería las reglas de
 * Hooks). Quien use este hook debe llamarlo siempre, antes de cualquier return.
 */
export function useHerramientasPdf(pdfUrl: string | null, nombreArchivo: string): HerramientasPdf {
  const zoom = zoomPlugin();
  const rotar = rotatePlugin();
  const archivo = getFilePlugin({ fileNameGenerator: () => nombreArchivo });

  const contenedorRef = useRef<HTMLDivElement>(null);

  /**
   * Página anterior / siguiente. Este plugin propio solo toma de
   * @react-pdf-viewer las funciones para moverse y avisa en qué página va.
   */
  const funcionesRef = useRef<PluginFunctions | null>(null);
  const paginaRef = useRef(0);
  const [pagina, setPagina] = useState(1);
  const [totalPaginas, setTotalPaginas] = useState(0);
  const rotacionRef = useRef(0);
  const [rotacion, setRotacion] = useState(0);
  const paginas = useMemo<Plugin>(() => ({
    install: (f) => { funcionesRef.current = f; },
    onDocumentLoad: ({ doc }) => { setTotalPaginas(doc.numPages); },
    onViewerStateChange: (estado) => {
      if (estado.pageIndex !== paginaRef.current) {
        paginaRef.current = estado.pageIndex;
        // Llega mientras el visor actualiza su estado: se avisa después.
        queueMicrotask(() => setPagina(estado.pageIndex + 1));
      }
      const giro = ((estado.rotation % 360) + 360) % 360;
      if (giro !== rotacionRef.current) {
        rotacionRef.current = giro;
        queueMicrotask(() => setRotacion(giro));
      }
      return estado;
    },
  }), []);

  /**
   * Bajar/Subir (equivale a `ajusteYScroll()` del SID): recorre la MISMA
   * página, sin cambiar de página. Los sellos con información importante
   * suelen estar arriba, abajo o a media hoja; con un clic se llega al pie de
   * la página y con otro se vuelve a su encabezado.
   *   1. Si la hoja no está al ancho, primero la ajusta (al ancho la página es
   *      más alta que la pantalla y hay qué recorrer).
   *   2. Si no se ve el pie de la página actual, baja a él.
   *   3. Si ya se ve, sube al encabezado de esa misma página.
   * "Página actual" es la que ocupa el centro de la pantalla.
   */
  const [necesitaAncho, setNecesitaAncho] = useState(false);
  const [enElPie, setEnElPie] = useState(false);

  // Cada documento abre al ancho, arriba y en su página 1.
  useEffect(() => {
    paginaRef.current = 0; setPagina(1); setTotalPaginas(0);
    rotacionRef.current = 0; setRotacion(0);
    setNecesitaAncho(false); setEnElPie(false);
  }, [pdfUrl]);

  const scrollDelDocumento = (): HTMLElement | null =>
    contenedorRef.current?.querySelector<HTMLElement>('.rpv-core__inner-pages') ?? null;

  /** Límites (en coordenadas del scroll) de la página que ocupa el centro de la pantalla. */
  const paginaEnPantalla = (c: HTMLElement): { arriba: number; abajo: number } | null => {
    const marco = c.getBoundingClientRect();
    const centro = marco.top + c.clientHeight / 2;
    const hojas = Array.from(c.querySelectorAll<HTMLElement>('.rpv-core__inner-page'));
    const hoja = hojas.find((h) => { const r = h.getBoundingClientRect(); return r.top <= centro && r.bottom >= centro; })
      ?? hojas.find((h) => h.getBoundingClientRect().bottom > marco.top);
    if (!hoja) return null;
    const r = hoja.getBoundingClientRect();
    const arriba = r.top - marco.top + c.scrollTop;
    return { arriba, abajo: arriba + r.height };
  };

  // La etiqueta dice lo que hará el siguiente clic según el scroll real: si la
  // persona baja con la rueda hasta el pie, el botón ya dice "Subir". El scroll
  // no burbujea: se escucha en captura (el contenedor aparece al cargar).
  useEffect(() => {
    const raiz = contenedorRef.current;
    if (!raiz) return;
    const alDesplazar = (): void => {
      const c = scrollDelDocumento();
      const p = c && paginaEnPantalla(c);
      if (c && p) setEnElPie(c.scrollTop + c.clientHeight >= p.abajo - 6);
    };
    raiz.addEventListener('scroll', alDesplazar, true);
    return () => raiz.removeEventListener('scroll', alDesplazar, true);
  });

  const recorrerPagina = (): void => {
    if (necesitaAncho) {
      zoom.zoomTo(SpecialZoomLevel.PageWidth);
      setNecesitaAncho(false);
      return;
    }
    const c = scrollDelDocumento();
    const p = c && paginaEnPantalla(c);
    if (!c || !p) return;
    const pieVisible = c.scrollTop + c.clientHeight >= p.abajo - 6;
    c.scrollTo({ top: pieVisible ? p.arriba : p.abajo - c.clientHeight, behavior: 'smooth' });
  };

  const accionRecorrer = necesitaAncho
    ? { texto: 'Ajustar ancho', icono: 'ampliar' as const, titulo: 'Ajustar al ancho para recorrer la página' }
    : enElPie
      ? { texto: 'Subir', icono: 'flechaArriba' as const, titulo: 'Subir al encabezado de esta página' }
      : { texto: 'Bajar', icono: 'flechaAbajo' as const, titulo: 'Bajar al pie de esta página' };

  /**
   * Quita el giro (un cuarto de vuelta por paso, esperando a que el visor
   * aplique cada uno) y vuelve al ancho, como abrió el documento.
   */
  const restaurarPosicion = (): void => {
    const f = funcionesRef.current;
    const paso = (): void => {
      const giro = rotacionRef.current;
      if (!f || giro === 0) {
        zoom.zoomTo(SpecialZoomLevel.PageWidth); setNecesitaAncho(false);
        return;
      }
      f.rotate(giro === 90 ? RotateDirection.Backward : RotateDirection.Forward);
      rotacionRef.current = giro === 90 ? 0 : (giro + 90) % 360;
      requestAnimationFrame(paso);
    };
    paso();
  };

  return {
    plugins: [zoom, rotar, archivo, paginas],
    rotacion, restaurarPosicion,
    zoom, rotar, archivo, contenedorRef,
    ajustarAncho:          () => { zoom.zoomTo(SpecialZoomLevel.PageWidth); setNecesitaAncho(false); },
    // Página completa o 100% sacan a la hoja del ancho: Bajar vuelve a empezar por ajustarla.
    ajustarPaginaCompleta: () => { zoom.zoomTo(SpecialZoomLevel.PageFit); setNecesitaAncho(true); },
    tamanoReal:            () => { zoom.zoomTo(1); setNecesitaAncho(true); },
    recorrerPagina, accionRecorrer,
    pagina, totalPaginas,
    paginaAnterior:  () => { void funcionesRef.current?.jumpToPreviousPage(); },
    paginaSiguiente: () => { void funcionesRef.current?.jumpToNextPage(); },
  };
}

// ── La hoja ──────────────────────────────────────────────────────────────────

interface PropsVisor {
  herramientas: HerramientasPdf;
  pdfUrl:       string | null;
  cargando:     boolean;
  error:        string | null;
}

export const VisorPdfViewer: React.FC<PropsVisor> = ({ herramientas, pdfUrl, cargando, error }) => (
  <div ref={herramientas.contenedorRef} style={{ height: '100%', position: 'relative', background: '#525659' }}>
    {cargando && <Centrado><span style={{ color: '#fff' }}>Cargando documento…</span></Centrado>}
    {!cargando && error && (
      <Centrado>
        <strong style={{ color: theme.colors.alert.red }}>Documento no disponible</strong>
        <span style={{ color: '#fff', fontSize: '0.8rem' }}>{error}</span>
      </Centrado>
    )}
    {!cargando && !error && pdfUrl && (
      <Worker workerUrl={pdfWorkerUrl}>
        <Viewer fileUrl={pdfUrl} defaultScale={SpecialZoomLevel.PageWidth} plugins={herramientas.plugins} />
      </Worker>
    )}
  </div>
);

const Centrado: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
    {children}
  </div>
);

// ── Las herramientas ─────────────────────────────────────────────────────────

interface PropsBarra {
  herramientas:   HerramientasPdf;
  puedeDescargar: boolean;
  /** Sin documento cargado los botones no harían nada. */
  deshabilitado:  boolean;
}

/**
 * Herramientas de la hoja para el panel lateral: tres renglones, cada uno con
 * lo que va junto.
 *   1. Tamaño (− 100% +) y giro (↺ ↻).
 *   2. Ajuste: Ancho · Ajustar (hoja completa) · 100%.
 *   3. Bajar/Subir en la misma página (lo más usado, en guinda) y descargar.
 * El cambio de página va aparte, en `BarraPaginasPdf`.
 */
export const BarraHerramientasPdf: React.FC<PropsBarra> = ({ herramientas, puedeDescargar, deshabilitado }) => {
  const { ZoomIn, ZoomOut, CurrentScale } = herramientas.zoom;
  const { Rotate } = herramientas.rotar;
  const { Download } = herramientas.archivo;

  return (
    <div role="toolbar" aria-label="Herramientas del documento"
      style={{ display: 'flex', flexDirection: 'column', gap: 8, opacity: deshabilitado ? 0.5 : 1, pointerEvents: deshabilitado ? 'none' : 'auto' }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ ...grupo, flex: 1 }}>
          <ZoomOut>{(p) => <Boton titulo="Alejar" onClick={p.onClick}><Icono nombre="zoomMenos" size={16} /></Boton>}</ZoomOut>
          <span style={{ flex: 1, textAlign: 'center', fontSize: '0.8rem', fontWeight: 700, color: theme.colors.textPrimary }}>
            <CurrentScale>{(props) => <>{Math.round(props.scale * 100)}%</>}</CurrentScale>
          </span>
          <ZoomIn>{(p) => <Boton titulo="Acercar" onClick={p.onClick}><Icono nombre="zoomMas" size={16} /></Boton>}</ZoomIn>
        </div>
        <div style={grupo}>
          <Rotate direction={RotateDirection.Backward}>{(p) => (
            <Boton titulo="Girar a la izquierda" onClick={p.onClick}><Icono nombre="girarIzq" size={16} /></Boton>
          )}</Rotate>
          <Rotate direction={RotateDirection.Forward}>{(p) => (
            <Boton titulo="Girar a la derecha" onClick={p.onClick}><Icono nombre="girarDer" size={16} /></Boton>
          )}</Rotate>
          <Boton titulo="Restaurar la posición original (sin giro y al ancho)" onClick={herramientas.restaurarPosicion}>
            <Icono nombre="historial" size={16} />
          </Boton>
        </div>
      </div>

      <div style={grupo}>
        <Boton titulo="Ajustar al ancho" onClick={herramientas.ajustarAncho} texto="Ancho" llenar />
        <Boton titulo="Ver la página completa" onClick={herramientas.ajustarPaginaCompleta} texto="Ajustar" llenar />
        <Boton titulo="Tamaño real" onClick={herramientas.tamanoReal} texto="100%" llenar />
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" onClick={herramientas.recorrerPagina} title={herramientas.accionRecorrer.titulo}
          style={{
            flex: 1, height: 36, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            border: 'none', borderRadius: theme.radius.sm, background: theme.colors.primary, color: '#fff',
            fontFamily: theme.font.family, fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer',
          }}>
          <Icono nombre={herramientas.accionRecorrer.icono} size={15} color="#fff" />
          {herramientas.accionRecorrer.texto}
        </button>
        {puedeDescargar && (
          <div style={grupo}>
            <Download>{(props) => (
              <Boton titulo="Descargar" onClick={props.onClick}><Icono nombre="descargar" size={16} /></Boton>
            )}</Download>
          </div>
        )}
      </div>

    </div>
  );
};

/**
 * Cambio de página dentro del documento: anterior · "Pág. N de total" ·
 * siguiente. Va aparte de las herramientas para ponerlo junto a la
 * navegación entre inscripciones.
 */
export const BarraPaginasPdf: React.FC<Omit<PropsBarra, 'puedeDescargar'>> = ({ herramientas, deshabilitado }) => (
  <div role="group" aria-label="Páginas"
    style={{ ...grupo, opacity: deshabilitado ? 0.5 : 1, pointerEvents: deshabilitado ? 'none' : 'auto' }}>
    <Boton titulo="Página anterior" onClick={herramientas.paginaAnterior} texto="‹ Anterior" llenar
      deshabilitado={herramientas.pagina <= 1} />
    <span style={{ flex: 1, textAlign: 'center', fontSize: '0.78rem', fontWeight: 700, color: theme.colors.textPrimary, whiteSpace: 'nowrap' }}>
      {herramientas.totalPaginas ? `Pág. ${herramientas.pagina} de ${herramientas.totalPaginas}` : 'Pág. —'}
    </span>
    <Boton titulo="Página siguiente" onClick={herramientas.paginaSiguiente} texto="Siguiente ›" llenar
      deshabilitado={!herramientas.totalPaginas || herramientas.pagina >= herramientas.totalPaginas} />
  </div>
);

/** Botones que van juntos: un solo borde alrededor, sin bordes entre ellos. */

const grupo: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 2, padding: 2,
  border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.sm, background: theme.colors.surface,
};

const Boton: React.FC<{
  titulo: string; onClick: () => void; texto?: string; llenar?: boolean; deshabilitado?: boolean; children?: React.ReactNode;
}> = ({ titulo, onClick, texto, llenar, deshabilitado, children }) => {
  const [encima, setEncima] = useState(false);
  return (
    <button
      type="button" onClick={onClick} title={titulo} aria-label={titulo} disabled={deshabilitado}
      onMouseEnter={() => setEncima(true)} onMouseLeave={() => setEncima(false)}
      style={{
        flex: llenar ? 1 : undefined, display: 'flex', alignItems: 'center', justifyContent: 'center',
        minWidth: 30, height: 30, padding: texto ? '0 10px' : 0, border: 'none', borderRadius: 4,
        background: encima && !deshabilitado ? `${theme.colors.primary}14` : 'transparent',
        cursor: deshabilitado ? 'default' : 'pointer', opacity: deshabilitado ? 0.35 : 1,
        color: encima && !deshabilitado ? theme.colors.primary : theme.colors.textPrimary,
        fontFamily: theme.font.family, fontSize: '0.76rem', fontWeight: 600, lineHeight: 1,
      }}
    >
      {texto ?? children}
    </button>
  );
};

export default VisorPdfViewer;
