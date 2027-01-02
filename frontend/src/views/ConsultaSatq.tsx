/**
 * View: Consulta SATQ
 * File: frontend/src/views/ConsultaSatq.tsx
 *
 * El módulo "ConsulSATQ" de SID: con la referencia se sabe si la línea de pago está
 * pagada y si sigue libre, está bloqueada o ya se usó. Consulta en vivo a SATQ; no
 * guarda ni cambia nada. El estatus lo decide el servidor.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Icono } from '../components/Icono';
import type { NombreIcono } from '../components/Icono';
import { theme } from '../theme';
import { consultarLinea, consultarMovimientos } from '../services/consultaSatqApi';
import type { ConceptoLinea, EstatusLinea, LineaPago, MovimientoLinea } from '../services/consultaSatqApi';

interface Presentacion { titulo: string; corto: string; detalle: string; fondo: string; color: string; icono: NombreIcono }

const ESTATUS: Record<EstatusLinea, Presentacion> = {
  LIBRE:     { titulo: 'Pagada y libre', corto: 'Libre', detalle: 'No se ha usado en ningún trámite.', fondo: '#D1FAE5', color: '#065F46', icono: 'check' },
  PARCIAL:   { titulo: 'Pagada, usada en parte', corto: 'En parte', detalle: 'Todavía quedan unidades disponibles. Revisa cada concepto.', fondo: '#FEF3C7', color: '#92400E', icono: 'informacion' },
  BLOQUEADA: { titulo: 'Pagada y bloqueada', corto: 'Bloqueada', detalle: 'Está apartada por un trámite que todavía no la usa.', fondo: '#FEF3C7', color: '#92400E', icono: 'candado' },
  QUEMADA:   { titulo: 'Quemada', corto: 'Quemada', detalle: 'Está pagada, pero ya se usó por completo.', fondo: '#FEE2E2', color: '#991B1B', icono: 'tache' },
};
// Hay referencias ya cobradas que el servicio de SATQ no devuelve: no afirmar que no están pagadas.
const NO_ENCONTRADA: Presentacion = {
  titulo: 'SATQ no encontró la referencia', corto: '', detalle: 'Puede estar mal escrita, no estar pagada o no haberse reflejado todavía. Por sí solo no confirma que falte el pago.',
  fondo: '#EDE9E4', color: '#3D3935', icono: 'alerta',
};

const COLUMNAS = ['Concepto', 'Precio', 'Pagados', 'Disponibles', 'Bloqueados', 'Usados', 'Estatus', ''];

const mensajeDe = (e: unknown, defecto: string): string => e instanceof Error && e.message ? e.message : defecto;
const pesos = (n: number): string => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

/** SATQ manda la hora local sin zona: se acomoda el texto para no recorrerla. */
const fFecha = (iso: string | null, conHora = false): string => {
  const [, a, m, d, hora] = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}:\d{2}))?/.exec(iso ?? '') ?? [];
  if (!a) return iso ?? '—';
  return `${d}/${m}/${a}${conHora && hora ? ` ${hora}` : ''}`;
};

