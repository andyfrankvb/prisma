/**
 * Component: VisorModal
 * File: src/frontend/components/visor/VisorModal.tsx
 *
 * Ocupa toda la pantalla, sin marco. Dos lados:
 *   - Izquierda, un panel con todo lo que se maneja: qué documento es,
 *     navegación "N de total", versiones de digitalización, herramientas de la
 *     hoja y pestañas (Documentos, Dictamen, Transcripción). Se puede plegar.
 *   - Derecha, solo la hoja, a toda la altura.
 * Toma del SID la funcionalidad, no el diseño.
 *
 * El documento se sirve como PDF real (no una imagen rasterizada) y se
 * muestra con `VisorPdfViewer` — un visor de PDF.js con herramientas propias
 * (zoom, ajustar, rotar, descargar solo si el rol lo permite), igual que
 * `ngx-extended-pdf-viewer` le daba a SID. Un `<iframe>` al visor nativo del
 * navegador no sirve: es una superficie opaca, sin botones condicionables.
 *
 * Versiones: un botón por campaña de digitalización que tiene el documento,
 * para cambiar sin cerrar el visor. La elegida se conserva al pasar de
 * documento.
 *
 * No se imprime: no hay botón Imprimir y, mientras el visor está abierto, se
 * bloquea Ctrl/⌘+P y la impresión del navegador sale en blanco con un aviso.
 *
 * Dictamen y transcripción solo aparecen con el permiso "Ver detalles".
 * Generar transcripciones y hacer dictámenes (solo en Inscripciones) son
 * permisos aparte; se conceden por persona en Administración y el servidor los
 * vuelve a validar.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Icono } from '../Icono';
import { theme } from '../../theme';
import { descargarArchivoFoja, getDictamen, getDocumentoFoja, getFoja } from '../../services/visorApi';
import type { DocumentoFoja } from '../../services/visorApi';
import { SelectorVersion, ObservacionVersion, etiquetaVersion } from './SelectorVersion';
import { PanelCuraduria } from './PanelCuraduria';
import { PanelTranscripcion } from './PanelTranscripcion';
import { VisorPdfViewer, BarraHerramientasPdf, BarraPaginasPdf, useHerramientasPdf } from './VisorPdfViewer';
import * as s from './estilosSid';
import type { VersionDigitalizacion, VisorDictamenVersion, VisorFojaDetalle, VisorImagenFoja, VisorMisPermisos } from '../../types';
import { textoDictamen } from './etiquetas';

export interface VisorModalItem {
  // Una foja puede aparecer en varias versiones, así que la clave es
  // `fojaId` cuando basta y `fojaId-version` cuando hay que distinguirlas.
  key:     string | number;
  fojaId:  number;
  titulo:  string;
  detalle?: string;
  /**
   * La versión en la que se encontró (búsqueda por contenido: el texto está en
   * una digitalización concreta). Se abre esa mientras la persona no elija otra.
   */
  version?: VersionDigitalizacion;
  /** Documento de Inscripciones: en él se puede generar el dictamen. */
  dictaminable?: boolean;
}

interface Props {
  abierto:      boolean;
  onCerrar:     () => void;
  items:        VisorModalItem[];
  indiceActual: number;
  onCambiarIndice: (i: number) => void;
  /** Foja seleccionada en la tabla y aún sin abrir: su documento se va adelantando. */
  fojaPorAbrir: number | null;
  /** Lo que la persona puede hacer además de consultar (ver detalles, transcribir, dictaminar). */
  permisos: VisorMisPermisos;
}

/** Documentos que se conservan en memoria para volver a ellos sin esperar. */
const MAX_DOCUMENTOS_GUARDADOS = 30;

/** Cuántos documentos siguientes se van trayendo mientras se ve el actual. */
const DOCUMENTOS_ADELANTADOS = 3;

type Pestania = 'documentos' | 'dictamen' | 'transcripcion';


