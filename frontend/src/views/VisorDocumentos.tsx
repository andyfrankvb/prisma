/**
 * View: VisorDocumentos
 * File: src/frontend/views/VisorDocumentos.tsx
 *
 * Migrado vía Strangler Fig desde SID (libros-lista.component.html/ts +
 * visor.component.html/ts): dos pestañas de búsqueda — "Libros" (por
 * oficina/sección/tomo, navegando página a página) e "Inscripciones" (por
 * número de inscripción, con rango) — cada una con su panel de búsqueda a
 * la izquierda y su tabla de resultados a la derecha; al abrir un
 * documento aparece el modal visor (VisorModal), también fiel a SID.
 *
 * Lo nuevo de VISAR (curaduría, transcripción IA, varias versiones de
 * digitalización, marca de agua dinámica) se conserva dentro del modal,
 * en un cajón adicional — el diseño y la forma de buscar/abrir/interactuar
 * con el documento son los de SID, no los de VISAR.
 */
import React, { useEffect, useState, useRef } from 'react';
import { Icono } from '../components/Icono';
import { theme } from '../theme';
import { etiquetaSeccion } from '../utils/etiquetaSeccion';
import * as s from '../components/visor/estilosSid';
import { BuscadorLibros } from '../components/visor/BuscadorLibros';
import { TablaLibros } from '../components/visor/TablaLibros';
import { BuscadorInscripciones } from '../components/visor/BuscadorInscripciones';
import { TablaInscripciones } from '../components/visor/TablaInscripciones';
import { VisorModal } from '../components/visor/VisorModal';
import type { VisorModalItem } from '../components/visor/VisorModal';
import {
  getDelegaciones, getSecciones, getLibros, getFojasDeTomo, getCampanias, buscarEnTranscripciones,
  buscarInscripciones, mergeRangoPdf,
  getMisPermisosVisor,
} from '../services/visorApi';
import type {
  VisorDelegacion, VisorSeccion, VisorLibroResumen, VisorFoja, VisorInscripcionConTomo,
  VisorResultadoTexto,
  VisorCampania,
  VisorMisPermisos,
} from '../types';
import { etiquetaInscripcion } from '../components/visor/etiquetas';
import { FiltroCampanias } from '../components/visor/FiltroCampanias';
import { BuscadorTexto } from '../components/visor/BuscadorTexto';

type Tab = 'libros' | 'inscripciones' | 'contenido';

