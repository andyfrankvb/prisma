/**
 * View: Folios de Oficios
 * File: frontend/src/views/FoliosOficios.tsx
 *
 * El módulo "Folios" de SID: se captura destinatario y dependencia y se recibe
 * al momento el número de oficio (SEGOB/DGRPPC/…). Los datos viven en la base de
 * SID; el formato y lo que cada quien ve los decide el servidor.
 */
import React, { useEffect, useState } from 'react';
import { Icono } from '../components/Icono';
import type { NombreIcono } from '../components/Icono';
import { useDialogo } from '../context/DialogoContext';
import { theme } from '../theme';
import { generarFolio, getContextoFolios, getDependenciasFolios, getFolios } from '../services/foliosOficiosApi';
import type { AlcanceFolios, ContextoFolios, FolioOficio } from '../services/foliosOficiosApi';

type Pestana = 'generar' | 'folios';

const PESTANAS: { id: Pestana; titulo: string; icono: NombreIcono }[] = [
  { id: 'generar', titulo: 'Generar folio', icono: 'mas' },
  { id: 'folios',  titulo: 'Folios emitidos', icono: 'lista' },
];

const ALCANCE_TEXTO: Record<AlcanceFolios, string> = {
  TODOS:     'Ves los folios de todas las personas y el histórico 2020–2024.',
  GENERALES: 'Ves tus folios, los de formato general y el histórico 2020–2024.',
  PROPIOS:   'Ves los folios que generaste tú.',
  NINGUNO:   'No tienes folios que mostrar: tu cuenta de SID no lo permite o ya no existe.',
};

const PAGE_SIZE = 20;
const DEBOUNCE_MS = 300;
const ZONA = 'America/Cancun';

const mensajeDe = (e: unknown, defecto: string): string =>
  e instanceof Error && e.message ? e.message : defecto;

const fFecha = (f: FolioOficio): string => {
  if (!f.fecha_hora) return '—';
  const dia = { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' } as const;
  return f.origen === 'historico' // del histórico solo se conoce el día
    ? new Date(f.fecha_hora).toLocaleDateString('es-MX', dia)
    : new Date(f.fecha_hora).toLocaleString('es-MX', { ...dia, hour: '2-digit', minute: '2-digit' });
};

export const FoliosOficios: React.FC = () => {
  const [pestana,  setPestana]  = useState<Pestana>('generar');
  const [contexto, setContexto] = useState<ContextoFolios | null>(null);
  const [error,    setError]    = useState<string | null>(null);

  useEffect(() => {
    getContextoFolios()
      .then((r) => setContexto(r.data))
      .catch((e) => setError(mensajeDe(e, 'No se pudieron consultar tus datos de Folios')));
  }, []);

  return (
    <div style={{ padding: '20px', maxWidth: '1200px', margin: '0 auto', fontFamily: theme.font.family }}>
      <h1 style={titulo}>
        <Icono nombre="documento" size={22} color={theme.colors.primary} /> Folios de Oficios
      </h1>

      {error && <Aviso tipo="error">{error}</Aviso>}
      {!error && !contexto && <p style={muted}>Cargando…</p>}

      {contexto && (
        <>
          <div role="tablist" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '16px' }}>
            {PESTANAS.map((p) => (
              <button key={p.id} role="tab" aria-selected={pestana === p.id} onClick={() => setPestana(p.id)} style={pestanaBtn(pestana === p.id)}>
                <Icono nombre={p.icono} size={15} /> {p.titulo}
              </button>
            ))}
          </div>
          {pestana === 'generar' ? <Generar contexto={contexto} /> : <ListaFolios contexto={contexto} />}
        </>
      )}
    </div>
  );
};

// ── Generar ──────────────────────────────────────────────────────────────────

