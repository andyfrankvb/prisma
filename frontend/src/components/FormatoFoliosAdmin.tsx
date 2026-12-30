/**
 * Component: FormatoFoliosAdmin
 * File: frontend/src/components/FormatoFoliosAdmin.tsx
 *
 * En Administración → Módulos, bajo Folios de Oficios: qué folio genera la
 * persona. Sin elegir, lo da su rol de SID o, si no tiene cuenta de SID, su unidad.
 * Lo que se elija aquí manda, aunque SID no le permita generar.
 */
import React from 'react';
import { theme } from '../theme';
import { OpcionesPermiso } from './OpcionesPermiso';
import type { FormatoFolio } from '../types';

interface Props {
  /** null = el de su rol de SID o, sin cuenta de SID, el de su unidad. */
  formato:      FormatoFolio | null;
  esDelegacion: boolean;
  vinculadoSid: boolean;
  onCambiar:    (formato: FormatoFolio | null) => void;
}

const FORMATOS: { valor: FormatoFolio; texto: string }[] = [
  { valor: 'JURIDICO',          texto: 'General' },
  { valor: 'DELEGACION',        texto: 'Delegación' },
  { valor: 'DIRECTOR_JURIDICO', texto: 'Dirección Jurídica' },
  { valor: 'RECURSOS_HUMANOS',  texto: 'Recursos Humanos' },
];

const DESCRIPCION: Record<FormatoFolio, string> = {
  JURIDICO:          'Sale como SEGOB/DGRPPC/0001/I/2027.',
  DELEGACION:        'Lleva la abreviatura de su oficina: SEGOB/DGRPPC/DRPPCOPB/0001/I/2027.',
  DIRECTOR_JURIDICO: 'Sale como SEGOB/DGRPPC/DRPPCOPB/DJ/0001/I/2027.',
  RECURSOS_HUMANOS:  'Sale como SEGOB/DGRPPC/DRH/0001/I/2027.',
};

export const FormatoFoliosAdmin: React.FC<Props> = ({ formato, esDelegacion, vinculadoSid, onCambiar }) => {
  const deUnidad: FormatoFolio = esDelegacion ? 'DELEGACION' : 'JURIDICO';
  const descripcion = formato === null && vinculadoSid
    ? 'Sale con el formato de su rol de SID. Si eliges otro, manda ese, aunque en SID no pueda generar.'
    : DESCRIPCION[formato ?? deUnidad];

  return (
    <OpcionesPermiso
      titulo="Qué folio genera"
      descripcion={descripcion}
      sinDefinir={vinculadoSid ? 'Según su rol de SID' : `Según su unidad: ${esDelegacion ? 'Delegación' : 'General'}`}
      opciones={FORMATOS.filter((f) => vinculadoSid || f.valor === formato || f.valor !== deUnidad)}
      seleccion={formato}
      onElegir={onCambiar}
    />
  );
};

export default FormatoFoliosAdmin;
