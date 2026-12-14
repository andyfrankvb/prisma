import React, { useEffect, useRef, useState } from 'react';
import { VistaCompletaReportes } from '../modules/reportes-estadisticos/VistaCompletaReportes';
import { Icono } from '../components/Icono';
import type { NombreIcono } from '../components/Icono';
import { theme } from '../theme';
import { ErrorReportes, reportesEstadisticosApi } from '../services/reportesEstadisticosApi';
import { CATALOGO_REPORTES, GRUPOS_REPORTES, NOMBRE_MODULO_REPORTES } from '../modules/reportes-estadisticos/catalogo';
import { hoyCancun, periodoTexto, ultimaSemanaCompleta, validarPeriodo } from '../modules/reportes-estadisticos/periodo';
import type { GrupoReporte, PeriodoReporte, VistaPreviaReporte, ReporteId, ReportesApi } from '../modules/reportes-estadisticos/types';
import '../modules/reportes-estadisticos/reportes.css';
import { DATOS_CAMBIARON_REPORTES, SIN_DATOS_REPORTES } from '../modules/reportes-estadisticos/mensajes';

interface Props { cliente?: ReportesApi; }

const ICONOS_GRUPO: Record<GrupoReporte, NombreIcono> = {
  portales: 'personas', infraestructura: 'engranaje', vinculacion: 'edificio', programas: 'documento',
};
const ICONOS_PESTANA: Record<ReporteId, NombreIcono> = {
  ciudadano: 'persona', 'portal-notarios': 'personas', notarios: 'lista', foraneos: 'edificio',
  autoridades: 'edificio', alertas: 'alerta', vivienda: 'edificio', pemr: 'engranaje',
  infonavit: 'documento', cear: 'carpeta', catastro: 'edificio', satq: 'balanza', costos: 'lista',
};

function siguientePestana<T extends string>(tecla: string, opciones: T[], actual: T): T | undefined {
  const posicion = opciones.indexOf(actual);
  if (tecla === 'ArrowRight') return opciones[(posicion + 1) % opciones.length];
  if (tecla === 'ArrowLeft') return opciones[(posicion + opciones.length - 1) % opciones.length];
  if (tecla === 'Home') return opciones[0];
  if (tecla === 'End') return opciones[opciones.length - 1];
}