export const ConsultaSatq: React.FC = () => {
  const [referencia, setReferencia] = useState('');
  const [linea,      setLinea]      = useState<LineaPago | null>(null);
  const [cargando,   setCargando]   = useState(false);
  const [error,      setError]      = useState<string | null>(null);
  const consulta = useRef(0); // una respuesta vieja no debe pisar a la nueva
  const campoRef = useRef<HTMLInputElement>(null);

  const buscar = async (e: React.FormEvent) => {
    e.preventDefault();
    const turno = ++consulta.current;
    setCargando(true); setError(null); setLinea(null);
    try {
      const r = await consultarLinea(referencia);
      if (turno === consulta.current) setLinea(r);
    } catch (err) {
      if (turno === consulta.current) setError(mensajeDe(err, 'No se pudo consultar la referencia'));
    } finally {
      if (turno === consulta.current) setCargando(false);
    }
  };

  const limpiar = () => {
    consulta.current++;
    setReferencia(''); setLinea(null); setError(null); setCargando(false);
    campoRef.current?.focus();
  };

  return (
    <div style={{ padding: '20px', maxWidth: '1200px', margin: '0 auto', fontFamily: theme.font.family }}>
      <h1 style={titulo}><Icono nombre="buscar" size={22} color={theme.colors.primary} /> Consulta SATQ</h1>

      <form onSubmit={(e) => void buscar(e)} style={{ ...panel, padding: '16px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ flex: '1 1 280px' }}>
          <label htmlFor="satq-referencia" style={etiqueta}>Referencia de pago</label>
          <input
            id="satq-referencia"
            ref={campoRef}
            autoFocus
            inputMode="numeric"
            autoComplete="off"
            maxLength={40}
            value={referencia}
            onChange={(e) => setReferencia(e.target.value)}
            placeholder="Ej. 70010000000000000"
            style={campo}
          />
        </div>
        <button type="submit" disabled={cargando || !referencia.trim()} style={{ ...btnPrimario, opacity: cargando || !referencia.trim() ? 0.5 : 1 }}>
          <Icono nombre="buscar" size={16} /> {cargando ? 'Consultando…' : 'Consultar'}
        </button>
        <button type="button" onClick={limpiar} style={btnSecundario}>Limpiar</button>
      </form>

      {error && <div role="alert" style={avisoError}>{error}</div>}
      {linea && <Resultado key={linea.referencia} linea={linea} />}
    </div>
  );
};

const Resultado: React.FC<{ linea: LineaPago }> = ({ linea }) => {
  const e = linea.estatus ? ESTATUS[linea.estatus] : NO_ENCONTRADA;
  const [abierto, setAbierto] = useState<number | null>(null);
  const datos: [string, string][] = [
    ['Referencia', linea.referencia], ['Nombre', linea.nombre ?? '—'], ['RFC', linea.rfc ?? '—'],
    ['Fecha de pago', fFecha(linea.fecha_pago)], ['No. de operación', linea.no_operacion ?? '—'], ['Total pagado', pesos(linea.total)],
  ];

  return (
    <>
      <div role="status" style={{ ...panel, marginTop: '16px', padding: '16px', display: 'flex', gap: '12px', alignItems: 'center', background: e.fondo, color: e.color }}>
        <Icono nombre={e.icono} size={28} color={e.color} />
        <div>
          <div style={{ fontSize: '1.15rem', fontWeight: 900 }}>{e.titulo}</div>
          <div style={{ fontSize: '0.84rem' }}>{e.detalle}</div>
        </div>
      </div>

      {linea.encontrada && (
        <>
          <dl style={{ ...panel, margin: '16px 0 0', padding: '16px', display: 'grid', gap: '12px', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
            {datos.map(([nombre, valor]) => (
              <div key={nombre}>
                <dt style={etiqueta}>{nombre}</dt>
                <dd style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600, color: theme.colors.textPrimary, overflowWrap: 'anywhere' }}>{valor}</dd>
              </div>
            ))}
          </dl>

          <section style={{ ...panel, marginTop: '16px' }}>
            <h2 style={subtitulo}>Conceptos pagados ({linea.conceptos.length})</h2>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '860px' }}>
                <thead style={{ background: theme.colors.primaryDark }}>
                  <tr>{COLUMNAS.map((c, i) => <th key={c || 'acciones'} style={{ ...th, textAlign: i >= 1 && i <= 5 ? 'right' : 'left' }}>{c}</th>)}</tr>
                </thead>
                <tbody>
                  {linea.conceptos.map((c) => (
                    <FilaConcepto key={c.id} concepto={c} abierto={abierto === c.id} onAlternar={() => setAbierto(abierto === c.id ? null : c.id)} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
};

const FilaConcepto: React.FC<{ concepto: ConceptoLinea; abierto: boolean; onAlternar: () => void }> = ({ concepto: c, abierto, onAlternar }) => {
  const e = ESTATUS[c.estatus];
  return (
    <>
      <tr>
        <td style={td}>{c.concepto}</td>
        {[pesos(c.precio_unitario), c.pagados, c.disponibles, c.bloqueados, c.usados].map((v, i) => <td key={i} style={tdNumero}>{v}</td>)}
        <td style={td}><span style={{ ...chip, background: e.fondo, color: e.color }}>{e.corto}</span></td>
        <td style={{ ...td, textAlign: 'right' }}>
          <button onClick={onAlternar} aria-expanded={abierto} style={{ ...btnSecundario, padding: '5px 10px', fontSize: '0.76rem' }}>
            <Icono nombre="historial" size={14} /> {abierto ? 'Ocultar' : 'Movimientos'}
          </button>
        </td>
      </tr>
      {abierto && <tr><td colSpan={COLUMNAS.length} style={{ ...td, background: theme.colors.background }}><Movimientos conceptoId={c.id} /></td></tr>}
    </>
  );
};

const Movimientos: React.FC<{ conceptoId: number }> = ({ conceptoId }) => {
  const [filas, setFilas] = useState<MovimientoLinea[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    consultarMovimientos(conceptoId)
      .then((r) => { if (vigente) setFilas(r); })
      .catch((e) => { if (vigente) setError(mensajeDe(e, 'No se pudieron consultar los movimientos')); });
    return () => { vigente = false; };
  }, [conceptoId]);

  if (error) return <div role="alert" style={{ ...avisoError, marginTop: 0 }}>{error}</div>;
  if (!filas) return <p style={muted}>Consultando movimientos…</p>;
  if (filas.length === 0) return <p style={muted}>Este concepto no tiene movimientos: no se ha bloqueado ni usado.</p>;
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: '10px' }}>
      {filas.map((m) => (
        <li key={m.id} style={{ fontSize: '0.84rem', overflowWrap: 'anywhere' }}>
          <strong>{m.movimiento}</strong> de {m.cantidad} {m.cantidad === 1 ? 'unidad' : 'unidades'} · {fFecha(m.fecha, true)}
          {m.realizado_por && <> · por {m.realizado_por}</>}
          <div style={{ fontSize: '0.75rem', color: theme.colors.textSecondary }}>
            {[m.folio && `Folio ${m.folio}`, m.tramite && `Trámite ${m.tramite}`, m.cuenta && `Cuenta ${m.cuenta}`].filter(Boolean).join(' · ')}
          </div>
        </li>
      ))}
    </ul>
  );
};

// ── estilos (mismo patrón que FoliosOficios.tsx) ─────────────────────────────

const titulo: React.CSSProperties = {
  margin: '0 0 16px', fontSize: '1.3rem', fontWeight: 900, color: theme.colors.primaryDark,
  display: 'flex', alignItems: 'center', gap: '8px',
};
const subtitulo: React.CSSProperties = { margin: 0, padding: '14px 16px', fontSize: '0.95rem', fontWeight: 800, color: theme.colors.primaryDark };
const panel: React.CSSProperties = {
  background: theme.colors.surface, borderRadius: theme.radius.lg,
  boxShadow: theme.shadow.md, border: `1px solid ${theme.colors.border}`, overflow: 'hidden',
};
const etiqueta: React.CSSProperties = { display: 'block', fontSize: '0.74rem', fontWeight: 700, color: theme.colors.textSecondary, marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.04em' };
const campo: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.sm,
  fontSize: '1rem', fontFamily: theme.font.family, color: theme.colors.textPrimary, background: theme.colors.surface,
};
const btnPrimario: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '11px 18px', cursor: 'pointer',
  borderRadius: theme.radius.sm, border: `1px solid ${theme.colors.primary}`, background: theme.colors.primary,
  color: theme.colors.white, fontWeight: 700, fontSize: '0.88rem', fontFamily: theme.font.family,
};
const btnSecundario: React.CSSProperties = { ...btnPrimario, background: theme.colors.surface, color: theme.colors.primary, whiteSpace: 'nowrap' };
const avisoError: React.CSSProperties = { marginTop: '16px', padding: '10px 14px', borderRadius: '8px', fontSize: '0.84rem', background: '#FEE2E2', color: '#991B1B' };
const th: React.CSSProperties = {
  padding: '10px 14px', fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.04em',
  textTransform: 'uppercase', color: theme.colors.white, whiteSpace: 'nowrap',
};
const td: React.CSSProperties = {
  padding: '10px 14px', fontSize: '0.85rem', color: theme.colors.textPrimary,
  borderBottom: `1px solid ${theme.colors.border}`, verticalAlign: 'top',
};
const tdNumero: React.CSSProperties = { ...td, textAlign: 'right', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' };
const muted: React.CSSProperties = { margin: 0, fontSize: '0.84rem', color: theme.colors.textSecondary, fontStyle: 'italic' };
const chip: React.CSSProperties = { fontSize: '0.72rem', fontWeight: 700, padding: '3px 10px', borderRadius: '10px', whiteSpace: 'nowrap' };