export const VisorDocumentos: React.FC = () => {
  const [tab, setTab] = useState<Tab>('libros');

  const [delegaciones, setDelegaciones] = useState<VisorDelegacion[]>([]);
  const [secciones, setSecciones] = useState<VisorSeccion[]>([]);
  const [campanias, setCampanias] = useState<VisorCampania[]>([]);
  /** Claves de campaña a las que se acota la búsqueda; vacío = todas. */
  const [campaniasSel, setCampaniasSel] = useState<string[]>([]);

  /**
   * Lo que la persona puede hacer además de consultar. Sin "Ver detalles" no hay
   * búsqueda por contenido (muestra fragmentos de la transcripción) ni cajón
   * de Detalles en el visor. Sin "Filtrar por digitalización" no hay barra de
   * Digitalizaciones: las búsquedas incluyen todas. Mientras llega, todo en falso.
   */
  const [permisos, setPermisos] = useState<VisorMisPermisos>({
    ver_observaciones: false, generar_transcripcion: false, generar_dictamen: false, filtrar_digitalizacion: false,
    puede_descargar: false,
  });

  useEffect(() => {
    getMisPermisosVisor().then(setPermisos).catch(() => {});
    getDelegaciones().then(setDelegaciones).catch(() => {});
    getSecciones().then(setSecciones).catch(() => {});
    getCampanias().then(setCampanias).catch(() => {});
  }, []);

  // ── Estado: pestaña Libros ──────────────────────────────────────────────────
  const [libDelegacionId, setLibDelegacionId] = useState('');
  const [libSeccionId, setLibSeccionId] = useState('');
  const [libTomoQuery, setLibTomoQuery] = useState('');
  const [libros, setLibros] = useState<VisorLibroResumen[]>([]);

  // ── Estado: pestaña Contenido ───────────────────────────────────────────────
  const [textoBusqueda, setTextoBusqueda] = useState('');
  const [resultadosTexto, setResultadosTexto] = useState<VisorResultadoTexto[]>([]);
  const [coberturaTexto, setCoberturaTexto] = useState({ transcritos: 0, documentos: 0 });
  const [buscandoTexto, setBuscandoTexto] = useState(false);
  const [busqueTexto, setBusqueTexto] = useState(false);
  const [cargandoLibros, setCargandoLibros] = useState(false);
  const [libroSeleccionado, setLibroSeleccionado] = useState<VisorLibroResumen | null>(null);
  const [fojasDelLibro, setFojasDelLibro] = useState<VisorFoja[]>([]);
  const [cargandoFojas, setCargandoFojas] = useState(false);
  const [rangoDesde, setRangoDesde] = useState('');
  const [rangoHasta, setRangoHasta] = useState('');
  const [descargandoRango, setDescargandoRango] = useState(false);

  const buscarLibros = async () => {
    if (!libDelegacionId) return;
    setCargandoLibros(true);
    setLibroSeleccionado(null);
    setFojasDelLibro([]);
    try {
      setLibros(await getLibros(
        Number(libDelegacionId),
        libSeccionId ? Number(libSeccionId) : undefined,
        libTomoQuery,
        campaniasSel,
      ));
    } finally { setCargandoLibros(false); }
  };

  const seleccionarLibro = async (libro: VisorLibroResumen) => {
    setLibroSeleccionado(libro);
    setRangoDesde(''); setRangoHasta('');
    setCargandoFojas(true);
    try {
      setFojasDelLibro(await getFojasDeTomo(libro.id));
    } finally { setCargandoFojas(false); }
  };

  const descargarRangoLibro = async () => {
    if (!libroSeleccionado || !rangoDesde || !rangoHasta) return;
    setDescargandoRango(true);
    try {
      const blob = await mergeRangoPdf(libroSeleccionado.id, Number(rangoDesde), Number(rangoHasta));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Tomo_${libroSeleccionado.numero_romano}_${rangoDesde}-${rangoHasta}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally { setDescargandoRango(false); }
  };

  // ── Estado: pestaña Inscripciones ───────────────────────────────────────────
  const [inscDelegacionId, setInscDelegacionId] = useState('');
  const [inscSeccionId, setInscSeccionId] = useState('');
  const [inscTomoQuery, setInscTomoQuery] = useState('');
  const [inscInscripcionQuery, setInscInscripcionQuery] = useState('');
  const [inscLimite, setInscLimite] = useState('300');
  const [inscripciones, setInscripciones] = useState<VisorInscripcionConTomo[]>([]);
  const [cargandoInscripciones, setCargandoInscripciones] = useState(false);
  const [inscripcionSeleccionada, setInscripcionSeleccionada] = useState<VisorInscripcionConTomo | null>(null);
  const [inscBusquedaId, setInscBusquedaId] = useState(0);

  const buscarInscripcionesTab = async () => {
    if (!inscDelegacionId) return;
    setCargandoInscripciones(true);
    setInscripcionSeleccionada(null);
    try {
      const data = await buscarInscripciones({
        delegacionId: Number(inscDelegacionId),
        seccionId:    inscSeccionId ? Number(inscSeccionId) : undefined,
        tomo:         inscTomoQuery,
        inscripcion:  inscInscripcionQuery,
        campanias:    campaniasSel,
        limit:        Number(inscLimite),
      });
      setInscripciones(data);
      setInscBusquedaId((n) => n + 1);
    } finally { setCargandoInscripciones(false); }
  };

  /**
   * Al cambiar las digitalizaciones elegidas se repite la búsqueda que ya
   * estaba hecha.
   *
   * Sin esto las fichas parecían no hacer nada: cambiaban de color pero la
   * tabla seguía mostrando el resultado anterior, y había que volver a pulsar
   * "Buscar" sin que nada lo indicara. Solo se repite si ya se había buscado
   * —de ahí la bandera—, para no lanzar una consulta en cuanto se abre la
   * pantalla.
   */
  const primeraVez = useRef(true);
  useEffect(() => {
    if (primeraVez.current) { primeraVez.current = false; return; }
    if (tab === 'libros' && libros.length > 0)              void buscarLibros();
    if (tab === 'inscripciones' && inscripciones.length > 0) void buscarInscripcionesTab();
    if (tab === 'contenido' && busqueTexto)                   void buscarPorContenido();
    // Depende solo de la selección: repetir la búsqueda vigente, no reaccionar
    // a cada tecla de los filtros de texto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaniasSel]);

  // ── Modal visor ──────────────────────────────────────────────────────────────
  const [modalAbierto, setModalAbierto] = useState(false);
  const [modalItems, setModalItems] = useState<VisorModalItem[]>([]);
  const [modalIndice, setModalIndice] = useState(0);
  const [modalCacheKey, setModalCacheKey] = useState<string | number | null>(null);

  const abrirDesdeLibro = (indice: number) => {
    const items: VisorModalItem[] = fojasDelLibro.map((f) => ({
      key: f.id, fojaId: f.id, titulo: `Foja ${f.numero_foja}`, detalle: f.inscripcion ?? undefined,
    }));
    setModalItems(items);
    setModalIndice(indice);
    setModalCacheKey(libroSeleccionado?.id ?? null);
    setModalAbierto(true);
  };

  const verRangoLibro = () => {
    if (!rangoDesde) return;
    const indice = Math.max(0, Math.min(fojasDelLibro.length - 1, Number(rangoDesde) - 1));
    abrirDesdeLibro(indice);
  };

  const buscarPorContenido = async () => {
    if (!textoBusqueda.trim()) return;
    setBuscandoTexto(true);
    try {
      const r = await buscarEnTranscripciones({ texto: textoBusqueda, campanias: campaniasSel, limit: 50 });
      setResultadosTexto(r.resultados);
      setCoberturaTexto({ transcritos: r.transcritos, documentos: r.documentos });
      setBusqueTexto(true);
    } finally { setBuscandoTexto(false); }
  };

  /**
   * Abre el documento encontrado. La lista del visor es el propio resultado de
   * la búsqueda, para poder recorrer las coincidencias sin volver atrás.
   */
  const abrirDesdeTexto = (r: VisorResultadoTexto) => {
    const items: VisorModalItem[] = resultadosTexto.map((x) => ({
      key: `${x.foja_id}-${x.version}`,
      fojaId: x.foja_id,
      version: x.version,
      titulo: x.asignacion ?? `Tomo ${x.numero_romano} · foja ${x.numero_foja}`,
      detalle: `${x.delegacion} · ${etiquetaSeccion(x.seccion_numero, x.seccion_nombre)} · ${x.campania_nombre ?? x.version}`,
    }));
    const indice = resultadosTexto.findIndex((x) => x.foja_id === r.foja_id && x.version === r.version);
    if (indice < 0) return;
    setModalItems(items);
    setModalIndice(indice);
    setModalCacheKey(`texto-${textoBusqueda}`);
    setModalAbierto(true);
  };

  const abrirDesdeInscripcion = (insc: VisorInscripcionConTomo) => {
    const conFoja = inscripciones.filter((i) => i.foja_id !== null);
    const items: VisorModalItem[] = conFoja.map((i) => ({
      key: i.id, fojaId: i.foja_id as number,
      titulo: `Tomo ${i.numero_romano} · Inscripción ${etiquetaInscripcion(i)}`,
      detalle: i.asignacion,
      dictaminable: true,
    }));
    const indice = conFoja.findIndex((i) => i.id === insc.id);
    if (indice < 0) return;
    setModalItems(items);
    setModalIndice(indice);
    setModalCacheKey(`insc-${inscBusquedaId}`);
    setModalAbierto(true);
  };

  return (
    <div style={{ padding: '20px', maxWidth: '1400px', margin: '0 auto', fontFamily: theme.font.family }}>
      <h1 style={{ margin: '0 0 16px', fontSize: '1.3rem', fontWeight: 900, color: theme.colors.primaryDark, display: 'flex', alignItems: 'center', gap: '8px' }}>
        <Icono nombre="documento" size={22} color={theme.colors.primary} />Visor de Documentos
      </h1>

      <div style={s.tabsWrap}>
        <button style={s.tab(tab === 'libros')} onClick={() => setTab('libros')}>
          <Icono nombre="documento" size={14} color={tab === 'libros' ? '#fff' : theme.colors.textSecondary} />Libros
        </button>
        {permisos.ver_observaciones && (
          <button style={s.tab(tab === 'contenido')} onClick={() => setTab('contenido')}>
            <Icono nombre="buscar" size={14} color={tab === 'contenido' ? '#fff' : theme.colors.textSecondary} />Contenido
          </button>
        )}
        <button style={s.tab(tab === 'inscripciones')} onClick={() => setTab('inscripciones')}>
          <Icono nombre="etiqueta" size={14} color={tab === 'inscripciones' ? '#fff' : theme.colors.textSecondary} />Inscripciones
        </button>
      </div>

      {tab === 'libros' && (
        <div style={s.grid}>
          <BuscadorLibros
            delegaciones={delegaciones} secciones={secciones}
            delegacionId={libDelegacionId} seccionId={libSeccionId} tomoQuery={libTomoQuery}
            onDelegacionChange={setLibDelegacionId} onSeccionChange={setLibSeccionId} onTomoQueryChange={setLibTomoQuery}
            onBuscar={buscarLibros} buscando={cargandoLibros}
            libroSeleccionado={libroSeleccionado} fojas={fojasDelLibro} cargandoFojas={cargandoFojas}
            indiceActual={-1} onAbrirFoja={abrirDesdeLibro}
            rangoDesde={rangoDesde} rangoHasta={rangoHasta} onRangoDesdeChange={setRangoDesde} onRangoHastaChange={setRangoHasta}
            onVerRango={verRangoLibro} onDescargarRango={descargarRangoLibro} descargando={descargandoRango}
            puedeDescargar={permisos.puede_descargar}
          />
          {/* Filtro y resultados en la misma columna: como hijos sueltos del
              grid, la tabla caía en la columna angosta del buscador. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            {permisos.filtrar_digitalizacion && <FiltroCampanias
              campanias={campanias}
              seleccionadas={campaniasSel}
              onCambiar={setCampaniasSel}
            />}
            <TablaLibros libros={libros} seleccionado={libroSeleccionado} cargando={cargandoLibros} onSeleccionar={seleccionarLibro} />
          </div>
        </div>
      )}

      {tab === 'contenido' && permisos.ver_observaciones && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {permisos.filtrar_digitalizacion && <FiltroCampanias
            campanias={campanias}
            seleccionadas={campaniasSel}
            onCambiar={setCampaniasSel}
          />}
          <BuscadorTexto
            texto={textoBusqueda}
            onTextoChange={setTextoBusqueda}
            onBuscar={buscarPorContenido}
            buscando={buscandoTexto}
            resultados={resultadosTexto}
            transcritos={coberturaTexto.transcritos}
            documentos={coberturaTexto.documentos}
            busco={busqueTexto}
            onAbrir={abrirDesdeTexto}
          />
        </div>
      )}

      {tab === 'inscripciones' && (
        <div style={s.grid}>
          <BuscadorInscripciones
            delegaciones={delegaciones} secciones={secciones}
            delegacionId={inscDelegacionId} seccionId={inscSeccionId} tomoQuery={inscTomoQuery}
            inscripcionQuery={inscInscripcionQuery} limite={inscLimite}
            onDelegacionChange={setInscDelegacionId} onSeccionChange={setInscSeccionId} onTomoQueryChange={setInscTomoQuery}
            onInscripcionQueryChange={setInscInscripcionQuery} onLimiteChange={setInscLimite}
            onBuscar={buscarInscripcionesTab} buscando={cargandoInscripciones}
            seleccionada={inscripcionSeleccionada}
            onVer={() => inscripcionSeleccionada && abrirDesdeInscripcion(inscripcionSeleccionada)}
            onLimpiar={() => setInscripcionSeleccionada(null)}
          />
          {/* Filtro y resultados en la misma columna: como hijos sueltos del
              grid, la tabla caía en la columna angosta del buscador. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', minWidth: 0 }}>
            {permisos.filtrar_digitalizacion && <FiltroCampanias
              campanias={campanias}
              seleccionadas={campaniasSel}
              onCambiar={setCampaniasSel}
            />}
            <TablaInscripciones
              inscripciones={inscripciones} seleccionada={inscripcionSeleccionada} cargando={cargandoInscripciones}
              onSeleccionar={setInscripcionSeleccionada} onAbrir={abrirDesdeInscripcion}
            />
          </div>
        </div>
      )}

      <VisorModal
        abierto={modalAbierto}
        onCerrar={() => setModalAbierto(false)}
        items={modalItems}
        indiceActual={modalIndice}
        onCambiarIndice={setModalIndice}
        cacheKey={modalCacheKey}
        permisos={permisos}
      />
    </div>
  );
};

export default VisorDocumentos;