const ContenidoReportes: React.FC<Props> = ({ cliente = reportesEstadisticosApi }) => {
  const [periodoCompleto, setPeriodoCompleto] = useState<PeriodoReporte | null>(null);
  const [grupoSeleccionado, setGrupoSeleccionado] = useState<GrupoReporte | null>(null);
  const [seleccionado, setSeleccionado] = useState<ReporteId | null>(null);
  const [borrador, setBorrador] = useState<PeriodoReporte>(() => ultimaSemanaCompleta());
  const [aplicado, setAplicado] = useState<PeriodoReporte>(() => ultimaSemanaCompleta());
  const [reporte, setReporte] = useState<VistaPreviaReporte | null>(null);
  const [cargando, setCargando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [error, setError] = useState('');
  const [errorVista, setErrorVista] = useState('');
  const [mensaje, setMensaje] = useState('');
  const montado = useRef(true);
  const descarga = useRef<AbortController | null>(null);
  useEffect(() => { montado.current = true; return () => { montado.current = false; descarga.current?.abort(); }; }, []);

  useEffect(() => {
    setReporte(null); setError(''); setErrorVista(''); setMensaje('');
    if (!seleccionado) { setCargando(false); return; }
    const controller = new AbortController();
    setCargando(true);
    cliente.generar(seleccionado, aplicado, controller.signal).then(datos => {
      if (!controller.signal.aborted) setReporte(datos);
    }).catch(e => {
      if (!controller.signal.aborted) {
        setErrorVista(SIN_DATOS_REPORTES);
      }
    }).finally(() => { if (!controller.signal.aborted) setCargando(false); });
    return () => controller.abort();
  }, [cliente, seleccionado, aplicado]);

  const definicion = CATALOGO_REPORTES.find(d => d.id === seleccionado);
  const grupoActivo = GRUPOS_REPORTES.find(g => g.id === grupoSeleccionado);
  const reportesGrupo = CATALOGO_REPORTES.filter(r => r.grupo === grupoSeleccionado);
  const pendiente = borrador.desde !== aplicado.desde || borrador.hasta !== aplicado.hasta;
  const svg = reporte?.id === seleccionado ? reporte?.svg ?? '' : '';
  const bloqueado = cargando || exportando || pendiente || !reporte || reporte.id !== seleccionado;

  const generar = (periodo: PeriodoReporte) => {
    const fallo = validarPeriodo(periodo);
    if (fallo) { setError(fallo); return; }
    setError(''); setMensaje(''); setAplicado({ ...periodo });
  };
  const semana = () => {
    const periodo = ultimaSemanaCompleta();
    setBorrador(periodo); generar(periodo);
  };
  const cambiarFecha = (campo: keyof PeriodoReporte, valor: string) => {
    setBorrador(p => ({ ...p, [campo]: valor })); setError(''); setMensaje('');
  };
  const seleccionarReporte = (id: ReporteId) => {
    setSeleccionado(id);
  };
  const seleccionarGrupo = (grupo: GrupoReporte) => {
    if (grupo === grupoSeleccionado) return;
    setGrupoSeleccionado(grupo); setSeleccionado(null); setReporte(null);
    setCargando(false); setError(''); setErrorVista(''); setMensaje('');
  };
  const tecladoGrupo = (e: React.KeyboardEvent<HTMLButtonElement>, actual: GrupoReporte) => {
    if (exportando) return;
    const siguiente = siguientePestana(e.key, GRUPOS_REPORTES.map(g => g.id), actual);
    if (siguiente) {
      e.preventDefault(); seleccionarGrupo(siguiente);
      requestAnimationFrame(() => document.getElementById('re-grupo-' + siguiente)?.focus());
    }
  };
  const tecladoPestana = (e: React.KeyboardEvent<HTMLButtonElement>, actual: ReporteId) => {
    if (exportando) return;
    const siguiente = siguientePestana(e.key, reportesGrupo.map(r => r.id), actual);
    if (siguiente) {
      e.preventDefault(); seleccionarReporte(siguiente);
      requestAnimationFrame(() => document.getElementById('re-tab-' + siguiente)?.focus());
    }
  };
  const exportar = async () => {
    if (bloqueado || !reporte) return;
    setExportando(true); setError(''); setMensaje('');
    const controller = new AbortController();
    descarga.current = controller;
    try {
      const documento = await cliente.exportar(reporte, controller.signal);
      if (!montado.current) return;
      const url = URL.createObjectURL(documento);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = `PRISMA_${reporte.id}_${reporte.periodo.desde}_${reporte.periodo.hasta}${reporte.fuente === 'dummy' ? '_SIMULADO' : ''}.pdf`;
      document.body.appendChild(enlace); enlace.click(); enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      if (montado.current) setMensaje('PDF generado. Revisa las descargas del navegador.');
    } catch (e) {
      if (montado.current) {
        setReporte(null); setError('');
        setErrorVista(e instanceof ErrorReportes && e.message === DATOS_CAMBIARON_REPORTES ? DATOS_CAMBIARON_REPORTES : SIN_DATOS_REPORTES);
      }
    } finally { descarga.current = null; if (montado.current) setExportando(false); }
  };

  return <div id="reportes-estadisticos" style={{
    fontFamily: theme.font.family, '--re-primary': theme.colors.primary,
    '--re-dark': theme.colors.primaryDark, '--re-border': theme.colors.border,
  } as React.CSSProperties}>
    <div className="re-contenedor">
      <header className="re-cabecera">
        <div className="re-titulo"><span className="re-marca"><Icono nombre="grafica" size={25} /></span>
          <div><h1>{NOMBRE_MODULO_REPORTES}</h1><p>Selecciona un grupo y un reporte para consultar su vista previa.</p></div>
        </div>
        <span className="re-etiqueta">{CATALOGO_REPORTES.length} reportes</span>
      </header>
        <form className="re-filtros" onSubmit={e => { e.preventDefault(); generar(borrador); }}>
          <div className="re-campo"><label htmlFor="re-desde">Fecha inicial</label><input id="re-desde" type="date" required min="2000-01-01"
            max={borrador.hasta || hoyCancun()} value={borrador.desde} disabled={exportando || !!periodoCompleto} onChange={e => cambiarFecha('desde', e.target.value)} /></div>
          <div className="re-campo"><label htmlFor="re-hasta">Fecha final</label><input id="re-hasta" type="date" required min={borrador.desde || '2000-01-01'}
            max={hoyCancun()} value={borrador.hasta} disabled={exportando || !!periodoCompleto} onChange={e => cambiarFecha('hasta', e.target.value)} /></div>
          <div className="re-acciones-filtros">
            <button type="button" className="re-boton" disabled={exportando || !!periodoCompleto} onClick={semana} title="Genera el reporte de la última semana completa, de lunes a viernes">
              <Icono nombre="calendario" size={16} /> Generar semana L–V</button>
            <button type="submit" className="re-boton re-primario" disabled={exportando || cargando || !!periodoCompleto}>
              <Icono nombre="ojo" size={16} /> {cargando ? 'Generando…' : seleccionado ? 'Actualizar vista previa' : 'Aplicar período'}</button>
            <button type="button" className="re-boton" disabled={exportando || !!periodoCompleto} onClick={() => {
              const fallo = validarPeriodo(borrador); if (fallo) { setError(fallo); return; }
              setError(''); setPeriodoCompleto({ ...borrador });
            }}><Icono nombre="descargar" size={16} /> Descargar los 13 reportes</button>
          </div>
        </form>
      {error && <div className="re-error" role="alert"><Icono nombre="alerta" size={18} /><span>{error}</span></div>}

      <div className="re-grupos" role="tablist" aria-label="Grupos de reportes">
        {GRUPOS_REPORTES.map((grupo, i) => <button key={grupo.id} id={'re-grupo-' + grupo.id} type="button" role="tab"
          aria-selected={grupo.id === grupoSeleccionado} aria-controls="re-grupo-panel" tabIndex={grupo.id === grupoSeleccionado || (!grupoSeleccionado && i === 0) ? 0 : -1}
          disabled={exportando} className={'re-grupo-tab' + (grupo.id === grupoSeleccionado ? ' re-grupo-activo' : '')}
          onClick={() => seleccionarGrupo(grupo.id)} onKeyDown={e => tecladoGrupo(e, grupo.id)}>
          <span className="re-tab-contenido"><Icono nombre={ICONOS_GRUPO[grupo.id]} size={18} /><span className="re-tab-label">{grupo.nombre}</span></span>
        </button>)}
      </div>

      {!grupoActivo && <div className="re-grupo-panel re-seleccion"><Icono nombre="grafica" size={28} /><p>Selecciona un grupo para ver sus reportes.</p></div>}
      <section id="re-grupo-panel" className="re-grupo-panel" role="tabpanel" hidden={!grupoActivo}
        aria-labelledby={grupoActivo ? 're-grupo-' + grupoActivo.id : undefined}>
        {grupoActivo && <>
        <div className="re-tabs" role="tablist" aria-label={'Reportes de ' + grupoActivo.nombre}
          style={{ '--re-cantidad-reportes': reportesGrupo.length } as React.CSSProperties}>
          {reportesGrupo.map((r, i) => <button
            key={r.id} id={'re-tab-' + r.id} type="button" role="tab" aria-selected={r.id === seleccionado}
            aria-controls="re-panel" tabIndex={r.id === seleccionado || (!seleccionado && i === 0) ? 0 : -1} disabled={exportando}
            className={'re-tab' + (r.id === seleccionado ? ' re-tab-activa' : '')}
            onClick={() => seleccionarReporte(r.id)} onKeyDown={e => tecladoPestana(e, r.id)}>
            <span className="re-tab-contenido"><Icono nombre={ICONOS_PESTANA[r.id]} size={18} /><span className="re-tab-label">{r.pestana}</span></span>
          </button>)}
        </div>

      {!definicion && <div className="re-seleccion"><Icono nombre="documento" size={28} /><p>Selecciona un reporte para abrirlo.</p></div>}
      <section id="re-panel" className="re-panel" role="tabpanel" hidden={!definicion}
        aria-labelledby={seleccionado ? 're-tab-' + seleccionado : undefined}>
        {definicion && <>
        <header className="re-panel-cabecera"><h2>{definicion.pestana}</h2><span className="re-alcance">{definicion.alcance}</span></header>

        <p className="re-nota">{definicion.alcance === 'Acumulado al corte'
          ? definicion.inicioAcumulado
            ? `Los totales se acumulan desde ${definicion.inicioAcumulado} hasta la fecha de corte. La semana de referencia no recorta los registros.`
            : 'Los totales incluyen lo registrado desde el inicio del servicio hasta el corte, incluidas las semanas anteriores.'
          : definicion.alcance === 'Movimientos y acumulados' ? 'Los acumulados se muestran a la fecha de corte.'
          : definicion.alcance === 'Información al corte' ? 'Se muestra el estado al cierre; los valores no se suman por cada día.'
          : 'Presupuestos, tarifas y descripciones son datos de referencia y no se prorratean por fecha.'}</p>
        {pendiente && <p className="re-pendiente" role="status">Cambiaste el período. Actualiza la vista previa para poder exportar.</p>}
        <div className="re-vista-titulo"><div><h3>Vista previa del reporte</h3><p>{definicion.alcance === 'Acumulado al corte' ? `Acumulado al corte ${aplicado.hasta} · Semana de referencia: ${periodoTexto(aplicado)}` : `Período: ${periodoTexto(aplicado)}`}</p></div>
          <span className="re-etiqueta re-etiqueta-diseno">Diseño institucional</span></div>
        <div className="re-vista" aria-busy={cargando}>
          {cargando ? <p className="re-vacio" role="status">Generando vista previa…</p>
            : svg ? <div className="re-hoja" dangerouslySetInnerHTML={{ __html: svg }} />
            : <div className="re-vacio">
              <p role="alert">{errorVista || SIN_DATOS_REPORTES}</p>
              <button type="button" className="re-boton" onClick={() => generar(aplicado)}>Reintentar</button>
            </div>}
        </div>
        <footer className="re-pie">
          <button type="button" className="re-boton re-primario" disabled={bloqueado} onClick={exportar}>
            <Icono nombre="descargar" size={17} /> {exportando ? 'Exportando…' : 'Exportar PDF'}</button></footer>
        {mensaje && <p className="re-mensaje" role="status">{mensaje}</p>}
        </>}
      </section>
      </>}
      </section>
    </div>
    <VistaCompletaReportes periodo={periodoCompleto} cliente={cliente} onClose={() => setPeriodoCompleto(null)} />
  </div>;
};

export const ReportesEstadisticos: React.FC<Props> = props => <ContenidoReportes {...props} />;
export default ReportesEstadisticos;
