/**
 * Component: TablaInscripciones
 * File: src/frontend/components/visor/TablaInscripciones.tsx
 *
 * Port fiel de la tabla "Inscripciones Disponibles" de
 * libros-lista.component.html (SID): clic selecciona, doble clic abre
 * directo el visor.
 */
import React from 'react';
import { Icono } from '../Icono';
import { theme } from '../../theme';
import * as s from './estilosSid';
import type { VisorDigitalizacionDeInscripcion, VisorInscripcionConTomo } from '../../types';
import { etiquetaInscripcion, textoDictamen } from './etiquetas';

/**
 * Lo que reportó quien digitalizó, por proyecto. En un documento es su
 * observación; en un dictamen sin archivo, el estatus y su motivo.
 */
function observacionDe(d: VisorDigitalizacionDeInscripcion): string {
  return d.sin_archivo ? textoDictamen(d.estatus, d.observaciones) : (d.observaciones ?? '').trim();
}

interface Props {
  inscripciones: VisorInscripcionConTomo[];
  seleccionada:  VisorInscripcionConTomo | null;
  cargando:      boolean;
  onSeleccionar: (insc: VisorInscripcionConTomo) => void;
  onAbrir:       (insc: VisorInscripcionConTomo) => void;
}

export const TablaInscripciones: React.FC<Props> = ({ inscripciones, seleccionada, cargando, onSeleccionar, onAbrir }) => (
  <div style={s.card}>
    <div style={s.cardBody}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: theme.colors.primaryDark, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Icono nombre="documento" size={18} color={theme.colors.primary} />Inscripciones Disponibles
        </h2>
        <span style={s.badge(`${theme.colors.primary}18`, theme.colors.primary)}>{inscripciones.length}</span>
      </div>

      <div style={s.tablaWrap}>
        <table style={s.tabla}>
          <thead>
            <tr>
              <th style={s.th}>Sección</th>
              <th style={s.th}>Tomo</th>
              <th style={s.th}>Vol.</th>
              <th style={s.th}>Inscripción</th>
              <th style={s.th}>Archivo</th>
              <th style={s.th}>Digitalizaciones</th>
              <th style={s.th}>Observaciones</th>
            </tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr><td style={s.td} colSpan={7}>Consultando inscripciones…</td></tr>
            ) : inscripciones.length === 0 ? (
              <tr><td style={{ ...s.td, textAlign: 'center', color: theme.colors.textSecondary }} colSpan={7}>
                Realiza una búsqueda para mostrar inscripciones disponibles.
              </td></tr>
            ) : inscripciones.map((insc) => (
              <tr
                key={insc.id}
                style={s.filaClicable(seleccionada?.id === insc.id)}
                onClick={() => onSeleccionar(insc)}
                onDoubleClick={() => onAbrir(insc)}
              >
                <td style={s.td}>{insc.seccion_numero}</td>
                <td style={{ ...s.td, fontWeight: 700 }}>{insc.numero_romano}</td>
                <td style={s.td}>{insc.volumen ?? '—'}</td>
                <td style={s.td}>
                  <span style={s.badge(theme.colors.background, theme.colors.textSecondary)}>
                    {etiquetaInscripcion(insc)}
                  </span>
                </td>
                <td style={{ ...s.td, maxWidth: '220px' }} title={insc.asignacion}>
                  {!insc.foja_id && <Icono nombre="alerta" inline size={11} color={theme.colors.alert.yellow} />}
                  {insc.asignacion}
                </td>
                {/* De qué digitalizaciones hay documento (o dictamen sin archivo). */}
                <td style={{ ...s.td, maxWidth: '240px' }}>
                  {(insc.digitalizaciones ?? []).length === 0 ? (
                    <span style={{ color: theme.colors.textSecondary }}>sin documento</span>
                  ) : (
                    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {(insc.digitalizaciones ?? []).map((d) => d.sin_archivo ? (
                        /*
                          Dictamen sin archivo: el proveedor dijo por qué no hay
                          documento de esta digitalización. En ámbar, para que no
                          se confunda con un documento que se puede abrir.
                        */
                        <span
                          key={`${d.clave}-sin-archivo`}
                          style={s.badge(`${theme.colors.alert.yellow}22`, theme.colors.alert.yellow)}
                          title="Esta digitalización no tiene archivo de esta inscripción"
                        >
                          <Icono nombre="alerta" inline size={10} color={theme.colors.alert.yellow} />
                          {d.nombre} · sin archivo
                        </span>
                      ) : (
                        <span key={d.clave} style={s.badge(theme.colors.background, theme.colors.textSecondary)}>
                          {d.nombre}
                        </span>
                      ))}
                    </span>
                  )}
                </td>
                {/*
                  Lo que reportó quien digitalizó, aparte y marcado con su
                  digitalización. Va en el listado y no solo al abrir: una
                  observación como "faltó actualizar las anotaciones marginales
                  de la foja 2" dice que el archivo no refleja el libro físico,
                  y eso hay que verlo antes de elegir cuál consultar.
                */}
                <td style={{ ...s.td, minWidth: '260px', maxWidth: '380px', whiteSpace: 'normal' }}>
                  {(insc.digitalizaciones ?? []).filter((d) => observacionDe(d)).length === 0 ? (
                    <span style={{ color: theme.colors.textSecondary }}>—</span>
                  ) : (insc.digitalizaciones ?? []).filter((d) => observacionDe(d)).map((d) => {
                    const texto = observacionDe(d);
                    return (
                      <div
                        key={`${d.clave}-${d.sin_archivo ? 'sin-archivo' : 'obs'}`}
                        style={{ marginBottom: '3px', fontSize: '0.74rem', color: d.sin_archivo ? theme.colors.textPrimary : theme.colors.textSecondary }}
                        title={texto}
                      >
                        <strong style={{ color: theme.colors.primaryDark }}>{d.nombre}:</strong>{' '}
                        {texto.length > 110 ? `${texto.slice(0, 110)}…` : texto}
                      </div>
                    );
                  })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  </div>
);

export default TablaInscripciones;
