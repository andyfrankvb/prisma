/**
 * Component: AlcanceVisorAdmin
 * File: src/frontend/components/visor/AlcanceVisorAdmin.tsx
 *
 * En Administración → Módulos, bajo el Visor: qué oficinas y qué
 * digitalizaciones puede revisar la persona. Se concede persona por persona
 * (no por rol, como el SID) y el servidor lo aplica en cada búsqueda y cada
 * documento.
 *
 * Cada lista se muestra como botones. "Todas" (guardado como `null`) incluye
 * también las que se agreguen después. Con "Todas", todas aparecen marcadas:
 * quitar una deja las demás. Si se vuelven a marcar todas, regresa a "Todas".
 */
import React, { useEffect, useState } from 'react';
import { Icono } from '../Icono';
import { theme } from '../../theme';
import { getCampanias, getDelegaciones } from '../../services/visorApi';
import type { VisorCampania, VisorDelegacion } from '../../types';

export interface AlcanceVisor {
  delegaciones_permitidas: number[] | null;
  campanias_permitidas:    string[] | null;
}

interface Props {
  alcance:    AlcanceVisor;
  /** Guarda el cambio; la pantalla de Administración se encarga del PATCH y de revertir si falla. */
  onCambiar:  (cambio: Partial<AlcanceVisor>) => void;
}

/** Cómo queda la lista al marcar o desmarcar un elemento. */
function alternar<T>(actual: T[] | null, todos: T[], valor: T): T[] | null {
  const base = actual ?? todos;
  const siguiente = base.includes(valor) ? base.filter((v) => v !== valor) : [...base, valor];
  return todos.every((t) => siguiente.includes(t)) ? null : siguiente;
}

export const AlcanceVisorAdmin: React.FC<Props> = ({ alcance, onCambiar }) => {
  const [delegaciones, setDelegaciones] = useState<VisorDelegacion[]>([]);
  const [campanias, setCampanias] = useState<VisorCampania[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([getDelegaciones(), getCampanias()])
      .then(([d, c]) => { setDelegaciones(d); setCampanias(c); })
      .catch(() => setError('No se pudieron cargar las oficinas y digitalizaciones del Visor.'));
  }, []);

  if (error) {
    return <p style={{ margin: '6px 0 0 14px', fontSize: '0.72rem', color: theme.colors.alert.red }}>{error}</p>;
  }

  const idsDelegacion = delegaciones.map((d) => d.id);
  const clavesCampania = campanias.map((c) => c.clave);

  return (
    <>
      <Bloque
        titulo="Oficinas que puede revisar"
        descripcion="Solo verá libros, inscripciones y documentos de estas oficinas."
        opciones={delegaciones.map((d) => ({ valor: d.id, texto: d.nombre }))}
        seleccion={alcance.delegaciones_permitidas}
        onTodas={() => onCambiar({ delegaciones_permitidas: null })}
        onAlternar={(id) => onCambiar({ delegaciones_permitidas: alternar(alcance.delegaciones_permitidas, idsDelegacion, id) })}
        avisoVacio="Sin oficinas: no podrá buscar ni ver ningún documento."
      />
      <Bloque
        titulo="Digitalizaciones que puede ver"
        descripcion="Las demás no le aparecen en búsquedas, versiones ni documentos."
        opciones={campanias.map((c) => ({ valor: c.clave, texto: c.nombre }))}
        seleccion={alcance.campanias_permitidas}
        onTodas={() => onCambiar({ campanias_permitidas: null })}
        onAlternar={(clave) => onCambiar({ campanias_permitidas: alternar(alcance.campanias_permitidas, clavesCampania, clave) })}
        avisoVacio="Sin digitalizaciones: no podrá ver ningún documento."
      />
    </>
  );
};

interface PropsBloque<T extends string | number> {
  titulo:      string;
  descripcion: string;
  opciones:    { valor: T; texto: string }[];
  seleccion:   T[] | null;
  onTodas:     () => void;
  onAlternar:  (valor: T) => void;
  avisoVacio:  string;
}

function Bloque<T extends string | number>({ titulo, descripcion, opciones, seleccion, onTodas, onAlternar, avisoVacio }: PropsBloque<T>): React.ReactElement {
  const todas = seleccion === null;
  return (
    <div style={{
      margin: '6px 0 0 14px', padding: '10px 12px', borderRadius: '6px',
      backgroundColor: theme.colors.background, border: `1px dashed ${theme.colors.border}`,
    }}>
      <p style={{ margin: 0, fontWeight: 600, fontSize: '0.78rem', color: theme.colors.textPrimary }}>{titulo}</p>
      <p style={{ margin: '2px 0 8px', fontSize: '0.7rem', color: theme.colors.textSecondary }}>{descripcion}</p>
      <div role="group" aria-label={titulo} style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        <Chip activo={todas} onClick={onTodas} texto="Todas" fuerte />
        {opciones.map((o) => (
          <Chip key={String(o.valor)} activo={todas || (seleccion ?? []).includes(o.valor)} tenue={todas}
            onClick={() => onAlternar(o.valor)} texto={o.texto} />
        ))}
      </div>
      {seleccion !== null && seleccion.length === 0 && (
        <p style={{ margin: '6px 0 0', fontSize: '0.7rem', fontWeight: 700, color: theme.colors.alert.red }}>
          <Icono nombre="alerta" inline size={12} />{avisoVacio}
        </p>
      )}
    </div>
  );
}

/** Botón de selección. `tenue`: marcado porque está en "Todas", no elegido uno por uno. */
const Chip: React.FC<{ activo: boolean; onClick: () => void; texto: string; fuerte?: boolean; tenue?: boolean }> = ({
  activo, onClick, texto, fuerte, tenue,
}) => (
  <button type="button" aria-pressed={activo} onClick={onClick} style={{
    padding: '4px 11px', borderRadius: 999, cursor: 'pointer',
    fontFamily: theme.font.family, fontSize: '0.72rem', fontWeight: fuerte ? 700 : 600,
    border: `1px solid ${activo ? theme.colors.primary : theme.colors.border}`,
    background: activo ? (tenue ? `${theme.colors.primary}14` : theme.colors.primary) : theme.colors.surface,
    color: activo ? (tenue ? theme.colors.primary : '#fff') : theme.colors.textPrimary,
  }}>
    {texto}
  </button>
);

export default AlcanceVisorAdmin;
