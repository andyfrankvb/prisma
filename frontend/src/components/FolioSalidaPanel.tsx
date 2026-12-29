/**
 * FolioSalidaPanel — el número del oficio de RESPUESTA, dentro del expediente.
 *
 * No es el folio de ENTRADA que se ve en «Datos del oficio». Se genera y se
 * guarda en SID, con el mismo consecutivo que el módulo Folios de Oficios, y no
 * se puede cancelar: por eso los datos se revisan antes de generarlo.
 *
 * Se propone responder a quien envió el oficio, pero se puede corregir. Quién
 * puede generar lo decide el servidor.
 */
import React, { useEffect, useState } from 'react';
import { theme }      from '../theme';
import { useDialogo } from '../context/DialogoContext';
import { generarFolioSalida, getFolioSalida } from '../api';
import type { EstadoFolioSalida, Oficio } from '../types';

const MAX_TEXTO = 255;

const fFecha = (iso: string) => new Date(iso).toLocaleDateString('es-MX', {
  day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Cancun',
});

const mensajeDe = (e: unknown, alterno: string) => (e instanceof Error && e.message ? e.message : alterno);

const nota: React.CSSProperties = { margin: '6px 0 0', fontSize: '0.78rem', color: theme.colors.textSecondary };

export const FolioSalidaPanel: React.FC<{ oficio: Pick<Oficio, 'id' | 'remitente' | 'dependencia_origen'> }> = ({ oficio }) => {
  const [estado,  setEstado]  = useState<EstadoFolioSalida | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [destinatario, setDestinatario] = useState('');
  const [dependencia,  setDependencia]  = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogo = useDialogo();

  useEffect(() => {
    let vigente = true;
    getFolioSalida(oficio.id)
      .then((r) => { if (vigente) setEstado(r); })
      .catch((e: unknown) => { if (vigente) setError(mensajeDe(e, 'No se pudo cargar el folio de salida')); });
    return () => { vigente = false; };
  }, [oficio.id]);

  // Sin folio y sin que le toque generarlo, el panel no aporta nada.
  if (!error && (!estado || (!estado.data && !estado.autorizado))) return null;

  const folio = estado?.data ?? null;

  const abrir = () => {
    setDestinatario((oficio.remitente ?? '').toUpperCase().slice(0, MAX_TEXTO));
    setDependencia((oficio.dependencia_origen ?? '').toUpperCase().slice(0, MAX_TEXTO));
    setError(null);
    setAbierto(true);
  };

  const generar = async (e: React.FormEvent) => {
    e.preventDefault();
    const datos = { destinatario: destinatario.trim(), dependencia: dependencia.trim() };
    const sigue = await dialogo.confirmar({
      titulo:    'Generar folio de salida',
      mensaje:   `Se generará un número oficial para ${datos.destinatario}, ${datos.dependencia}. No se puede cancelar ni corregir después.`,
      confirmar: 'Generar',
    });
    if (!sigue) return;

    setGuardando(true); setError(null);
    try {
      const { data } = await generarFolioSalida(oficio.id, datos);
      setEstado((previo) => previo && { ...previo, data, puede_generar: false });
      setAbierto(false);
    } catch (err: unknown) {
      setError(mensajeDe(err, 'No se pudo generar el folio'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div style={{
      border: `1px solid ${folio ? theme.colors.alert.green : theme.colors.border}`,
      backgroundColor: theme.colors.surface,
      borderRadius: '8px', padding: '14px', marginBottom: '14px',
    }}>
      <span style={{ display: 'block', fontSize: '0.75rem', fontWeight: 700, color: theme.colors.textSecondary, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        Folio de salida
      </span>

      {folio && (
        <div style={{ marginTop: '6px' }}>
          <span style={{ fontSize: '0.92rem', fontWeight: 700, color: theme.colors.textPrimary, fontFamily: 'monospace', overflowWrap: 'anywhere' }}>
            {folio.folio_generado}
          </span>
          {folio.fecha_hora && (
            <p style={{ ...nota, margin: '4px 0 0' }}>
              Generado por {folio.generado_por ?? '—'} el {fFecha(folio.fecha_hora)}
            </p>
          )}
          {folio.destinatario && (
            <p style={{ ...nota, margin: '2px 0 0' }}>Dirigido a {folio.destinatario}, {folio.dependencia ?? '—'}</p>
          )}
        </div>
      )}

      {estado && !folio && !abierto && (
        <p style={nota}>{estado.motivo_bloqueo ?? 'Este oficio todavía no tiene folio de salida.'}</p>
      )}

      {estado?.puede_generar && !folio && !abierto && (
        <Boton type="button" onClick={abrir} style={{ marginTop: '12px' }}>Generar folio</Boton>
      )}

      {abierto && !folio && (
        <form onSubmit={generar} style={{ display: 'grid', gap: '10px', marginTop: '10px' }}>
          <Campo etiqueta="Destinatario" valor={destinatario} onCambio={setDestinatario} disabled={guardando} />
          <Campo etiqueta="Dependencia" valor={dependencia} onCambio={setDependencia} disabled={guardando} />
          <p style={{ ...nota, margin: 0 }}>
            Revisa a quién va dirigida la respuesta. El folio saldrá como {estado?.ejemplo}.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <Boton type="submit" primario disabled={guardando || !destinatario.trim() || !dependencia.trim()}>
              {guardando ? 'Generando…' : 'Generar folio'}
            </Boton>
            <Boton type="button" disabled={guardando} onClick={() => setAbierto(false)}>Cancelar</Boton>
          </div>
        </form>
      )}

      {error && <p role="alert" style={{ margin: '8px 0 0', fontSize: '0.74rem', color: theme.colors.alert.red }}>{error}</p>}
    </div>
  );
};

const Campo: React.FC<{ etiqueta: string; valor: string; onCambio: (v: string) => void; disabled: boolean }> =
  ({ etiqueta, valor, onCambio, disabled }) => (
    <label style={{ display: 'grid', gap: '4px', fontSize: '0.74rem', fontWeight: 700, color: theme.colors.textSecondary }}>
      {etiqueta}
      <input
        value={valor}
        maxLength={MAX_TEXTO}
        disabled={disabled}
        onChange={(e) => onCambio(e.target.value.toUpperCase())}
        style={{
          padding: '8px 10px', fontSize: '0.82rem', fontFamily: theme.font.family, color: theme.colors.textPrimary,
          border: `1px solid ${theme.colors.border}`, borderRadius: theme.radius.sm, width: '100%', boxSizing: 'border-box',
        }}
      />
    </label>
  );

const Boton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { primario?: boolean }> =
  ({ primario, disabled, style, children, ...resto }) => (
    <button
      {...resto}
      disabled={disabled}
      style={{
        padding: '7px 14px', fontSize: '0.78rem', fontWeight: 700, borderRadius: theme.radius.sm,
        cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: theme.font.family,
        border: `1px solid ${theme.colors.primary}`,
        backgroundColor: primario ? theme.colors.primary : '#fff',
        color: primario ? '#fff' : theme.colors.primary, opacity: disabled ? 0.6 : 1, ...style,
      }}
    >
      {children}
    </button>
  );
