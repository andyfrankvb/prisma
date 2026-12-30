/**
 * Component: OpcionesPermiso
 * File: frontend/src/components/OpcionesPermiso.tsx
 *
 * Permiso de una persona con varias opciones, en Administración → Módulos.
 * La primera opción lo deja sin definir (`null`).
 */
import React from 'react';
import { theme } from '../theme';

interface Props<T extends string | boolean> {
  titulo:      string;
  descripcion: string;
  /** Texto de la opción que deja el permiso sin definir. */
  sinDefinir:  string;
  opciones:    { valor: T; texto: string }[];
  seleccion:   T | null;
  onElegir:    (valor: T | null) => void;
}

export function OpcionesPermiso<T extends string | boolean>({ titulo, descripcion, sinDefinir, opciones, seleccion, onElegir }: Props<T>): React.ReactElement {
  const todas: { valor: T | null; texto: string }[] = [{ valor: null, texto: sinDefinir }, ...opciones];
  return (
    <div style={{
      margin: '6px 0 0 14px', padding: '10px 12px', borderRadius: '6px',
      backgroundColor: theme.colors.background, border: `1px dashed ${theme.colors.border}`,
    }}>
      <p style={{ margin: 0, fontWeight: 600, fontSize: '0.78rem', color: theme.colors.textPrimary }}>{titulo}</p>
      <p style={{ margin: '2px 0 8px', fontSize: '0.7rem', color: theme.colors.textSecondary }}>{descripcion}</p>
      <div role="radiogroup" aria-label={titulo} style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
        {todas.map((o) => {
          const activa = o.valor === seleccion;
          return (
            <button
              key={String(o.valor)} type="button" role="radio" aria-checked={activa}
              onClick={() => { if (!activa) onElegir(o.valor); }}
              style={{
                padding: '5px 12px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700,
                fontFamily: theme.font.family, cursor: activa ? 'default' : 'pointer',
                border: `1px solid ${activa ? theme.colors.primary : theme.colors.border}`,
                backgroundColor: activa ? theme.colors.primary : theme.colors.surface,
                color: activa ? theme.colors.white : theme.colors.textSecondary,
              }}
            >
              {o.texto}
            </button>
          );
        })}
      </div>
    </div>
  );
}
