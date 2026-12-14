import React from 'react';
import type { ColumnaCaptura } from './types';
import { TramiteBuscable } from './TramiteBuscable';
interface Props { columna: ColumnaCaptura; etiqueta: string; valor: string; onChange(valor: string): void; }
export const ControlCaptura: React.FC<Props> = ({ columna, etiqueta, valor, onChange }) => {
  if (columna.sugerencias) return <TramiteBuscable etiqueta={etiqueta} valor={valor} opciones={columna.sugerencias} maximo={columna.maximo} onChange={onChange} />;
  if (columna.opciones) {
    const clave = (s: string) => s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX');
    const opcion = columna.opciones.find(o => [o.valor, o.etiqueta, ...(o.alias || [])].some(v => clave(v) === clave(valor)));
    const actual = opcion?.valor ?? valor;
    return <select aria-label={etiqueta} required value={actual} onChange={e => onChange(e.target.value)}>
      <option value="">Selecciona una opción</option>
      {!!actual && !opcion && <option value={actual}>{actual} (valor anterior)</option>}
      {columna.opciones.map(o => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
    </select>;
  }
  return <input aria-label={etiqueta} type="text" required inputMode={columna.tipo === 'decimal' ? 'decimal' : columna.tipo === 'entero' ? 'numeric' : 'text'}
    maxLength={columna.tipo === 'texto' ? columna.maximo : 24} value={valor} onChange={e => onChange(e.target.value)} />;
};
