/**
 * View: Folios de Oficios
 * File: frontend/src/views/FoliosOficios.tsx
 *
 * Migrado desde el módulo "Folios" de SID (FolioController::store / index1):
 * la persona captura destinatario y dependencia y recibe al momento el número
 * de oficio de salida (SEGOB/DGRPPC/…). El formato no se elige en pantalla: lo
 * tiene asignado cada persona (pestaña "Formatos", solo administrador) y el
 * servidor decide — esta vista solo muestra lo que el backend responde.
 *
 * Reconstruido con el theme y los componentes base de PRISMA — sin
 * Bootstrap, jQuery, DataTables, SweetAlert, NobleUI ni Feather Icons.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Icono } from '../components/Icono';
import type { NombreIcono } from '../components/Icono';
import { useDialogo } from '../context/DialogoContext';
import { theme } from '../theme';
import {
  asignarFormatoFolio,
  cancelarFolioOficio,
  generarFolioOficio,
  getDependenciasFolio,
  getFoliosOficios,
  getFormatosFolio,
  getMiFormatoFolio,
} from '../api';
import {
  ROL_FORMATO_FOLIO_LABEL,
  type FolioSalida,
  type FormatoUsuarioFolio,
  type MiFormatoFolio,
  type RolFormatoEmitible,
} from '../types';

type Pestana = 'generar' | 'mios' | 'todos' | 'formatos';

const PESTANAS: { id: Pestana; titulo: string; icono: NombreIcono; soloAdmin?: boolean }[] = [
  { id: 'generar',  titulo: 'Generar folio',    icono: 'mas' },
  { id: 'mios',     titulo: 'Mis folios',       icono: 'lista' },
  { id: 'todos',    titulo: 'Todos los folios', icono: 'historial', soloAdmin: true },
  { id: 'formatos', titulo: 'Formatos',         icono: 'engranaje', soloAdmin: true },
];

const FORMATOS: RolFormatoEmitible[] = ['JURIDICO', 'DIRECTOR_JURIDICO', 'RECURSOS_HUMANOS', 'DELEGACION'];
const PAGE_SIZE = 20;
const DEBOUNCE_MS = 300;

const mensajeDe = (e: unknown, defecto: string): string =>
  e instanceof Error && e.message ? e.message : defecto;

const fFechaHora = (iso: string | null): string => (iso
  ? new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Cancun', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '—');

// ── Vista ────────────────────────────────────────────────────────────────────

export const FoliosOficios: React.FC = () => {
  const [pestana, setPestana] = useState<Pestana>('generar');
  const [formato, setFormato] = useState<MiFormatoFolio | null>(null);
  const [error,   setError]   = useState<string | null>(null);

  const cargarFormato = useCallback(() => {
    getMiFormatoFolio()
      .then((r) => setFormato(r.data))
      .catch((e) => setError(mensajeDe(e, 'No se pudo consultar tu formato de folio')));
  }, []);

  useEffect(() => { cargarFormato(); }, [cargarFormato]);

  const visibles = PESTANAS.filter((p) => !p.soloAdmin || formato?.es_admin);

  return (
    <div style={{ padding: '20px', maxWidth: '1200px', margin: '0 auto', fontFamily: theme.font.family }}>
      <h1 style={titulo}>
        <Icono nombre="documento" size={22} color={theme.colors.primary} /> Folios de Oficios
      </h1>

      {error && <Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso>}

      <div role="tablist" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '16px' }}>
        {visibles.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={pestana === p.id}
            onClick={() => setPestana(p.id)}
            style={pestanaBtn(pestana === p.id)}
          >
            <Icono nombre={p.icono} size={15} /> {p.titulo}
          </button>
        ))}
      </div>

      {pestana === 'generar'  && <Generar formato={formato} />}
      {pestana === 'mios'     && <ListaFolios todos={false} esAdmin={!!formato?.es_admin} />}
      {pestana === 'todos'    && formato?.es_admin && <ListaFolios todos esAdmin />}
      {pestana === 'formatos' && formato?.es_admin && <Formatos onCambio={cargarFormato} />}
    </div>
  );
};

// ── Generar ──────────────────────────────────────────────────────────────────

const Generar: React.FC<{ formato: MiFormatoFolio | null }> = ({ formato }) => {
  const { confirmar } = useDialogo();
  const [destinatario, setDestinatario] = useState('');
  const [dependencia,  setDependencia]  = useState('');
  const [sugerencias,  setSugerencias]  = useState<string[]>([]);
  const [enviando,     setEnviando]     = useState(false);
  const [error,        setError]        = useState<string | null>(null);
  const [generado,     setGenerado]     = useState<FolioSalida | null>(null);
  const [copiado,      setCopiado]      = useState(false);

  useEffect(() => {
    getDependenciasFolio().then((r) => setSugerencias(r.data)).catch(() => setSugerencias([]));
  }, [generado]);

  if (!formato) return <p style={muted}>Cargando…</p>;

  const puedeGenerar = !formato.motivo_bloqueo;
  const listo = puedeGenerar && destinatario.trim() !== '' && dependencia.trim() !== '' && !enviando;

  const generar = async () => {
    if (!listo) return;
    const ok = await confirmar({
      titulo:    'Generar folio',
      mensaje:   `Se asignará el siguiente número de oficio para ${destinatario.trim()} (${dependencia.trim()}). El número queda registrado a tu nombre y no se reutiliza aunque se cancele.`,
      confirmar: 'Generar',
    });
    if (!ok) return;
    setEnviando(true); setError(null); setCopiado(false);
    try {
      const r = await generarFolioOficio({ destinatario, dependencia });
      setGenerado(r.data);
      setDestinatario(''); setDependencia('');
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo generar el folio'));
    } finally {
      setEnviando(false);
    }
  };

  const copiar = async (texto: string) => {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); } catch { setCopiado(false); }
  };

  return (
    <div style={{ display: 'grid', gap: '16px', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
      <section style={panel}>
        <div style={panelCuerpo}>
          <h2 style={subtitulo}>Datos del oficio</h2>

          <div style={{ marginBottom: '14px', fontSize: '0.82rem', color: theme.colors.textSecondary }}>
            {puedeGenerar ? (
              <>Tu formato: <strong style={{ color: theme.colors.textPrimary }}>{ROL_FORMATO_FOLIO_LABEL[formato.rol_formato]}</strong>
                {formato.origen_formato === 'unidad' ? ' (el de tu unidad)' : ' (asignado por el administrador)'}
                {' · '}<code style={codigo}>{formato.ejemplo}</code></>
            ) : (
              <Aviso tipo="aviso">{formato.motivo_bloqueo}</Aviso>
            )}
          </div>

          <label style={etiqueta} htmlFor="folio-destinatario">Destinatario</label>
          <input
            id="folio-destinatario"
            value={destinatario}
            maxLength={255}
            disabled={!puedeGenerar}
            onChange={(e) => setDestinatario(e.target.value.toUpperCase())}
            placeholder="LIC. NOMBRE DEL DESTINATARIO"
            style={campo}
          />

          <label style={etiqueta} htmlFor="folio-dependencia">Dependencia</label>
          <input
            id="folio-dependencia"
            list="folio-dependencias"
            value={dependencia}
            maxLength={255}
            disabled={!puedeGenerar}
            onChange={(e) => setDependencia(e.target.value.toUpperCase())}
            onKeyDown={(e) => { if (e.key === 'Enter') void generar(); }}
            placeholder="FGE, PJE, SATQ…"
            style={campo}
          />
          <datalist id="folio-dependencias">
            {sugerencias.map((d) => <option key={d} value={d} />)}
          </datalist>

          {error && <Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso>}

          <button onClick={() => void generar()} disabled={!listo} style={{ ...btnPrimario, opacity: listo ? 1 : 0.5, cursor: listo ? 'pointer' : 'not-allowed' }}>
            <Icono nombre="mas" size={16} /> {enviando ? 'Generando…' : 'Generar folio'}
          </button>
        </div>
      </section>

      <section style={panel}>
        <div style={panelCuerpo}>
          <h2 style={subtitulo}>Último folio generado</h2>
          {generado ? (
            <>
              <div style={folioGrande}>{generado.folio_formateado}</div>
              <dl style={{ margin: '0 0 14px', fontSize: '0.82rem', display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px' }}>
                <dt style={dt}>Destinatario</dt><dd style={dd}>{generado.destinatario}</dd>
                <dt style={dt}>Dependencia</dt><dd style={dd}>{generado.dependencia_destino}</dd>
                <dt style={dt}>Fecha</dt><dd style={dd}>{fFechaHora(generado.asignado_en)}</dd>
              </dl>
              <button onClick={() => void copiar(generado.folio_formateado)} style={btnSecundario}>
                <Icono nombre={copiado ? 'check' : 'documento'} size={15} /> {copiado ? 'Copiado' : 'Copiar folio'}
              </button>
            </>
          ) : (
            <p style={muted}>Aquí aparecerá el número en cuanto lo generes.</p>
          )}
        </div>
      </section>
    </div>
  );
};

// ── Lista (mis folios / todos) ───────────────────────────────────────────────

const ListaFolios: React.FC<{ todos: boolean; esAdmin: boolean }> = ({ todos, esAdmin }) => {
  const { pedirTexto } = useDialogo();
  const anioActual = new Date().getFullYear();
  const [anio,    setAnio]    = useState<number | ''>(anioActual);
  const [buscar,  setBuscar]  = useState('');
  const [search,  setSearch]  = useState('');
  const [pagina,  setPagina]  = useState(1);
  const [data,    setData]    = useState<FolioSalida[]>([]);
  const [total,   setTotal]   = useState(0);
  const [cargando, setCargando] = useState(false);
  const [error,   setError]   = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => { setSearch(buscar.trim()); setPagina(1); }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [buscar]);

  useEffect(() => {
    setCargando(true); setError(null);
    getFoliosOficios({ todos, anio: anio || undefined, search: search || undefined, page: pagina, limit: PAGE_SIZE })
      .then((r) => { setData(r.data); setTotal(r.total); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los folios')))
      .finally(() => setCargando(false));
  }, [todos, anio, search, pagina, recarga]);

  const cancelar = async (f: FolioSalida) => {
    const motivo = await pedirTexto({
      titulo:      `Cancelar ${f.folio_formateado}`,
      mensaje:     'El folio quedará cancelado y su número no se vuelve a usar.',
      etiqueta:    'Motivo de cancelación',
      confirmar:   'Cancelar folio',
      peligro:     true,
      mayusculas:  true,
    });
    if (!motivo) return;
    try {
      await cancelarFolioOficio(f.id, motivo);
      setRecarga((n) => n + 1);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo cancelar el folio'));
    }
  };

  const anios = useMemo(() => Array.from({ length: anioActual - 2023 }, (_, i) => anioActual - i), [anioActual]);
  const totalPaginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const columnas = ['Folio', 'Destinatario', 'Dependencia', 'Fecha', 'Estatus', ...(todos ? ['Generó'] : []), ''];

  return (
    <section style={panel}>
      <div style={{ ...panelCuerpo, display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <input
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder="Buscar por folio, destinatario o dependencia…"
            aria-label="Buscar folios"
            style={{ ...campo, marginBottom: 0 }}
          />
        </div>
        <select
          value={anio}
          onChange={(e) => { setAnio(e.target.value ? Number(e.target.value) : ''); setPagina(1); }}
          aria-label="Año"
          style={{ ...campo, width: 'auto', marginBottom: 0 }}
        >
          <option value="">Todos los años</option>
          {anios.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <span style={{ fontSize: '0.78rem', color: theme.colors.textSecondary }}>{total} folio(s)</span>
      </div>

      {error && <div style={{ padding: '0 16px' }}><Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso></div>}

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '760px' }}>
          <thead style={{ background: theme.colors.primaryDark }}>
            <tr>{columnas.map((c) => <th key={c} style={th}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr><td colSpan={columnas.length} style={muted}>Cargando…</td></tr>
            ) : data.length === 0 ? (
              <tr><td colSpan={columnas.length} style={muted}>Sin folios que mostrar.</td></tr>
            ) : data.map((f) => {
              const cancelable = f.estatus !== 'CANCELADO' && !f.es_legacy && f.oficio_id === null;
              return (
                <tr key={f.id} style={{ opacity: f.estatus === 'CANCELADO' ? 0.6 : 1 }}>
                  <td style={{ ...td, fontFamily: 'monospace', fontWeight: 700, whiteSpace: 'nowrap' }}>{f.folio_formateado}</td>
                  <td style={td}>{f.destinatario ?? (f.oficio_id ? `Oficio #${f.oficio_id}` : '—')}</td>
                  <td style={td}>{f.dependencia_destino ?? '—'}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{fFechaHora(f.asignado_en ?? f.creado_en)}</td>
                  <td style={td}>
                    <EstatusChip folio={f} />
                  </td>
                  {todos && <td style={td}>{f.asignado_por_nombre ?? f.reservado_por_nombre ?? (f.es_legacy ? 'SID' : '—')}</td>}
                  <td style={{ ...td, textAlign: 'right' }}>
                    {cancelable && (esAdmin || !todos) && (
                      <button onClick={() => void cancelar(f)} title="Cancelar folio" aria-label={`Cancelar ${f.folio_formateado}`} style={btnIcono}>
                        <Icono nombre="tache" size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {totalPaginas > 1 && (
        <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', padding: '12px', alignItems: 'center' }}>
          <button onClick={() => setPagina((p) => Math.max(1, p - 1))} disabled={pagina <= 1} style={botonPag} aria-label="Página anterior">‹</button>
          <span style={{ fontSize: '0.78rem', color: theme.colors.textSecondary }}>Página {pagina} de {totalPaginas}</span>
          <button onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))} disabled={pagina >= totalPaginas} style={botonPag} aria-label="Página siguiente">›</button>
        </div>
      )}
    </section>
  );
};

const EstatusChip: React.FC<{ folio: FolioSalida }> = ({ folio }) => {
  if (folio.es_legacy) return <span style={chip('#E0E7FF', '#3730A3')} title={folio.motivo_cancelacion ?? undefined}>Histórico (SID)</span>;
  if (folio.estatus === 'CANCELADO') {
    return <span style={chip('#FEE2E2', '#991B1B')} title={folio.motivo_cancelacion ?? undefined}>Cancelado</span>;
  }
  if (folio.estatus === 'RESERVADO') return <span style={chip('#FEF3C7', '#92400E')}>Reservado</span>;
  return <span style={chip('#DCFCE7', '#166534')}>Asignado</span>;
};

// ── Formatos (solo administrador) ────────────────────────────────────────────

const Formatos: React.FC<{ onCambio: () => void }> = ({ onCambio }) => {
  const [filas,      setFilas]      = useState<FormatoUsuarioFolio[]>([]);
  const [filtro,     setFiltro]     = useState('');
  const [soloModulo, setSoloModulo] = useState(true);
  const [cargando,   setCargando]   = useState(true);
  const [guardando,  setGuardando]  = useState<number | null>(null);
  const [error,      setError]      = useState<string | null>(null);

  useEffect(() => {
    getFormatosFolio()
      .then((r) => setFilas(r.data))
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los formatos')))
      .finally(() => setCargando(false));
  }, []);

  const cambiar = async (fila: FormatoUsuarioFolio, valor: string) => {
    const rol = valor === '' ? null : (valor as RolFormatoEmitible);
    setGuardando(fila.usuario_id); setError(null);
    try {
      const r = await asignarFormatoFolio(fila.usuario_id, rol);
      setFilas((xs) => xs.map((x) => (x.usuario_id === fila.usuario_id ? r.data : x)));
      onCambio();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar el formato'));
    } finally {
      setGuardando(null);
    }
  };

  const texto = filtro.trim().toUpperCase();
  const visibles = filas.filter((f) =>
    (!soloModulo || f.tiene_modulo || f.rol_asignado !== null)
    && (!texto || `${f.usuario_nombre} ${f.usuario_login} ${f.unidad_nombre}`.toUpperCase().includes(texto)));

  return (
    <section style={panel}>
      <div style={{ ...panelCuerpo, display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
          placeholder="Buscar persona, usuario o unidad…"
          aria-label="Buscar personas"
          style={{ ...campo, marginBottom: 0, flex: '1 1 260px' }}
        />
        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', color: theme.colors.textPrimary }}>
          <input type="checkbox" checked={soloModulo} onChange={(e) => setSoloModulo(e.target.checked)} />
          Solo con el módulo o con formato asignado
        </label>
      </div>
      <p style={{ margin: '0 16px 12px', fontSize: '0.78rem', color: theme.colors.textSecondary }}>
        Cada persona usa el formato de su unidad: las delegaciones el de Delegación y las demás áreas el Jurídico
        general. Aquí solo se asignan las excepciones (Director Jurídico, Recursos Humanos); "Por su unidad" quita la
        excepción. El módulo se asigna en Administración › Usuarios. DJ y Delegación toman la abreviatura de la unidad.
      </p>

      {error && <div style={{ padding: '0 16px' }}><Aviso tipo="error" onCerrar={() => setError(null)}>{error}</Aviso></div>}

      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '820px' }}>
          <thead style={{ background: theme.colors.primaryDark }}>
            <tr>{['Persona', 'Unidad', 'Módulo', 'Formato', 'Así sale su folio'].map((c) => <th key={c} style={th}>{c}</th>)}</tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr><td colSpan={5} style={muted}>Cargando…</td></tr>
            ) : visibles.length === 0 ? (
              <tr><td colSpan={5} style={muted}>Nadie coincide con el filtro.</td></tr>
            ) : visibles.map((f) => (
              <tr key={f.usuario_id}>
                <td style={td}>
                  <div style={{ fontWeight: 700 }}>{f.usuario_nombre}</div>
                  <div style={{ fontSize: '0.74rem', color: theme.colors.textSecondary }}>{f.usuario_login}</div>
                </td>
                <td style={td}>{f.unidad_nombre}{f.abreviatura ? <span style={{ color: theme.colors.textSecondary }}> · {f.abreviatura}</span> : null}</td>
                <td style={td}>{f.tiene_modulo ? <span style={chip('#DCFCE7', '#166534')}>Sí</span> : <span style={chip('#F3F4F6', '#6B7280')}>No</span>}</td>
                <td style={td}>
                  <select
                    value={f.rol_asignado ?? ''}
                    disabled={guardando === f.usuario_id}
                    onChange={(e) => void cambiar(f, e.target.value)}
                    aria-label={`Formato de ${f.usuario_nombre}`}
                    style={{ ...campo, marginBottom: 0, width: 'auto' }}
                  >
                    <option value="">Por su unidad{f.origen_formato === 'unidad' ? ` (${ROL_FORMATO_FOLIO_LABEL[f.rol_formato]})` : ''}</option>
                    {FORMATOS.map((r) => <option key={r} value={r}>{ROL_FORMATO_FOLIO_LABEL[r]}</option>)}
                  </select>
                </td>
                <td style={td}>
                  {f.ejemplo
                    ? <code style={codigo}>{f.ejemplo}</code>
                    : <span style={{ color: '#991B1B', fontSize: '0.78rem' }}>{f.motivo_bloqueo}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};

// ── Piezas ───────────────────────────────────────────────────────────────────

const Aviso: React.FC<{ tipo: 'error' | 'aviso'; onCerrar?: () => void; children: React.ReactNode }> = ({ tipo, onCerrar, children }) => (
  <div
    role={tipo === 'error' ? 'alert' : 'status'}
    onClick={onCerrar}
    style={{
      margin: '0 0 12px', padding: '10px 14px', borderRadius: '8px', fontSize: '0.82rem',
      backgroundColor: tipo === 'error' ? '#FEE2E2' : '#FEF3C7',
      color: tipo === 'error' ? '#991B1B' : '#92400E',
      cursor: onCerrar ? 'pointer' : 'default',
    }}
  >
    {children}{onCerrar && <span style={{ opacity: 0.7 }}> (clic para cerrar)</span>}
  </div>
);

// ── estilos (mismo patrón que Tickets.tsx) ───────────────────────────────────

const titulo: React.CSSProperties = {
  margin: '0 0 16px', fontSize: '1.3rem', fontWeight: 900, color: theme.colors.primaryDark,
  display: 'flex', alignItems: 'center', gap: '8px',
};
const subtitulo: React.CSSProperties = { margin: '0 0 12px', fontSize: '0.95rem', fontWeight: 800, color: theme.colors.primaryDark };
const panel: React.CSSProperties = {
  background: theme.colors.surface, borderRadius: theme.radius.lg,
  boxShadow: theme.shadow.md, border: `1px solid ${theme.colors.border}`, overflow: 'hidden',
};
const panelCuerpo: React.CSSProperties = { padding: '16px' };
const pestanaBtn = (activa: boolean): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px',
  borderRadius: theme.radius.sm, fontSize: '0.82rem', fontWeight: 700, fontFamily: theme.font.family, cursor: 'pointer',
  border: `1px solid ${activa ? theme.colors.primary : theme.colors.border}`,
  background: activa ? theme.colors.primary : theme.colors.surface,
  color: activa ? theme.colors.white : theme.colors.textPrimary,
});
const etiqueta: React.CSSProperties = { display: 'block', fontSize: '0.74rem', fontWeight: 700, color: theme.colors.textSecondary, marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.04em' };
const campo: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '9px 12px', marginBottom: '14px',
  border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.sm,
  fontSize: '0.88rem', fontFamily: theme.font.family, color: theme.colors.textPrimary, background: theme.colors.surface,
};
const btnPrimario: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '10px 18px',
  borderRadius: theme.radius.sm, border: 'none', background: theme.colors.primary,
  color: theme.colors.white, fontWeight: 700, fontSize: '0.88rem', fontFamily: theme.font.family,
};
const btnSecundario: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 14px',
  borderRadius: theme.radius.sm, border: `1px solid ${theme.colors.primary}`, background: theme.colors.surface,
  color: theme.colors.primary, fontWeight: 700, fontSize: '0.82rem', fontFamily: theme.font.family, cursor: 'pointer',
};
const btnIcono: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 30, height: 30,
  borderRadius: theme.radius.sm, border: '1px solid #99141433', background: '#FEE2E2', color: '#991B1B', cursor: 'pointer',
};
const folioGrande: React.CSSProperties = {
  fontFamily: 'monospace', fontSize: '1.25rem', fontWeight: 800, color: theme.colors.primaryDark,
  padding: '14px', marginBottom: '14px', borderRadius: theme.radius.md, background: theme.colors.background,
  border: `1px dashed ${theme.colors.primary}`, wordBreak: 'break-all', textAlign: 'center',
};
const codigo: React.CSSProperties = { fontFamily: 'monospace', fontSize: '0.8rem', color: theme.colors.primaryDark, wordBreak: 'break-all' };
const dt: React.CSSProperties = { color: theme.colors.textSecondary, fontWeight: 700 };
const dd: React.CSSProperties = { margin: 0, color: theme.colors.textPrimary };
const th: React.CSSProperties = {
  textAlign: 'left', padding: '10px 14px', fontSize: '0.72rem', fontWeight: 700,
  letterSpacing: '0.04em', textTransform: 'uppercase', color: theme.colors.white, whiteSpace: 'nowrap',
};
const td: React.CSSProperties = {
  padding: '10px 14px', fontSize: '0.85rem', color: theme.colors.textPrimary,
  borderBottom: `1px solid ${theme.colors.border}`, verticalAlign: 'top',
};
const muted: React.CSSProperties = { margin: 0, padding: '20px', textAlign: 'center', fontSize: '0.85rem', color: theme.colors.textSecondary, fontStyle: 'italic' };
const botonPag: React.CSSProperties = {
  padding: '4px 12px', border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.sm,
  backgroundColor: theme.colors.surface, cursor: 'pointer', fontSize: '0.85rem',
};
const chip = (bg: string, color: string): React.CSSProperties => ({
  fontSize: '0.68rem', fontWeight: 700, padding: '2px 9px', borderRadius: '10px', backgroundColor: bg, color, whiteSpace: 'nowrap',
});