export const VisorModal: React.FC<Props> = ({ abierto, onCerrar, items, indiceActual, onCambiarIndice, fojaPorAbrir, permisos }) => {
  const item = items[indiceActual] ?? null;

  const [fojaDetalle, setFojaDetalle] = useState<VisorFojaDetalle | null>(null);
  const [dictamen, setDictamen] = useState<VisorDictamenVersion | null>(null);
  /**
   * La campaña que eligió la persona. Se conserva al pasar al siguiente
   * documento: quien revisa un tomo en PEMR 2023 sigue en PEMR 2023 sin volver
   * a elegirla en cada página. Sin elegir, el servidor decide (dictamen o la
   * más reciente).
   */
  const [versionPreferida, setVersionPreferida] = useState<VersionDigitalizacion | undefined>(undefined);
  /** La que se está viendo de verdad: la que entregó el servidor. */
  const [versionMostrada, setVersionMostrada] = useState<VersionDigitalizacion | null>(null);
  /** Nombre de la campaña elegida, para el aviso cuando otro documento no la tiene. */
  const [nombrePreferida, setNombrePreferida] = useState<string | null>(null);
  /** El documento no tiene la campaña elegida y se muestra otra. */
  const [aviso, setAviso] = useState<boolean>(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** El panel izquierdo se puede plegar para que la hoja use toda la pantalla. */
  const [panelAbierto, setPanelAbierto] = useState(true);
  const [pestania, setPestania] = useState<Pestania>('documentos');
  // Al abrir: con varios documentos, la lista; con uno solo, el dictamen (si
  // se puede ver). La lista de un solo documento no aporta nada.
  useEffect(() => {
    if (!abierto) return;
    setPestania(items.length > 1 ? 'documentos' : permisos.ver_observaciones ? 'dictamen' : 'documentos');
  }, [abierto, items.length, permisos.ver_observaciones]);

  /**
   * Documentos ya pedidos, terminados o en camino. Guardar la petición y no el
   * resultado evita pedir dos veces el que se estaba adelantando.
   */
  const cacheRef = useRef<Map<string, Promise<DocumentoFoja | null>>>(new Map());
  const objectUrlRef = useRef<string | null>(null);

  // Cerrar el visor olvida la campaña elegida: la siguiente búsqueda empieza
  // en automática.
  useEffect(() => { if (!abierto) setVersionPreferida(undefined); }, [abierto]);

  // Versiones disponibles y dictamen de la foja.
  useEffect(() => {
    if (!abierto || !item) { setFojaDetalle(null); setDictamen(null); return; }
    let cancelado = false;
    setFojaDetalle(null);
    setDictamen(null);
    getFoja(item.fojaId).then((d) => { if (!cancelado) setFojaDetalle(d); }).catch(() => { if (!cancelado) setFojaDetalle(null); });
    // El dictamen es parte de "Ver detalles": sin el permiso ni se pide.
    if (permisos.ver_observaciones) {
      getDictamen(item.fojaId).then((d) => { if (!cancelado) setDictamen(d); }).catch(() => { if (!cancelado) setDictamen(null); });
    }
    return () => { cancelado = true; };
  }, [abierto, item?.fojaId, permisos.ver_observaciones]);

  const elegirVersion = (version: VersionDigitalizacion): void => {
    const img = fojaDetalle?.imagenes.find((i) => i.version === version);
    setNombrePreferida(img ? etiquetaVersion(img) : version);
    setVersionPreferida(version);
  };

  /** Trae el documento (con cache). null = la foja no tiene esa versión. */
  const traerDocumento = (fojaId: number, version?: VersionDigitalizacion): Promise<DocumentoFoja | null> => {
    const cache = cacheRef.current;
    const clave = `${fojaId}:${version ?? 'auto'}`;
    const guardado = cache.get(clave);
    if (guardado) return guardado;
    const peticion = getDocumentoFoja(fojaId, version);
    cache.set(clave, peticion);
    // Un error no se guarda: al volver a abrirlo se intenta de nuevo.
    peticion.catch(() => { if (cache.get(clave) === peticion) cache.delete(clave); });
    // Map conserva el orden de llegada: sale el más antiguo.
    for (const vieja of cache.keys()) {
      if (cache.size <= MAX_DOCUMENTOS_GUARDADOS) break;
      cache.delete(vieja);
    }
    return peticion;
  };

  // Casi toda la espera es leer el archivo del acervo en red. Se adelanta el
  // que la persona ya seleccionó en la tabla, antes de que presione Ver.
  useEffect(() => {
    if (abierto || !fojaPorAbrir) return;
    traerDocumento(fojaPorAbrir).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, fojaPorAbrir]);

  // Con la hoja ya en pantalla se adelantan los siguientes y luego el anterior,
  // para que al cambiar aparezcan de inmediato. Uno por uno y en ese orden: el
  // acervo en red no lee más rápido en paralelo, y pedir varios a la vez retrasa
  // justo el que se va a abrir primero.
  useEffect(() => {
    if (!abierto || !pdfUrl) return;
    let cancelado = false;
    const vecinos = [
      ...items.slice(indiceActual + 1, indiceActual + 1 + DOCUMENTOS_ADELANTADOS),
      ...items.slice(Math.max(0, indiceActual - 1), indiceActual),
    ];
    (async () => {
      for (const vecino of vecinos) {
        if (cancelado) return;
        try {
          const pedida = versionPreferida ?? vecino.version;
          const doc = await traerDocumento(vecino.fojaId, pedida);
          if (!doc && pedida && !cancelado) await traerDocumento(vecino.fojaId);
        } catch { /* Si falla, se pedirá al abrirlo y ahí se avisa. */ }
      }
    })();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, pdfUrl]);

  // Carga el PDF al cambiar de foja o de campaña elegida.
  useEffect(() => {
    if (objectUrlRef.current) { URL.revokeObjectURL(objectUrlRef.current); objectUrlRef.current = null; }
    setPdfUrl(null);

    if (!abierto || !item) return;

    setCargando(true);
    setError(null);
    setAviso(false);
    let cancelado = false;

    (async () => {
      try {
        const pedida = versionPreferida ?? item.version;
        let doc = await traerDocumento(item.fojaId, pedida);
        let faltante = false;
        if (!doc && pedida) {
          // Este documento no está en la campaña elegida: se muestra el que
          // haya, sin olvidar la preferencia para los siguientes.
          faltante = true;
          doc = await traerDocumento(item.fojaId);
        }
        if (cancelado) return;
        if (!doc) throw new Error('No se pudo cargar el documento.');
        const url = URL.createObjectURL(doc.blob);
        objectUrlRef.current = url;
        setPdfUrl(url);
        setVersionMostrada(doc.versionServida);
        setAviso(faltante && !!versionPreferida);
      } catch (e) {
        if (!cancelado) setError(e instanceof Error ? e.message : 'No se pudo cargar el documento.');
      } finally {
        if (!cancelado) setCargando(false);
      }
    })();

    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto, item?.fojaId, item?.version, versionPreferida]);

  useEffect(() => () => { if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current); }, []);

  // Sin impresión: Ctrl/⌘+P no hace nada y, si alguien imprime desde el menú
  // del navegador, la hoja sale sin el documento, solo con un aviso. Se
  // escucha en captura para ganarle al visor de PDF.
  useEffect(() => {
    if (!abierto) return;
    const bloquearAtajo = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const estilo = document.createElement('style');
    estilo.setAttribute('data-visor-sin-impresion', '');
    estilo.textContent = `@media print {
      body * { display: none !important; }
      body::after {
        content: 'La impresión de documentos del Visor no está permitida.';
        display: block; padding: 48px; font: 16px sans-serif; text-align: center;
      }
    }`;
    document.head.appendChild(estilo);
    window.addEventListener('keydown', bloquearAtajo, true);
    return () => {
      window.removeEventListener('keydown', bloquearAtajo, true);
      estilo.remove();
    };
  }, [abierto]);

  // Navegación por teclado.
  useEffect(() => {
    if (!abierto) return;
    const handler = (e: KeyboardEvent) => {
      // Escribiendo en la transcripción o en un campo, las flechas mueven el
      // cursor del texto: no deben cambiar de documento.
      const destino = e.target as HTMLElement | null;
      const escribiendo = !!destino && (destino.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(destino.tagName));
      if (e.key === 'Escape') { if (!escribiendo) onCerrar(); return; }
      // Tecla sostenida: el SID la ignoraba; aquí pediría un documento por
      // cada repetición y saltaría varios sin dejar verlos.
      if (escribiendo || e.repeat) return;
      if (e.key === 'ArrowRight' && indiceActual < items.length - 1) { e.preventDefault(); onCambiarIndice(indiceActual + 1); }
      if (e.key === 'ArrowLeft' && indiceActual > 0) { e.preventDefault(); onCambiarIndice(indiceActual - 1); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [abierto, indiceActual, items.length, onCambiarIndice, onCerrar]);

  // El documento actual siempre a la vista en el listado lateral: al avanzar
  // con las flechas, el renglón resaltado se salía de la lista.
  const listadoRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    listadoRef.current?.querySelector<HTMLElement>(`[data-indice="${indiceActual}"]`)?.scrollIntoView({ block: 'nearest' });
    // También cuando la lista cambia de alto (llegan las versiones) o se vuelve a su pestaña.
  }, [abierto, indiceActual, pestania, fojaDetalle, panelAbierto]);

  // Las herramientas de la hoja viven en el panel; el hook va antes de
  // cualquier return (usa Hooks por dentro).
  const herramientas = useHerramientasPdf(pdfUrl);

  // Descargar trae el archivo original, no el de pantalla: sin marca de agua y
  // con su nombre. El servidor vuelve a revisar el permiso.
  const [descargando, setDescargando] = useState(false);
  const [errorDescarga, setErrorDescarga] = useState<string | null>(null);
  useEffect(() => { setErrorDescarga(null); }, [item?.fojaId, versionMostrada]);
  const descargar = async (): Promise<void> => {
    if (!item || descargando) return;
    setDescargando(true);
    setErrorDescarga(null);
    try {
      const { blob, nombre } = await descargarArchivoFoja(item.fojaId, versionMostrada ?? undefined);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = nombre;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setErrorDescarga(e instanceof Error ? e.message : 'No se pudo descargar el archivo.');
    } finally {
      setDescargando(false);
    }
  };

  // Al plegar o desplegar el panel cambia el ancho de la hoja: se vuelve a
  // ajustar al ancho para aprovecharlo. No al abrir (ya abre al ancho).
  const panelPrevioRef = useRef(panelAbierto);
  useEffect(() => {
    if (panelPrevioRef.current === panelAbierto) return;
    panelPrevioRef.current = panelAbierto;
    if (pdfUrl && !cargando) requestAnimationFrame(() => herramientas.ajustarAncho());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelAbierto]);

  if (!abierto || !item) return null;

  const variosDocumentos = items.length > 1;
  const pestanias: { clave: Pestania; texto: string }[] = [
    ...(variosDocumentos ? [{ clave: 'documentos' as const, texto: `Documentos (${items.length})` }] : []),
    ...(permisos.ver_observaciones ? [
      { clave: 'dictamen' as const, texto: 'Dictamen' },
      { clave: 'transcripcion' as const, texto: 'Transcripción' },
    ] : []),
  ];
  const pestaniaActiva = pestanias.some((p) => p.clave === pestania) ? pestania : pestanias[0]?.clave;

  return (
    <div
      role="dialog" aria-modal="true" aria-label={item.titulo}
      style={{
        position: 'fixed', inset: 0, zIndex: 1050, background: theme.colors.surface,
        display: 'flex', fontFamily: theme.font.family,
      }}
    >
      {/* ── Panel izquierdo: todo lo que se maneja ─────────────────────── */}
      {panelAbierto && (
        <aside style={{
          width: 360, minWidth: 360, display: 'flex', flexDirection: 'column', minHeight: 0,
          background: theme.colors.background, borderRight: `1px solid ${theme.colors.border}`,
        }}>
          {/* Qué documento es; plegar y cerrar */}
          <div style={{ padding: '12px 14px', display: 'flex', alignItems: 'flex-start', gap: 8, borderBottom: `1px solid ${theme.colors.border}`, background: theme.colors.surface }}>
            <div style={{ minWidth: 0, flex: 1, lineHeight: 1.3 }}>
              <div style={{ fontSize: '0.95rem', fontWeight: 700, color: theme.colors.textPrimary, overflowWrap: 'anywhere' }}>{item.titulo}</div>
              {item.detalle && <div style={{ fontSize: '0.72rem', color: theme.colors.textSecondary, overflowWrap: 'anywhere' }}>{item.detalle}</div>}
            </div>
            <BotonHeader titulo="Ocultar panel" onClick={() => setPanelAbierto(false)}>
              <Icono nombre="panelIzq" size={16} />
            </BotonHeader>
            <BotonHeader titulo="Cerrar (Esc)" onClick={onCerrar} destaque>
              <Icono nombre="cerrar" size={15} />
            </BotonHeader>
          </div>

          <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 14, borderBottom: `1px solid ${theme.colors.border}` }}>
            {/* Versiones de digitalización: cambiar sin cerrar el visor */}
            {fojaDetalle && fojaDetalle.imagenes.length > 0 && (
              <Seccion titulo="Versión de digitalización">
                <SelectorVersion
                  imagenesDisponibles={fojaDetalle.imagenes}
                  dictamen={dictamen}
                  versionMostrada={versionMostrada}
                  onCambiar={elegirVersion}
                  deshabilitado={cargando}
                  apilado
                  sinObservacion
                />
                {aviso && (
                  <span style={{ fontSize: '0.72rem', fontWeight: theme.font.bold, color: theme.colors.gold }}>
                    Este documento no tiene {nombrePreferida ?? 'la versión elegida'}; se muestra otra.
                  </span>
                )}
              </Seccion>
            )}

            {/* Herramientas de la hoja */}
            {/* Navegación entre documentos: inscripciones, o fojas de un libro */}
            {variosDocumentos && (
              <Seccion titulo={item.dictaminable ? 'Inscripción' : 'Foja'}>
              <div style={{ ...grupoHeader, width: '100%', boxSizing: 'border-box' }} role="group" aria-label="Navegación entre documentos">
                <BotonHeader titulo="Documento anterior (←)" sinBorde disabled={indiceActual === 0} onClick={() => onCambiarIndice(indiceActual - 1)} texto="Anterior">
                  <Icono nombre="flechaIzq" size={14} />
                </BotonHeader>
                <span title="Posición en el listado" style={{ flex: 1, textAlign: 'center', fontSize: '0.8rem', fontWeight: 700, color: theme.colors.textPrimary }}>
                  {indiceActual + 1} de {items.length}
                </span>
                <BotonHeader titulo="Documento siguiente (→)" sinBorde disabled={indiceActual === items.length - 1} onClick={() => onCambiarIndice(indiceActual + 1)} textoAntes="Siguiente">
                  <Icono nombre="flechaDer" size={14} />
                </BotonHeader>
              </div>
              </Seccion>
            )}

            {/* Cambio de página dentro del documento, junto a la navegación */}
            <Seccion titulo="Página">
              <BarraPaginasPdf herramientas={herramientas} deshabilitado={!pdfUrl || cargando} />
            </Seccion>

            {/* Posición de la hoja: acercar, girar, ajustar y bajar */}
            <Seccion titulo="Posición">
              <BarraHerramientasPdf
                herramientas={herramientas}
                puedeDescargar={permisos.puede_descargar}
                onDescargar={() => { void descargar(); }}
                descargando={descargando}
                deshabilitado={!pdfUrl || cargando}
              />
              {errorDescarga && (
                <span role="alert" style={{ fontSize: '0.75rem', color: theme.colors.primary }}>{errorDescarga}</span>
              )}
            </Seccion>
          </div>

          {/*
            Abajo, aparte de los controles: la observación de la versión que se
            ve y las pestañas (documentos, dictamen, transcripción).
          */}
          {fojaDetalle && tieneObservacion(fojaDetalle.imagenes, versionMostrada) && (
            <div style={{ padding: '12px 14px', background: theme.colors.surface, borderBottom: `1px solid ${theme.colors.border}` }}>
              <ObservacionVersion imagenesDisponibles={fojaDetalle.imagenes} versionMostrada={versionMostrada} apilado />
            </div>
          )}
          {pestanias.length > 0 && (
            <>
              <div role="tablist" style={{ display: 'flex', borderBottom: `1px solid ${theme.colors.border}`, background: theme.colors.surface }}>
                {pestanias.map((p) => (
                  <button key={p.clave} role="tab" aria-selected={pestaniaActiva === p.clave} onClick={() => setPestania(p.clave)} style={{
                    flex: 1, padding: '10px 6px', border: 'none', background: 'none', cursor: 'pointer',
                    fontFamily: theme.font.family, fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase',
                    color: pestaniaActiva === p.clave ? theme.colors.primary : theme.colors.textSecondary,
                    borderBottom: pestaniaActiva === p.clave ? `2px solid ${theme.colors.primary}` : '2px solid transparent',
                  }}>
                    {p.texto}
                  </button>
                ))}
              </div>
              <div ref={pestaniaActiva === 'documentos' ? listadoRef : undefined} style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: pestaniaActiva === 'documentos' ? 8 : 14 }}>
                {pestaniaActiva === 'documentos' && items.map((it, i) => (
                  <div key={it.key} data-indice={i} style={s.itemLista(i === indiceActual)} onClick={() => onCambiarIndice(i)}>
                    <span style={s.itemListaNumero(i === indiceActual)}>{i + 1}</span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: '0.78rem', fontWeight: 600, color: theme.colors.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {it.titulo}
                      </div>
                      {it.detalle && (
                        <div style={{ fontSize: '0.68rem', color: theme.colors.textSecondary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {it.detalle}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {pestaniaActiva === 'dictamen' && (
                  <PanelCuraduria
                    fojaId={item.fojaId}
                    imagenesDisponibles={fojaDetalle?.imagenes ?? []}
                    versionMostrada={versionMostrada}
                    puedeDictaminar={permisos.generar_dictamen}
                    esInscripcion={Boolean(item.dictaminable)}
                    onGuardado={setDictamen}
                  />
                )}
                {pestaniaActiva === 'transcripcion' && (
                  <PanelTranscripcion fojaId={item.fojaId} puedeEditar={permisos.generar_transcripcion} version={versionMostrada ?? undefined} />
                )}
              </div>
            </>
          )}
        </aside>
      )}

      {/* ── Derecha: solo la hoja ─────────────────────────────────────────── */}
      <main style={{ flex: 1, minWidth: 0, position: 'relative' }}>
        <VisorPdfViewer herramientas={herramientas} pdfUrl={pdfUrl} cargando={cargando} error={error} />

        {/* Con el panel plegado: lo mínimo para volver a abrirlo, moverse o salir. */}
        {!panelAbierto && (
          <div style={{
            position: 'absolute', top: 12, left: 12, zIndex: 5, display: 'flex', alignItems: 'center', gap: 6,
            padding: 4, borderRadius: theme.radius.md, background: theme.colors.surface, boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
          }}>
            <BotonHeader titulo="Mostrar panel" onClick={() => setPanelAbierto(true)} texto="Panel">
              <Icono nombre="panelIzq" size={16} />
            </BotonHeader>
            {variosDocumentos && (
              <>
                <BotonHeader titulo="Documento anterior (←)" disabled={indiceActual === 0} onClick={() => onCambiarIndice(indiceActual - 1)}>
                  <Icono nombre="flechaIzq" size={14} />
                </BotonHeader>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: theme.colors.textPrimary, padding: '0 4px' }}>{indiceActual + 1} de {items.length}</span>
                <BotonHeader titulo="Documento siguiente (→)" disabled={indiceActual === items.length - 1} onClick={() => onCambiarIndice(indiceActual + 1)}>
                  <Icono nombre="flechaDer" size={14} />
                </BotonHeader>
              </>
            )}
            <BotonHeader titulo="Cerrar (Esc)" onClick={onCerrar} destaque>
              <Icono nombre="cerrar" size={15} />
            </BotonHeader>
          </div>
        )}
      </main>
    </div>
  );
};

/** ¿La versión que se ve trae observación? Sin ella no se dibuja su franja. */
function tieneObservacion(imagenes: VisorImagenFoja[], version: VersionDigitalizacion | null): boolean {
  const img = imagenes.find((i) => i.version === version);
  return Boolean(img && textoDictamen(img.estatus, img.observaciones));
}

/** Bloque del panel con su título en versalitas. */
const Seccion: React.FC<{ titulo: string; children: React.ReactNode }> = ({ titulo, children }) => (
  <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <span style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: theme.colors.textSecondary }}>
      {titulo}
    </span>
    {children}
  </section>
);

