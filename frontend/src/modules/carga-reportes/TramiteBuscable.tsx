import React, { useId, useMemo, useState } from 'react';
const normalizar = (s: string) => s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-MX');
export function filtrarTramites(texto: string, opciones: string[]): string[] {
  const q = normalizar(texto), palabras = q.split(/\s+/).filter(Boolean);
  return opciones.filter(n => palabras.every(p => normalizar(n).includes(p)))
    .sort((a, b) => Number(normalizar(b).startsWith(q)) - Number(normalizar(a).startsWith(q)) || a.localeCompare(b, 'es-MX'));
}
interface Props { etiqueta: string; valor: string; opciones: string[]; maximo: number; onChange(v: string): void; }
export function TramiteBuscable({ etiqueta, valor, opciones, maximo, onChange }: Props) {
  const id = useId(), [abierto, setAbierto] = useState(false), [activo, setActivo] = useState(0);
  const filtrados = useMemo(() => filtrarTramites(valor || '', opciones), [valor, opciones]);
  const elegir = (nombre: string) => { onChange(nombre); setAbierto(false); setActivo(0); };
  return <div className="cr-buscador-tramite">
    <input aria-label={etiqueta} role="combobox" aria-autocomplete="list" aria-expanded={abierto} aria-controls={id}
      aria-activedescendant={abierto && filtrados[activo] ? `${id}-${activo}` : undefined}
      type="text" required autoComplete="off" maxLength={maximo} value={valor || ''}
      onFocus={() => setAbierto(true)} onBlur={() => setAbierto(false)}
      onChange={e => { onChange(e.target.value); setActivo(0); setAbierto(true); }}
      onKeyDown={e => {
        if (e.key === 'Escape') { setAbierto(false); e.stopPropagation(); }
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && filtrados.length) { e.preventDefault(); setAbierto(true); setActivo(i => (i + (e.key === 'ArrowDown' ? 1 : -1) + filtrados.length) % filtrados.length); }
        if (e.key === 'Enter' && abierto && filtrados[activo]) { e.preventDefault(); elegir(filtrados[activo]); }
      }} />
    {abierto && <ul id={id} role="listbox" aria-label={`Opciones para ${etiqueta}`}>
      {filtrados.map((nombre, i) => <li role="option" aria-selected={i === activo} id={`${id}-${i}`} key={nombre}
        onMouseDown={e => e.preventDefault()} onMouseEnter={() => setActivo(i)} onClick={() => elegir(nombre)}>{nombre}</li>)}
      {!filtrados.length && <li role="presentation">Sin coincidencias. Puedes completar el nombre.</li>}
    </ul>}
  </div>;
}