const Generar: React.FC<{ contexto: ContextoFolios }> = ({ contexto }) => {
  const { confirmar } = useDialogo();
  const [destinatario, setDestinatario] = useState('');
  const [dependencia,  setDependencia]  = useState('');
  const [sugerencias,  setSugerencias]  = useState<string[]>([]);
  const [enviando,     setEnviando]     = useState(false);
  const [error,        setError]        = useState<string | null>(null);
  const [generado,     setGenerado]     = useState<FolioOficio | null>(null);
  const [copiado,      setCopiado]      = useState(false);

  useEffect(() => {
    getDependenciasFolios().then((r) => setSugerencias(r.data)).catch(() => setSugerencias([]));
  }, [generado]);

  const puedeGenerar = !contexto.motivo_bloqueo;
  const listo = puedeGenerar && destinatario.trim() !== '' && dependencia.trim() !== '' && !enviando;

  const generar = async () => {
    if (!listo) return;
    const ok = await confirmar({
      titulo:    'Generar folio',
      mensaje:   `Se asignará el siguiente número de oficio para ${destinatario.trim()} (${dependencia.trim()}). Queda registrado a tu nombre en SID y no se puede borrar ni cambiar.`,
      confirmar: 'Generar',
    });
    if (!ok) return;
    setEnviando(true); setError(null); setCopiado(false);
    try {
      const r = await generarFolio({ destinatario, dependencia });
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
              <>{[contexto.nombre_sid, contexto.rol_sid, contexto.oficina_sid].filter(Boolean).join(' · ')}<br />
                Así saldrá tu folio: <code style={codigo}>{contexto.ejemplo}</code></>
            ) : (
              <Aviso tipo="aviso">{contexto.motivo_bloqueo}</Aviso>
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
              <div style={folioGrande}>{generado.folio_generado}</div>
              <dl style={{ margin: '0 0 14px', fontSize: '0.82rem', display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px' }}>
                <dt style={dt}>Destinatario</dt><dd style={dd}>{generado.destinatario}</dd>
                <dt style={dt}>Dependencia</dt><dd style={dd}>{generado.dependencia}</dd>
                <dt style={dt}>Fecha</dt><dd style={dd}>{fFecha(generado)}</dd>
              </dl>
              <button onClick={() => void copiar(generado.folio_generado)} style={btnSecundario}>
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

// ── Folios emitidos ──────────────────────────────────────────────────────────

const ListaFolios: React.FC<{ contexto: ContextoFolios }> = ({ contexto }) => {
  const [buscar,   setBuscar]   = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [desde,    setDesde]    = useState('');
  const [hasta,    setHasta]    = useState('');
  const [soloMios, setSoloMios] = useState(false);
  const [pagina,   setPagina]   = useState(1);
  const [data,     setData]     = useState<FolioOficio[]>([]);
  const [total,    setTotal]    = useState(0);
  const [cargando, setCargando] = useState(true);
  const [error,    setError]    = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => { setBusqueda(buscar.trim()); setPagina(1); }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [buscar]);

  useEffect(() => {
    let vigente = true; // una respuesta vieja no debe pisar a la nueva
    setCargando(true); setError(null);
    getFolios({ busqueda, desde, hasta, soloMios, page: pagina, limit: PAGE_SIZE })
      .then((r) => { if (vigente) { setData(r.data); setTotal(r.total); } })
      .catch((e) => { if (vigente) { setData([]); setTotal(0); setError(mensajeDe(e, 'No se pudieron cargar los folios')); } })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [busqueda, desde, hasta, soloMios, pagina]);

  const totalPaginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const columnas = ['Folio', 'Destinatario', 'Dependencia', 'Fecha', 'Generó'];
  const campoFiltro: React.CSSProperties = { ...campo, width: 'auto', marginBottom: 0 };

  return (
    <section style={panel}>
      <div style={{ ...panelCuerpo, display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar por folio, destinatario, dependencia o quien lo generó…"
          aria-label="Buscar folios"
          style={{ ...campoFiltro, flex: '1 1 260px' }}
        />
        <label style={filtro}>Desde
          <input type="date" value={desde} max={hasta || undefined} onChange={(e) => { setDesde(e.target.value); setPagina(1); }} style={campoFiltro} />
        </label>
        <label style={filtro}>Hasta
          <input type="date" value={hasta} min={desde || undefined} onChange={(e) => { setHasta(e.target.value); setPagina(1); }} style={campoFiltro} />
        </label>
        {contexto.alcance !== 'PROPIOS' && contexto.nombre_sid && (
          <label style={filtro}>
            <input type="checkbox" checked={soloMios} onChange={(e) => { setSoloMios(e.target.checked); setPagina(1); }} /> Solo los míos
          </label>
        )}
        <span style={{ fontSize: '0.78rem', color: theme.colors.textSecondary }}>{total.toLocaleString('es-MX')} folio(s)</span>
      </div>
      <p style={{ margin: '0 16px 12px', fontSize: '0.78rem', color: theme.colors.textSecondary }}>{ALCANCE_TEXTO[contexto.alcance]}</p>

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
            ) : data.map((f, i) => (
              <tr key={f.folio_id ?? `historico-${i}`}>
                <td style={{ ...td, fontFamily: 'monospace', fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {f.folio_generado}
                  {f.origen === 'historico' && <span style={{ ...chip('#E0E7FF', '#3730A3'), marginLeft: '8px' }}>Histórico</span>}
                </td>
                <td style={td}>{f.destinatario ?? '—'}</td>
                <td style={td}>{f.dependencia ?? '—'}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{fFecha(f)}</td>
                <td style={td}>
                  {f.generado_por ?? '—'}
                  {f.area && <div style={{ fontSize: '0.74rem', color: theme.colors.textSecondary }}>{f.area}{f.delegacion ? ` · ${f.delegacion}` : ''}</div>}
                </td>
              </tr>
            ))}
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
const filtro: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', color: theme.colors.textPrimary };
