import React, { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ControlCaptura } from '../modules/carga-reportes/ControlCaptura';
import { OrigenBiPanel } from '../modules/carga-reportes/OrigenBiPanel';
import { clasificarCamposApi } from '../modules/carga-reportes/campos-api';
import type { ResultadoOrigenBi } from '../modules/carga-reportes/origen-bi.types';
import { Icono } from '../components/Icono';
import { useDialogo } from '../context/DialogoContext';
import { theme } from '../theme';
import { cargaReportesApi, ErrorCargaReportes } from '../services/cargaReportesApi';
import { hoyCancun, periodoTexto, ultimaSemanaCompleta, validarPeriodo } from '../modules/reportes-estadisticos/periodo';
import type { CapturaReporte, CargaReportesApi, FilaCaptura, FormularioCaptura, GuardarCaptura, HistorialCaptura, PeriodoCaptura, PreviaCaptura, ReporteManualId, VersionCaptura } from '../modules/carga-reportes/types';
import '../modules/carga-reportes/carga.css';

function vacia(formulario: FormularioCaptura): CapturaReporte {
  return Object.fromEntries(formulario.campos.map(c => [c.clave, c.tipo === 'tabla' ? (c.minimo === 0 ? [] : [Object.fromEntries(c.columnas.map(col => [col.clave, '']))]) : '']));
}
const clonar = (captura: CapturaReporte): CapturaReporte => JSON.parse(JSON.stringify(captura));
interface Props { cliente?: CargaReportesApi; }
const ContenidoCargaReportes: React.FC<Props> = ({ cliente = cargaReportesApi }) => {
  const dialogo = useDialogo();
  const [formularios, setFormularios] = useState<FormularioCaptura[]>([]);
  const [id, setId] = useState<ReporteManualId | null>(null);
  const [periodo, setPeriodo] = useState<PeriodoCaptura>(() => {
    const q = new URLSearchParams(window.location.search), p = { desde: q.get('desde') || '', hasta: q.get('hasta') || '' };
    return !validarPeriodo(p) ? p : ultimaSemanaCompleta();
  });
  const [periodoAbierto, setPeriodoAbierto] = useState<PeriodoCaptura | null>(null);
  const [captura, fijarCaptura] = useState<CapturaReporte>({});
  const capturaActual = useRef<CapturaReporte>({});
  const setCaptura = (valor: React.SetStateAction<CapturaReporte>) => {
    const nueva = typeof valor === 'function' ? valor(capturaActual.current) : valor;
    capturaActual.current = nueva; fijarCaptura(nueva);
  };
  const [responsable, setResponsable] = useState(''), [observaciones, setObservaciones] = useState('');
  const [historial, setHistorial] = useState<HistorialCaptura | null>(null);
  const [previa, setPrevia] = useState<PreviaCaptura | null>(null);
  const [ocupado, setOcupado] = useState(false), [sucio, setSucio] = useState(false);
  const [error, setError] = useState(''), [mensaje, setMensaje] = useState('');
  const [conflicto, setConflicto] = useState(false);
  const [consultandoApi, setConsultandoApi] = useState(false);
  const solicitud = useRef<AbortController | null>(null);
  const historialActual = useRef<AbortController | null>(null);
  const montado = useRef(true);
  const abrirEnlace = useRef(false);
  const formulario = formularios.find(f => f.id === id);
  const coincide = periodoAbierto?.desde === periodo.desde && periodoAbierto?.hasta === periodo.hasta;
  const editable = !!formulario && !!historial && coincide && !!responsable;
  const contextoActual = useRef('');
  contextoActual.current = editable ? `${id}:${periodoAbierto!.desde}:${periodoAbierto!.hasta}` : '';
  useEffect(() => {
    montado.current = true; const c = new AbortController();
    Promise.all([cliente.formularios(c.signal), cliente.responsable(c.signal)]).then(([f, usuario]) => { if (!c.signal.aborted) {
      if (!usuario.id || !usuario.nombre?.trim()) throw new Error('La sesión no identifica al responsable. Vuelve a iniciar sesión.');
      setResponsable(usuario.nombre.trim());
      setFormularios(f);
      const solicitado = new URLSearchParams(window.location.search).get('reporte');
      const elegido = f.find(form => form.id === solicitado);
      if (elegido) { abrirEnlace.current = true; setId(elegido.id); }
    } })
      .catch(e => { if (!c.signal.aborted) setError(e.message); });
    return () => { montado.current = false; c.abort(); solicitud.current?.abort(); historialActual.current?.abort(); };
  }, [cliente]);
  useEffect(() => {
    const salir = (e: BeforeUnloadEvent) => { if (sucio) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', salir); return () => window.removeEventListener('beforeunload', salir);
  }, [sucio]);
  const descartar = async () => !sucio || await dialogo.confirmar({ titulo: 'Cambios sin guardar', mensaje: 'Se descartarán los cambios de este formulario. ¿Continuar?', confirmar: 'Descartar cambios', peligro: true });
  const modificar = () => { setSucio(true); setPrevia(null); setMensaje(''); setError(''); };
  const seleccionar = async (nuevo: ReporteManualId) => {
    if (nuevo === id || ocupado || !await descartar()) return;
    contextoActual.current = ''; historialActual.current?.abort(); setId(nuevo); setHistorial(null); setPeriodoAbierto(null); setPrevia(null);
    setCaptura({}); setObservaciones(''); setSucio(false); setError(''); setMensaje(''); setConflicto(false);
  };
  const usar = (v: VersionCaptura) => { const base = clonar(v.captura); delete base.usuariosRevisados; setCaptura(base); setObservaciones(v.observaciones); setPrevia(null); };
  const abrir = async (forzar = false) => {
    if (!id || !formulario || ocupado) return;
    const fallo = validarPeriodo(periodo); if (fallo) { setError(fallo); return; }
    if (!forzar && !await descartar()) return;
    const c = new AbortController(); historialActual.current?.abort(); historialActual.current = c;
    contextoActual.current = ''; setOcupado(true); setError(''); setMensaje(''); setPrevia(null); setHistorial(null); setPeriodoAbierto(null);
    try {
      const h = await cliente.historial(id, periodo, c.signal); if (c.signal.aborted || !montado.current) return;
      setHistorial(h); setPeriodoAbierto({ ...periodo });
      if (h.versiones[0]) usar(h.versiones[0]);
      else if (h.baseHeredada) usar(h.baseHeredada);
      else { setCaptura(vacia(formulario)); setObservaciones(''); }
      setSucio(false); setConflicto(false);
    } catch (e) { if (!c.signal.aborted && montado.current) setError(e instanceof Error ? e.message : 'No se pudo abrir el período.'); }
    finally { if (!c.signal.aborted && montado.current) setOcupado(false); }
  };
  const datos = (): GuardarCaptura => ({ periodo: { ...periodoAbierto! }, fuente: responsable, observaciones, baseVersion: historial!.ultimaVersion, captura: capturaActual.current, ...(historial?.baseHeredada && !historial.ultimaVersion ? { baseFija: { periodo: historial.baseHeredada.periodo, version: historial.baseHeredada.version } } : {}) });
  useEffect(() => {
    if (abrirEnlace.current && formulario && id) { abrirEnlace.current = false; void abrir(true); }
  }, [formulario, id]);
  const previsualizar = async () => {
    if (!id || !editable || ocupado || consultandoApi) return;
    const c = new AbortController(); solicitud.current = c; setOcupado(true); setError(''); setMensaje(''); setPrevia(null);
    try { const p = await cliente.previsualizar(id, datos(), c.signal); if (montado.current && !c.signal.aborted) { if (p.captura) setCaptura(clonar(p.captura)); setPrevia(p); } }
    catch (e) { if (montado.current && !c.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudo generar la vista previa.'); }
    finally { if (montado.current && !c.signal.aborted) setOcupado(false); }
  };
  const guardar = async () => {
    if (!id || !editable || !previa || ocupado || conflicto || consultandoApi) return;
    const c = new AbortController(); solicitud.current = c; setOcupado(true); setError(''); setMensaje('');
    try {
      const v = await cliente.guardar(id, datos(), c.signal); if (!montado.current || c.signal.aborted) return;
      setHistorial(h => ({ ultimaVersion: v.version, versiones: [v, ...(h?.versiones || [])].slice(0, 50) }));
      usar(v); setSucio(false); setMensaje(`Versión ${v.version} guardada para ${periodoTexto(v.periodo)}. Ya está disponible en Generador Reportes.`);
    } catch (e) {
      if (montado.current && !c.signal.aborted) {
        setError(e instanceof Error ? e.message : 'No se pudo guardar la captura.');
        if (e instanceof ErrorCargaReportes && e.status === 409) setConflicto(true);
      }
    } finally { if (montado.current && !c.signal.aborted) setOcupado(false); }
  };
  const cambiar = (clave: string, valor: string | FilaCaptura[]) => { modificar(); setCaptura(v => ({ ...v, [clave]: valor })); };
  const aplicarResultadoApi = async (r: ResultadoOrigenBi, signal: AbortSignal): Promise<string> => {
    const contexto = `${r.reporte}:${r.periodo.desde}:${r.periodo.hasta}`;
    const vigente = () => montado.current && !signal.aborted && contextoActual.current === contexto;
    if (!formulario || !vigente()) return '';
    const valores = r.valoresCaptura || [];
    if (!valores.length) return 'La consulta no devolvió cantidades equivalentes a los campos de este formulario. Se conserva lo capturado.';
    const { vacios, conflictos } = clasificarCamposApi(capturaActual.current, formulario, valores);
    if (vacios.length) { modificar(); setCaptura(v => ({ ...v, ...Object.fromEntries(vacios.map(c => [c.campo, c.valor])) })); }
    if (conflictos.length) {
      const aceptar = await dialogo.confirmar({ titulo: 'Reemplazar cifras capturadas', mensaje: `La API propone cambiar: ${conflictos.map(c => `${c.etiqueta}: ${c.anterior} → ${c.valor}`).join('; ')}. Cancelar conserva las cifras escritas.`, confirmar: 'Usar cifras de la API' });
      if (!vigente()) return '';
      if (!aceptar) return 'Se conservaron las cifras escritas. Los campos que estaban vacíos se completaron con la consulta. Revisa y guarda la versión.';
      const aplicables = conflictos.filter(c => capturaActual.current[c.campo] === c.anterior);
      if (aplicables.length) { modificar(); setCaptura(v => ({ ...v, ...Object.fromEntries(aplicables.map(c => [c.campo, c.valor])) })); }
    }
    return vacios.length || conflictos.length ? 'Consulta aplicada a los campos. Revisa los valores, valida y guarda la nueva versión.' : 'Los campos ya contienen los valores de la consulta.';
  };
  return <div id="carga-reportes" style={{ fontFamily: theme.font.family } as React.CSSProperties}>
    <header className="cr-cabecera"><span className="cr-marca"><Icono nombre="lista" size={25} /></span><div>
      <h1>Carga de Datos de Reportes</h1><p>Registra los totales acumulados al corte y sus textos. Cada corrección crea una versión y conserva el historial.</p>
    </div></header>
    <nav className="cr-tabs" aria-label="Reportes de captura">{formularios.map(f => <button type="button" key={f.id} disabled={ocupado}
      aria-pressed={f.id === id} className={f.id === id ? 'cr-tab cr-activa' : 'cr-tab'} onClick={() => seleccionar(f.id)}>{f.nombre}</button>)}</nav>
    {error && <p className="cr-error" role="alert">{error}</p>}
    {!formulario && <div className="cr-panel cr-vacio">Selecciona un reporte para abrir su formulario.</div>}
    {formulario && <section className="cr-panel" aria-label={formulario.nombre}>
      <h2>{formulario.nombre} <small>{formulario.clase === 'fijo' ? 'Dato fijo' : 'Por período'}</small></h2><p>{formulario.nota}</p>
      <div className="cr-periodo">
        <label>Fecha inicial<input type="date" min="2000-01-01" max={periodo.hasta || hoyCancun()} value={periodo.desde} disabled={ocupado} onChange={e => { setPeriodo(v => ({ ...v, desde: e.target.value })); setPrevia(null); setError(''); }} /></label>
        <label>Fecha final<input type="date" min={periodo.desde || '2000-01-01'} max={hoyCancun()} value={periodo.hasta} disabled={ocupado} onChange={e => { setPeriodo(v => ({ ...v, hasta: e.target.value })); setPrevia(null); setError(''); }} /></label>
        <button type="button" disabled={ocupado} onClick={() => abrir()}>{ocupado ? 'Procesando…' : 'Abrir período'}</button>
      </div>
      {periodoAbierto && !coincide && <p role="status">Abre el período seleccionado para continuar.</p>}
      {editable && <>
        <OrigenBiPanel key={`${id}:${periodoAbierto!.desde}:${periodoAbierto!.hasta}`} id={id!} periodo={periodoAbierto!} cliente={cliente} bloqueado={ocupado} onResultado={aplicarResultadoApi} onEstadoConsulta={setConsultandoApi} />
        <p className="cr-aviso">{historial.baseHeredada
          ? 'Se utilizan los datos fijos vigentes. Puedes corregirlos para este período.'
          : historial.ultimaVersion ? `Versión actual: ${historial.ultimaVersion}. Al guardar se conserva el historial.` : 'Este período aún no tiene datos. Los campos están vacíos.'}
          {' '}{formulario.clase === 'fijo' ? 'Los datos fijos se mantienen en los períodos siguientes hasta que los actualices.' : 'La semana identifica esta edición; registra el acumulado hasta la fecha de corte, incluidas las semanas anteriores.'}</p>
        <form onSubmit={e => { e.preventDefault(); previsualizar(); }}>
          <fieldset disabled={ocupado}><legend>Datos del reporte</legend>
            {formulario.campos.map(campo => <div className="cr-campo" key={campo.clave}>
              {campo.tipo === 'tabla' ? <><h3>{campo.etiqueta}</h3>{(captura[campo.clave] as FilaCaptura[] || []).map((fila, indice) => <div className="cr-fila" key={indice}>
                {campo.columnas.map(col => <label key={col.clave}>{col.etiqueta} · fila {indice + 1}<ControlCaptura columna={col} etiqueta={`${col.etiqueta} · fila ${indice + 1}`} valor={fila[col.clave]}
                  onChange={valor => cambiar(campo.clave, (captura[campo.clave] as FilaCaptura[]).map((f, i) => i === indice ? { ...f, [col.clave]: valor } : f))} /></label>)}
                <button type="button" disabled={(captura[campo.clave] as FilaCaptura[]).length <= (campo.minimo ?? 1)} onClick={() => cambiar(campo.clave, (captura[campo.clave] as FilaCaptura[]).filter((_, i) => i !== indice))}>Quitar fila {indice + 1}</button>
              </div>)}<button type="button" disabled={(captura[campo.clave] as FilaCaptura[] || []).length >= campo.filas} onClick={() => cambiar(campo.clave, [...(captura[campo.clave] as FilaCaptura[] || []), Object.fromEntries(campo.columnas.map(col => [col.clave, '']))])}>Añadir fila</button><small>De {campo.minimo ?? 1} a {campo.filas} filas. {campo.minimo === 0 ? 'Puede quedar vacía cuando las cifras correspondientes sean cero.' : ''}</small></>
                : <label>{campo.etiqueta}{campo.tipo === 'lista' ? <><textarea aria-label={campo.etiqueta} aria-describedby={'cr-ayuda-' + campo.clave} required rows={Math.min(campo.filas, 5)} maxLength={(campo.maximo + 2) * campo.filas} value={captura[campo.clave] as string || ''} onChange={e => cambiar(campo.clave, e.target.value)} /><small id={'cr-ayuda-' + campo.clave}>Hasta {campo.filas} renglones; {campo.maximo} caracteres por renglón.</small></>
                  : <ControlCaptura columna={campo} etiqueta={campo.etiqueta} valor={captura[campo.clave] as string || ''} onChange={valor => cambiar(campo.clave, valor)} />}</label>}
            </div>)}
            <label>Responsable de la carga<input type="text" aria-label="Responsable de la carga" readOnly value={responsable} /></label>
            <label>Observaciones<textarea aria-label="Observaciones" rows={3} maxLength={500} value={observaciones} onChange={e => { modificar(); setObservaciones(e.target.value); }} /></label>
            <p>El reporte utilizará las cifras de estos campos. La consulta no guarda los cambios.</p>
            <div className="cr-acciones"><button type="submit" disabled={consultandoApi}>Validar y ver vista previa</button><button className="cr-primario" type="button" disabled={!previa || conflicto || consultandoApi} onClick={guardar}>Guardar nueva versión</button></div>
          </fieldset>
        </form>
        {conflicto && <button type="button" disabled={ocupado} onClick={() => abrir()}>Recargar historial y revisar conflicto</button>}
        {previa && <section className="cr-previa" aria-label="Vista previa sin guardar"><h3>Vista previa · sin guardar</h3><div dangerouslySetInnerHTML={{ __html: previa.svg }} /></section>}
        <section className="cr-historial"><h3>Historial de este período</h3>{!historial.versiones.length ? <p>No hay versiones guardadas.</p> : <>
          <p>Se muestran hasta las 50 versiones más recientes.</p><div className="cr-tabla"><table><thead><tr><th>Versión</th><th>Fecha de captura</th><th>Responsable</th><th>Fuente y observaciones</th><th>Acción</th></tr></thead><tbody>{historial.versiones.map(v => <tr key={v.version}>
            <td>{v.version}</td><td>{new Date(v.creadaEn).toLocaleString('es-MX', { timeZone: 'America/Cancun' })}</td><td>{v.responsable}</td><td>{v.fuente}{v.observaciones && <p>{v.observaciones}</p>}</td>
            <td><button type="button" disabled={ocupado} onClick={async () => { if (await descartar()) { usar(v); setSucio(true); setMensaje(`Versión ${v.version} cargada como base; se guardará una versión nueva.`); } }}>Usar como base</button></td>
          </tr>)}</tbody></table></div></>}
        </section>
      </>}
    </section>}
    {mensaje && <p className="cr-mensaje" role="status">{mensaje}</p>}
  </div>;
};
export const CargaReportesEstadisticos: React.FC<Props> = props => {
  const { user, loading } = useAuth();
  if (loading) return <p role="status">Cargando…</p>;
  if (!user) return <Navigate to="/login" replace />;
  if (user.rol !== 'SUPERADMIN') return <Navigate to="/seleccionar-modulo?elegir=1" replace />;
  return <ContenidoCargaReportes {...props} />;
};
