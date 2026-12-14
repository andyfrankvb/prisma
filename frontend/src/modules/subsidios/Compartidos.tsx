import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Icono } from '../../components/Icono';
import type { NombreIcono } from '../../components/Icono';
import type { TipoSubsidio } from './api';
import './subsidios.css';

export function AccesoSubsidios({ clave, children }: { clave: string; children: React.ReactNode }) {
  const { user, token } = useAuth();
  const [estado, setEstado] = useState('cargando');
  useEffect(() => {
    if (user?.rol === 'SUPERADMIN') { setEstado('permitido'); return; }
    const abort = new AbortController(); setEstado('cargando');
    fetch(`${import.meta.env.VITE_API_URL ?? '/api/v1'}/usuarios/mis-modulos`, {
      headers: { Authorization: `Bearer ${token}` }, signal: abort.signal,
    }).then(async res => { if (!res.ok) throw new Error(); return res.json(); })
      .then(body => setEstado(body.data?.some((m: any) => m.clave === clave && m.habilitado && m.activo) ? 'permitido' : 'denegado'))
      .catch(e => { if (e.name !== 'AbortError') setEstado('error'); });
    return () => abort.abort();
  }, [clave, user, token]);
  if (estado === 'cargando') return <div className="subsidios"><div className="sub-panel sub-empty" role="status">Comprobando acceso…</div></div>;
  if (estado !== 'permitido') return <div className="subsidios"><div className="sub-panel sub-empty" role="alert"><Icono nombre="candado" size={32} /><h1>{estado === 'denegado' ? 'Módulo sin asignar' : 'No se pudo comprobar el acceso'}</h1><p>{estado === 'denegado' ? 'Solicita al administrador que habilite este módulo para tu usuario.' : 'Recarga la página para intentarlo de nuevo.'}</p><a href="/seleccionar-modulo?elegir=1">Volver a módulos</a></div></div>;
  return <>{children}</>;
}
export function Cabecera({ carga = false }: { carga?: boolean }) {
  return <header className="sub-heading no-imprimir"><div><div className="sub-eyebrow">PRISMA · Programas de vivienda</div><h1>{carga ? 'Carga de Datos de Subsidios' : 'Reportes de Subsidios'}</h1><p>{carga ? 'Valida el archivo, revisa los cambios y confirma la carga.' : 'Constancias y cancelaciones por periodo y delegación.'}</p></div><span className="sub-heading-icon"><Icono nombre={carga ? 'subir' : 'grafica'} size={32} /></span></header>;
}
export function Apartados({ tipo, seleccionar }: { tipo: TipoSubsidio; seleccionar: (tipo: TipoSubsidio) => void }) {
  return <div className="sub-types no-imprimir" role="tablist" aria-label="Tipos de trámite">{(['constancias', 'cancelaciones'] as const).map(t =>
    <button key={t} type="button" role="tab" aria-selected={tipo === t} className={tipo === t ? 'sub-type-active' : ''} onClick={() => seleccionar(t)}>
      <Icono nombre="documento" size={18} />{t === 'constancias' ? 'Constancias de propiedad' : 'Cancelaciones'}
    </button>)}</div>;
}
export function Tarjeta({ titulo, valor, detalle, icono = 'documento', principal = false }: { titulo: string; valor: string; detalle?: string; icono?: NombreIcono; principal?: boolean }) {
  return <article className={`sub-card${principal ? ' sub-card-primary' : ''}`}><div className="sub-card-top"><span>{titulo}</span><Icono nombre={icono} size={18} /></div><strong>{valor}</strong>{detalle && <small>{detalle}</small>}</article>;
}
export function ErrorCarga({ mensaje }: { mensaje: string }) { return mensaje ? <div className="sub-alert sub-error" role="alert"><Icono nombre="alerta" size={19} /><span>{mensaje}</span></div> : null; }
