/**
 * Component: PermisosTicketsAdmin
 * File: frontend/src/components/PermisosTicketsAdmin.tsx
 *
 * En Administración → Módulos, bajo Tickets: qué puede hacer la persona.
 * "Según SID" (guardado como `null`) aplica la regla de su rol de SID. Quien no
 * tuvo cuenta en SID vive solo en PRISMA: para él `null` es "Predeterminado"
 * (envía y ve los suyos). El servidor aplica los permisos; aquí solo se guardan.
 */
import React from 'react';
import { theme } from '../theme';
import { OpcionesPermiso } from './OpcionesPermiso';
import type { AlcanceTickets, PermisosTickets } from '../types';

interface Props {
  permisos:     PermisosTickets;
  vinculadoSid: boolean;
  /** Guarda el cambio; la pantalla de Administración hace el PATCH y revierte si falla. */
  onCambiar:    (cambio: Partial<PermisosTickets>) => void;
}

const SI_NO: { valor: boolean; texto: string }[] = [
  { valor: true, texto: 'Sí' }, { valor: false, texto: 'No' },
];
const ALCANCES: { valor: AlcanceTickets; texto: string }[] = [
  { valor: 'PROPIOS', texto: 'Los suyos' }, { valor: 'OFICINA', texto: 'Su oficina' }, { valor: 'TODOS', texto: 'Todos' },
];

export const PermisosTicketsAdmin: React.FC<Props> = ({ permisos, vinculadoSid, onCambiar }) => {
  const sinDefinir = vinculadoSid ? 'Según SID' : 'Predeterminado';
  return (
  <>
    {!vinculadoSid && (
      <p style={{ margin: '6px 0 0 14px', fontSize: '0.72rem', color: theme.colors.textSecondary }}>
        No tiene cuenta de SID. Con «Predeterminado» puede enviar tickets y ver los suyos, pero no atenderlos.
      </p>
    )}
    <OpcionesPermiso
      titulo="Enviar tickets"
      descripcion="Crear tickets para Mesa de control."
      sinDefinir={sinDefinir}
      opciones={SI_NO}
      seleccion={permisos.tickets_enviar}
      onElegir={(v) => onCambiar({ tickets_enviar: v })}
    />
    <OpcionesPermiso
      titulo="Atender tickets"
      descripcion="Recibir tickets, registrar avances y cerrarlos. Con «Sí» aparece como destinatario para todas las oficinas."
      sinDefinir={sinDefinir}
      opciones={SI_NO}
      seleccion={permisos.tickets_atender}
      onElegir={(v) => onCambiar({ tickets_atender: v })}
    />
    <OpcionesPermiso
      titulo="Tickets que puede ver"
      descripcion="«Los suyos» son los que envió o le asignaron."
      sinDefinir={sinDefinir}
      opciones={ALCANCES}
      seleccion={permisos.tickets_alcance}
      onElegir={(v) => onCambiar({ tickets_alcance: v })}
    />
  </>
  );
};

export default PermisosTicketsAdmin;
