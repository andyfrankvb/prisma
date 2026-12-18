/**
 * Component: PanelCuraduria
 * File: src/frontend/components/visor/PanelCuraduria.tsx
 *
 * Dictamen de qué versión de digitalización es la válida para un documento de
 * Inscripciones.
 *
 * Muestra el dictamen vigente con su observación, quién lo hizo y la fecha y
 * hora, y el historial de dictámenes anteriores: corregir uno no borra quién
 * había dictaminado antes ni por qué.
 *
 * Solo quien tiene el permiso "Generar dictamen" (por persona, en
 * Administración → Módulos → Visor) ve el formulario, y solo en documentos de
 * Inscripciones. El servidor vuelve a validar las dos cosas.
 */
import React, { useEffect, useState } from 'react';
import { Icono } from '../Icono';
import { theme } from '../../theme';
import { getDictamen, getHistorialDictamen, guardarDictamen } from '../../services/visorApi';
import { etiquetaVersion } from './SelectorVersion';
import type {
  VersionDigitalizacion, VisorDictamenHistorial, VisorDictamenVersion, VisorImagenFoja,
} from '../../types';

interface Props {
  fojaId:              number | null;
  imagenesDisponibles: VisorImagenFoja[];
  /** La que se está viendo: se propone al generar el primer dictamen. */
  versionMostrada:     VersionDigitalizacion | null;
  /** Permiso por persona "Generar dictamen". */
  puedeDictaminar:     boolean;
  /** El documento es de Inscripciones (en Libros solo se consulta). */
  esInscripcion:       boolean;
  /** Avisa al visor para que la barra de versiones marque el nuevo dictamen. */
  onGuardado?:         (dictamen: VisorDictamenVersion) => void;
}

/** "17 de diciembre de 2026, 11:42": fecha y hora en la zona de quien consulta. */
function fechaHora(valor: string): string {
  return new Date(valor).toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });
}

