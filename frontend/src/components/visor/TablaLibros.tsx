/**
 * Component: TablaLibros
 * File: src/frontend/components/visor/TablaLibros.tsx
 *
 * Panel de contenido de la pestaña "Libros" — port fiel de la tabla
 * "Libros Disponibles" de libros-lista.component.html (SID). El volumen va
 * junto al tomo ("LXVI vol. 2/2"). Las columnas Estatus/Observaciones de SID
 * no tienen equivalente en el esquema de PRISMA (no se migraron de VISAR); se
 * muestran las que sí — Sección, Tomo, Cajón, Fojas y Inscripciones.
 */
import React from 'react';
import { Icono } from '../Icono';
import { theme } from '../../theme';
import * as s from './estilosSid';
import type { VisorLibroResumen } from '../../types';
import { textoDictamen } from './etiquetas';

interface Props {
  libros:    VisorLibroResumen[];
  seleccionado: VisorLibroResumen | null;
  cargando:  boolean;
  onSeleccionar: (libro: VisorLibroResumen) => void;
}

/** `1_2` → "vol. 1/2"; cualquier otro formato se muestra tal cual. */
function etiquetaVolumen(volumen: string): string {
  const v = volumen.trim();
  if (!v) return '';
  const m = /^0*(\d+)_0*(\d+)$/.exec(v);
  return m ? `vol. ${m[1]}/${m[2]}` : `vol. ${v}`;
}

export const TablaLibros: React.FC<Props> = ({ libros, seleccionado, cargando, onSeleccionar }) => (
  <div style={s.card}>
    <div style={s.cardBody}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
        <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: theme.colors.primaryDark, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Icono nombre="documento" size={18} color={theme.colors.primary} />Libros Disponibles
        </h2>
        <span style={s.badge(`${theme.colors.primary}18`, theme.colors.primary)}>{libros.length}</span>
      </div>

      <div style={s.tablaWrap}>
        <table style={s.tabla}>
          <thead>
            <tr>
              <th style={s.th}>Sección</th>
              <th style={s.th}>Tomo</th>
              <th style={s.th}>Cajón</th>
              <th style={s.th}>Fojas</th>
              <th style={s.th}>Inscripciones</th>
              <th style={s.th}>Digitalizaciones</th>
            </tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr><td style={s.td} colSpan={6}>Cargando…</td></tr>
            ) : libros.length === 0 ? (
              <tr><td style={{ ...s.td, textAlign: 'center', color: theme.colors.textSecondary }} colSpan={6}>
                Busca una oficina para ver sus libros disponibles.
              </td></tr>
            ) : libros.map((libro) => (
              <tr key={libro.id} style={s.filaClicable(seleccionado?.id === libro.id)} onClick={() => onSeleccionar(libro)}>
                <td style={s.td}>{libro.seccion_nombre}</td>
                <td style={{ ...s.td, fontWeight: 700 }}>
                  {libro.numero_romano}
                  {/* Un tomo puede tener varios volúmenes: sin esto salían renglones idénticos. */}
                  {etiquetaVolumen(libro.volumen) && (
                    <span style={{ marginLeft: '6px', fontWeight: 400, fontSize: '0.74rem', color: theme.colors.textSecondary }}>
                      {etiquetaVolumen(libro.volumen)}
                    </span>
                  )}
                </td>
                <td style={s.td}>{libro.cajon ?? '—'}</td>
                <td style={s.td}>
                  {libro.total_fojas > 0 ? `${libro.foja_inicial} – ${libro.foja_final} (${libro.total_fojas})` : '—'}
                </td>
                <td style={s.td}>
                  <span style={s.badge(theme.colors.background, theme.colors.textSecondary)}>{libro.total_inscripciones}</span>
                </td>
                {/*
                  De qué campañas tiene documentos este tomo, antes de abrirlo.
                  Importa porque ninguna contiene a la otra: hay documentos que
                  solo están en la digitalización vieja y otros solo en la nueva.
                */}
                <td style={s.td}>
                  {(libro.notas_sin_archivo ?? []).map((n) => (
                    /* El proveedor comentó el tomo pero no entregó páginas. */
                    <div key={`${n.clave}-sin-archivo`} style={{ marginBottom: '4px' }}>
                      <span
                        style={s.badge(`${theme.colors.alert.yellow}22`, theme.colors.alert.yellow)}
                        title="Esta digitalización no tiene páginas de este tomo"
                      >
                        <Icono nombre="alerta" inline size={10} color={theme.colors.alert.yellow} />
                        {n.nombre} · sin archivo
                      </span>
                      {textoDictamen(n.estatus, n.observaciones) && (
                        <span style={{ marginLeft: '6px', fontSize: '0.74rem', color: theme.colors.textPrimary }}>
                          {textoDictamen(n.estatus, n.observaciones)}
                        </span>
                      )}
                    </div>
                  ))}
                  {(libro.campanias ?? []).length === 0 ? ((libro.notas_sin_archivo ?? []).length ? null : '—') : (
                    <span style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                      {(libro.campanias ?? []).map((c) => (
                        <span
                          key={c.clave}
                          title={`${c.documentos} documento${c.documentos === 1 ? '' : 's'} de ${c.nombre}`}
                          style={s.badge(theme.colors.background, theme.colors.textSecondary)}
                        >
                          {c.nombre} · {c.documentos}
                        </span>
                      ))}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  </div>
);

export default TablaLibros;