/** Contenedor de botones que van juntos (navegación): un solo borde, sin bordes internos. */
const grupoHeader: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 2, padding: 2,
  border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.md, background: theme.colors.surface,
};

const BotonHeader: React.FC<{
  titulo: string; onClick: () => void; disabled?: boolean; activo?: boolean; destaque?: boolean;
  /** Dentro de un grupo: el borde lo pone el grupo. */
  sinBorde?: boolean;
  /** Texto junto al ícono, para las acciones que conviene leer ("Anterior"). */
  texto?: string;
  /** Texto antes del ícono ("Siguiente →"). */
  textoAntes?: string;
  children: React.ReactNode;
}> = ({ titulo, onClick, disabled, activo, destaque, sinBorde, texto, textoAntes, children }) => (
  <button
    type="button" onClick={onClick} disabled={disabled} title={titulo} aria-label={titulo} aria-pressed={activo}
    style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
      minWidth: 34, height: 34, padding: texto || textoAntes ? '0 12px' : 0, flexShrink: 0,
      borderRadius: theme.radius.sm, cursor: disabled ? 'not-allowed' : 'pointer',
      border: sinBorde ? 'none' : `1px solid ${destaque ? theme.colors.alert.red + '55' : activo ? theme.colors.primary : theme.colors.border}`,
      background: activo ? `${theme.colors.primary}18` : theme.colors.surface,
      color: destaque ? theme.colors.alert.red : activo ? theme.colors.primary : theme.colors.textPrimary,
      fontFamily: theme.font.family, fontSize: '0.78rem', fontWeight: 600,
      opacity: disabled ? 0.35 : 1,
    }}
  >
    {textoAntes}{children}{texto}
  </button>
);

export default VisorModal;