export const PanelCuraduria: React.FC<Props> = ({
  fojaId, imagenesDisponibles, versionMostrada, puedeDictaminar, esInscripcion, onGuardado,
}) => {
  const [dictamen, setDictamen] = useState<VisorDictamenVersion | null>(null);
  const [historial, setHistorial] = useState<VisorDictamenHistorial[]>([]);
  const [verHistorial, setVerHistorial] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState(false);
  const [editando, setEditando] = useState(false);
  const [version, setVersion] = useState<VersionDigitalizacion>('');
  const [observacion, setObservacion] = useState('');

  useEffect(() => {
    if (!fojaId) { setDictamen(null); setHistorial([]); return; }
    let vigente = true;
    setCargando(true); setError(null); setExito(false); setEditando(false); setVerHistorial(false);
    Promise.all([getDictamen(fojaId), getHistorialDictamen(fojaId)])
      .then(([d, h]) => {
        if (!vigente) return;
        setDictamen(d);
        setHistorial(h);
        setObservacion('');
      })
      .catch((e) => { if (vigente) setError(e instanceof Error ? e.message : 'Error'); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [fojaId]);

  const nombreVersion = (v: VersionDigitalizacion): string => {
    const img = imagenesDisponibles.find((i) => i.version === v);
    return img ? etiquetaVersion(img) : v;
  };

  const abrirFormulario = () => {
    const propuesta = dictamen?.version_seleccionada
      ?? (versionMostrada && imagenesDisponibles.some((i) => i.version === versionMostrada) ? versionMostrada : null)
      ?? imagenesDisponibles[0]?.version
      ?? '';
    setVersion(propuesta);
    setObservacion('');
    setError(null);
    setEditando(true);
  };

  const guardar = async () => {
    if (!fojaId || !version) return;
    if (!observacion.trim()) { setError('La observación es obligatoria.'); return; }
    setGuardando(true); setError(null); setExito(false);
    try {
      const data = await guardarDictamen(fojaId, { version_seleccionada: version, justificacion_juridica: observacion.trim() });
      setDictamen(data);
      setHistorial(await getHistorialDictamen(fojaId));
      setEditando(false);
      setExito(true);
      onGuardado?.(data);
      setTimeout(() => setExito(false), 3000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error al guardar el dictamen.');
    } finally { setGuardando(false); }
  };

  if (!fojaId) {
    return <p style={textoSuave}>Selecciona un documento para ver su dictamen.</p>;
  }
  if (cargando) {
    return <p style={textoSuave}>Cargando…</p>;
  }

  const anteriores = dictamen ? historial.filter((h) => h.fecha_dictamen !== dictamen.fecha_dictamen || h.version_seleccionada !== dictamen.version_seleccionada) : historial;
  const puedeEditar = puedeDictaminar && esInscripcion && imagenesDisponibles.length > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Dictamen vigente */}
      {dictamen ? (
        <div style={tarjeta}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: theme.colors.primary, fontWeight: theme.font.bold, fontSize: '0.8rem' }}>
            <Icono nombre="balanza" size={14} color={theme.colors.primary} />
            {nombreVersion(dictamen.version_seleccionada)}
          </div>
          <Fila etiqueta="Observación" valor={dictamen.justificacion_juridica} />
          <Fila etiqueta="Dictaminó" valor={dictamen.usuario_nombre ?? '—'} />
          <Fila etiqueta="Fecha y hora" valor={fechaHora(dictamen.fecha_dictamen)} />
        </div>
      ) : (
        <p style={textoSuave}>Este documento todavía no tiene dictamen.</p>
      )}

      {exito && <p style={{ fontSize: '0.72rem', color: theme.colors.alert.green, margin: 0 }}>Dictamen guardado.</p>}

      {/* Formulario */}
      {puedeEditar && !editando && (
        <button onClick={abrirFormulario} style={botonPrimario}>
          <Icono nombre="balanza" inline size={14} />{dictamen ? 'Corregir dictamen' : 'Generar dictamen'}
        </button>
      )}

      {puedeEditar && editando && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <label style={etiquetaCampo}>
            Versión válida
            <select value={version} onChange={(e) => setVersion(e.target.value)} style={campo}>
              {imagenesDisponibles.map((img) => (
                <option key={img.version} value={img.version}>{etiquetaVersion(img)}</option>
              ))}
            </select>
          </label>
          <label style={etiquetaCampo}>
            Observación
            <textarea
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
              rows={4}
              maxLength={4000}
              placeholder="Por qué esta versión es la válida…"
              style={{ ...campo, resize: 'vertical' }}
            />
          </label>
          <p style={{ ...textoSuave, margin: 0 }}>
            Se registrará tu nombre y la fecha y hora.
          </p>
          {error && <p style={{ fontSize: '0.72rem', color: theme.colors.alert.red, margin: 0 }}>{error}</p>}
          <div style={{ display: 'flex', gap: '8px' }}>
            <button onClick={guardar} disabled={guardando || !observacion.trim() || !version} style={{ ...botonPrimario, flex: 1, opacity: guardando || !observacion.trim() ? 0.6 : 1 }}>
              {guardando ? 'Guardando…' : 'Guardar dictamen'}
            </button>
            <button onClick={() => { setEditando(false); setError(null); }} disabled={guardando} style={botonSecundario}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {!editando && error && <p style={{ fontSize: '0.72rem', color: theme.colors.alert.red, margin: 0 }}>{error}</p>}

      {puedeDictaminar && !esInscripcion && (
        <p style={textoSuave}>El dictamen se genera desde la búsqueda de Inscripciones.</p>
      )}

      {/* Historial */}
      {anteriores.length > 0 && (
        <div>
          <button onClick={() => setVerHistorial((v) => !v)} style={botonEnlace}>
            {verHistorial ? 'Ocultar' : 'Ver'} dictámenes anteriores ({anteriores.length})
          </button>
          {verHistorial && (
            <ul style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {anteriores.map((h) => (
                <li key={h.id} style={{ ...tarjeta, background: theme.colors.background }}>
                  <div style={{ fontWeight: theme.font.bold, fontSize: '0.76rem', color: theme.colors.textPrimary }}>
                    {nombreVersion(h.version_seleccionada)}
                  </div>
                  <Fila etiqueta="Observación" valor={h.justificacion_juridica} />
                  <Fila etiqueta="Dictaminó" valor={h.usuario_nombre} />
                  <Fila etiqueta="Fecha y hora" valor={fechaHora(h.fecha_dictamen)} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

const textoSuave: React.CSSProperties = { fontSize: '0.76rem', color: theme.colors.textSecondary };

const tarjeta: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '6px', padding: '10px 12px',
  border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.sm, background: theme.colors.surface,
};

const etiquetaCampo: React.CSSProperties = {
  display: 'flex', flexDirection: 'column', gap: '4px',
  fontSize: '0.72rem', fontWeight: theme.font.bold, color: theme.colors.textSecondary,
};

const campo: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: theme.radius.sm,
  border: `1px solid ${theme.colors.border}`, fontSize: '0.82rem', fontFamily: theme.font.family,
  fontWeight: 400, color: theme.colors.textPrimary,
};

const botonPrimario: React.CSSProperties = {
  padding: '8px 14px', borderRadius: theme.radius.sm, border: 'none',
  background: theme.colors.primary, color: '#fff', fontWeight: 700, fontSize: '0.8rem',
  fontFamily: theme.font.family, cursor: 'pointer',
};

const botonSecundario: React.CSSProperties = {
  padding: '8px 14px', borderRadius: theme.radius.sm, border: `1px solid ${theme.colors.border}`,
  background: theme.colors.surface, color: theme.colors.textPrimary, fontWeight: 600, fontSize: '0.8rem',
  fontFamily: theme.font.family, cursor: 'pointer',
};

const botonEnlace: React.CSSProperties = {
  padding: 0, border: 'none', background: 'none', color: theme.colors.primary,
  fontWeight: 600, fontSize: '0.74rem', fontFamily: theme.font.family, cursor: 'pointer',
};

const Fila: React.FC<{ etiqueta: string; valor: string }> = ({ etiqueta, valor }) => (
  <div style={{ fontSize: '0.78rem' }}>
    <span style={{ color: theme.colors.textSecondary }}>{etiqueta}: </span>
    <span style={{ fontWeight: 600, color: theme.colors.textPrimary, whiteSpace: 'pre-wrap' }}>{valor}</span>
  </div>
);

export default PanelCuraduria;
