/**
 * Component: SelectorVersion
 * File: src/frontend/components/visor/SelectorVersion.tsx
 *
 * Barra de versiones de digitalización dentro del visor: un botón por campaña
 * que tiene el documento ("Proyecto 2009", "PEMR 2023", "PEMR 2025").
 * Un clic cambia el documento que se ve, sin cerrar el visor ni volver a
 * buscar.
 *
 * Marca tres cosas:
 *   - cuál se está viendo (la que entregó el servidor, no la que se pidió:
 *     sin elegir, el servidor decide entre el dictamen y la más reciente);
 *   - cuál dictaminó Jurídico como válida;
 *   - lo que reportó el proveedor de cada una ("fondo negro"…), si la persona
 *     tiene permiso de verlo: el servidor ya lo quita si no.
 *
 * Con una sola versión se muestra igual, sin poder cambiar: así siempre se sabe
 * de qué proyecto viene lo que se está viendo.
 *
 * El nombre de cada campaña viaja con la imagen (`campania_nombre`): las
 * campañas viven en la base, no aquí.
 */
import React from 'react';
import { Icono } from '../Icono';
import { theme } from '../../theme';
import { textoDictamen } from './etiquetas';
import type { VersionDigitalizacion, VisorImagenFoja, VisorDictamenVersion } from '../../types';

/** Nombre de la campaña; el año solo si el nombre no lo trae ya ("Digitalización 2023"). */
export function etiquetaVersion(img: Pick<VisorImagenFoja, 'version' | 'campania_nombre' | 'campania_anio'>): string {
  if (!img.campania_nombre) return img.version;
  const anio = img.campania_anio ? String(img.campania_anio) : '';
  return anio && !img.campania_nombre.includes(anio) ? `${img.campania_nombre} (${anio})` : img.campania_nombre;
}

interface Props {
  imagenesDisponibles: VisorImagenFoja[];
  dictamen:            VisorDictamenVersion | null;
  /** La que se está viendo. */
  versionMostrada:     VersionDigitalizacion | null;
  onCambiar:           (version: VersionDigitalizacion) => void;
  /** Mientras carga un documento no se cambia de versión. */
  deshabilitado?:      boolean;
  /**
   * En un panel angosto: sin la etiqueta "Versiones" (la pone el panel) y la
   * observación del proveedor debajo de los botones, completa.
   */
  apilado?:            boolean;
  /**
   * No dibujar la observación aquí: quien usa el selector la pone en otra
   * zona (en el visor, abajo, con lo jurídico) con `ObservacionVersion`.
   */
  sinObservacion?:     boolean;
}

export const SelectorVersion: React.FC<Props> = ({
  imagenesDisponibles, dictamen, versionMostrada, onCambiar, deshabilitado, apilado, sinObservacion,
}) => {
  if (imagenesDisponibles.length === 0) return null;
  const unica = imagenesDisponibles.length === 1;

  return (
    <div style={{ display: 'flex', flexDirection: apilado ? 'column' : 'row', alignItems: apilado ? 'stretch' : 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 }}>
      {!apilado && <span style={{ fontSize: '0.7rem', fontWeight: theme.font.bold, textTransform: 'uppercase', color: theme.colors.textSecondary }}>
        {unica ? 'Versión' : 'Versiones'}
      </span>}
      <div role="group" aria-label="Versión de digitalización" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {imagenesDisponibles.map((img) => {
          const activa = img.version === versionMostrada;
          const dictaminada = dictamen?.version_seleccionada === img.version;
          const nota = textoDictamen(img.estatus, img.observaciones);
          const titulo = [
            activa ? 'Es la que se está viendo' : `Ver la de ${etiquetaVersion(img)}`,
            dictaminada ? 'Dictaminada por Jurídico como válida' : '',
            nota ? `Observación: ${nota}` : '',
          ].filter(Boolean).join(' · ');
          return (
            <button
              key={img.version}
              type="button"
              aria-pressed={activa}
              title={titulo}
              disabled={unica || deshabilitado || activa}
              onClick={() => onCambiar(img.version)}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '5px',
                padding: '5px 12px', borderRadius: '999px',
                fontFamily: theme.font.family, fontSize: '0.75rem', fontWeight: theme.font.bold,
                border: `1px solid ${activa ? theme.colors.primary : theme.colors.border}`,
                background: activa ? theme.colors.primary : theme.colors.surface,
                color: activa ? theme.colors.white : theme.colors.textPrimary,
                cursor: unica || activa ? 'default' : deshabilitado ? 'wait' : 'pointer',
                opacity: deshabilitado && !activa ? 0.6 : 1,
              }}
            >
              {etiquetaVersion(img)}
              {dictaminada && <Icono nombre="balanza" size={12} color={activa ? theme.colors.white : theme.colors.gold} />}
              {nota && !activa && <span style={{ width: 6, height: 6, borderRadius: '50%', background: theme.colors.gold }} />}
            </button>
          );
        })}
      </div>
      {!sinObservacion && <ObservacionVersion imagenesDisponibles={imagenesDisponibles} versionMostrada={versionMostrada} apilado={apilado} />}
    </div>
  );
};

/**
 * Lo que se reportó de la versión que se ve, como aviso. Va como aviso
 * (ámbar, con título y texto fuerte) y no como nota gris: dice que el archivo
 * tiene un defecto ("fondo negro", "pág. 4 inclinada") y hay que notarlo
 * antes de leer el documento. Sin observación, no dibuja nada.
 */
export const ObservacionVersion: React.FC<Pick<Props, 'imagenesDisponibles' | 'versionMostrada' | 'apilado'>> = ({
  imagenesDisponibles, versionMostrada, apilado,
}) => {
  const mostrada = imagenesDisponibles.find((i) => i.version === versionMostrada);
  const reporte = mostrada ? textoDictamen(mostrada.estatus, mostrada.observaciones) : '';
  if (!reporte || !mostrada) return null;
  // Nota al margen, no alerta: fondo cálido de PRISMA, sin amarillo ni triángulo.
  return (
    <div
      role="note"
      title="Observación registrada en esta digitalización"
      style={{
        display: 'flex', gap: '10px', alignItems: 'flex-start', minWidth: 0,
        padding: apilado ? '10px 12px' : '4px 10px',
        background: theme.colors.background,
        borderRadius: theme.radius.md,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          flexShrink: 0, width: 26, height: 26, borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: theme.colors.surface, boxShadow: theme.shadow.sm,
        }}
      >
        <Icono nombre="comentario" size={13} color={theme.colors.primary} />
      </span>
      <div style={{ minWidth: 0, lineHeight: 1.45, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: 2 }}>
          <span style={{ fontSize: '0.66rem', fontWeight: theme.font.bold, textTransform: 'uppercase', letterSpacing: '0.06em', color: theme.colors.primary }}>
            Observación
          </span>
          {/* Sin el nombre de la versión: ya se ve en el selector de arriba. */}
        </div>
        <div
          style={apilado
            ? { fontSize: '0.8rem', fontWeight: theme.font.medium, color: theme.colors.textPrimary }
            : { fontSize: '0.75rem', fontWeight: theme.font.medium, color: theme.colors.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
        >
          {reporte}
        </div>
      </div>
    </div>
  );
};

export default SelectorVersion;
