import React from 'react';
import type { InmuebleResultado } from './types';

type Motivo = NonNullable<InmuebleResultado['coincidencias']>[number];
const etiquetas: Record<string, string> = {
  medcol: 'Colindancias', colindancias: 'Colindancias', nom_tit: 'Titular', nombre: 'Titular',
  patern: 'Apellido paterno', matern: 'Apellido materno', propietarios: 'Titulares',
  propietario: 'Titular', calle: 'Calle', num_ext: 'Número exterior', no_exterior: 'Número exterior',
  num_int: 'Número interior', no_interior: 'Número interior', predio_conocido: 'Descripción del predio',
  expcat: 'Clave catastral', clave_catastral: 'Clave catastral', superficie_total: 'Superficie',
  unidad_superficie: 'Unidad de superficie', unidad_medida: 'Unidad de superficie', desc_unidad: 'Unidad de superficie',
  colonia: 'Colonia', lote: 'Lote', manzana: 'Manzana', localidad: 'Localidad',
  supermanzana: 'Supermanzana', super_manzana: 'Supermanzana', fraccionamiento: 'Fraccionamiento',
  condominio: 'Condominio', doc_inicial: 'Inscripción', inscripcion: 'Inscripción', registro: 'Inscripción',
  doc_final: 'Inscripción final', inscripcion_final: 'Inscripción final', registro_final: 'Inscripción final',
  tomo: 'Tomo', volumen: 'Volumen', seccion: 'Sección', foja_inicial: 'Foja inicial', foja_final: 'Foja final',
  acto: 'Acto', desc_acto: 'Descripción del acto', descripcion_acto: 'Descripción del acto',
  fecha_insc: 'Fecha de inscripción', fecha_registro: 'Fecha de registro', fe_regist: 'Fecha de registro',
  fecha_prelacion: 'Fecha de prelación', fe_prelac: 'Fecha de prelación',
  nu_prelac: 'Prelación', numero_prelacion: 'Prelación', observaciones: 'Observaciones',
  fe_apertu: 'Fecha de apertura', nom_oficina: 'Oficina', folio: 'Folio', nu_folio: 'Folio',
  folios_rpp: 'F.R.E.', estatus: 'Estado del acto', status: 'Estado', status_mov: 'Estado del movimiento',
  estatus_movimiento: 'Estado del movimiento', consecutivo: 'Consecutivo', nu_consec: 'Consecutivo',
};
const internos = new Set(['id', 'folio_id', 'id_prop', 'id_mc', 'id_mov', 'id_movimiento',
  'id_ofi', 'nu_ofic', 'id_oficina', 'nu_secuen', 'id_unidad', 'id_acto', 'oficina']);

export function agruparMotivos(motivos: Motivo[], incluirInternos = false) {
  const grupos = new Map<string, Motivo & { etiqueta: string }>();
  for (const motivo of motivos) {
    const partes = motivo.campo.toLowerCase().split('.');
    const campo = partes[partes.length - 1];
    const interno = internos.has(campo) || /^id(?:_|$)|_id$/.test(campo);
    if (!incluirInternos && interno) continue;
    const etiqueta = motivo.campo === 'lista_tomos_rpp.nu_folio' ? 'F.R.E.'
      : etiquetas[campo] ?? (interno ? 'Referencia registral' : 'Datos registrales');
    const clave = [motivo.criterio ?? '', etiqueta, motivo.fragmento].join('\u0000').toLocaleLowerCase();
    if (!grupos.has(clave)) grupos.set(clave, { ...motivo, etiqueta });
  }
  const prioridad: Record<string, number> = { 'Número interior': 0, 'Número exterior': 1,
    'Colindancias': 2, 'Inscripción': 3, 'Titular': 4, 'Descripción del predio': 5, 'Calle': 6 };
  return [...grupos.values()].sort((a, b) => Number(b.completa === true) - Number(a.completa === true)
    || (prioridad[a.etiqueta] ?? 20) - (prioridad[b.etiqueta] ?? 20));
}

export function TerminoResaltado({ texto, termino }: { texto: string; termino?: string }) {
  return <TerminosResaltados texto={texto} terminos={termino ? [termino] : []}/>;
}

export function TerminosResaltados({ texto, terminos }: { texto: string; terminos: string[] }) {
  const terminosUnicos = [...new Set(terminos.map(t=>t.trim()).filter(Boolean))].sort((a,b)=>b.length-a.length);
  if (!terminosUnicos.length) return <>{texto}</>;
  const vocales: Record<string, string> = { a: '[aáàâä]', e: '[eéèêë]', i: '[iíìîï]', o: '[oóòôö]', u: '[uúùûü]' };
  const patron = terminosUnicos.map(termino=>Array.from(termino.normalize('NFC').toLowerCase(), c =>
    /\s/.test(c) ? '\\s+' : vocales[c.normalize('NFD')[0]] ?? c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')).join('|');
  const partes: React.ReactNode[] = [];
  let inicio = 0;
  for (const m of texto.matchAll(new RegExp(patron, 'giu'))) {
    const i = m.index!;
    partes.push(texto.slice(inicio, i), <mark key={i}>{m[0]}</mark>);
    inicio = i + m[0].length;
  }
  partes.push(texto.slice(inicio));
  return <>{partes}</>;
}

export function superficieFicha(valor: string | null, unidad?: string | null) {
  if (!valor?.trim()) return '—';
  let limpio = valor.trim().replace(/\s/g, '');
  if (limpio.includes(',') && limpio.includes('.')) {
    limpio = limpio.lastIndexOf(',') < limpio.lastIndexOf('.') ? limpio.replace(/,/g, '') : limpio.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+$/.test(limpio)) limpio = limpio.replace(/,/g, '');
  else limpio = limpio.replace(',', '.');
  const numero = /^\d+(\.\d+)?$/.test(limpio) ? Number(limpio) : NaN;
  const decimales = limpio.split('.')[1]?.length ?? 0;
  const cantidad = Number.isFinite(numero) ? new Intl.NumberFormat('es-MX', {
    minimumFractionDigits: Math.min(decimales,2), maximumFractionDigits: 6,
  }).format(numero) : valor;
  return cantidad + (unidad ? ' ' + unidad : '');
}
