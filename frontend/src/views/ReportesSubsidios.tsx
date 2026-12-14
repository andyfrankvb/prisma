import React, { useEffect, useState } from 'react';
import { Icono } from '../components/Icono';
import { useDialogo } from '../context/DialogoContext';
import { ANIOS, MESES, PERIODO_VACIO, crearPeriodo, textoPeriodo } from '../modules/subsidios/periodo';
import { AccesoSubsidios, Apartados, Cabecera, ErrorCarga, Tarjeta } from '../modules/subsidios/Compartidos';
import { ALERTAS, DELEGACIONES, descargar, fecha, mesNombre, numero, query, solicitud } from '../modules/subsidios/api';
import type { TipoSubsidio } from '../modules/subsidios/api';

const VACIOS = { desde: '', hasta: '', delegacion: '' };
export function ReportesSubsidios() { return <AccesoSubsidios clave="reportes_subsidios"><SelectorReporte /></AccesoSubsidios>; }
function SelectorReporte() {
  const [tipo, setTipo] = useState<TipoSubsidio>('constancias');
  return <main className="subsidios"><Cabecera /><Apartados tipo={tipo} seleccionar={setTipo} /><Reporte key={tipo} tipo={tipo} /></main>;
}
function Reporte({ tipo }: { tipo: TipoSubsidio }) {
  const cancelaciones = tipo === 'cancelaciones';
  const dialogo = useDialogo();
  const [form, setForm] = useState({ ...VACIOS }), [filtros, setFiltros] = useState({ ...PERIODO_VACIO });
  const [mes, setMes] = useState(''), [anios, setAnios] = useState<number[]>([2026]);
  const [tab, setTab] = useState('resumen'), [page, setPage] = useState(1);
  const [busquedaForm, setBusquedaForm] = useState(''), [busqueda, setBusqueda] = useState('');
  const [resumen, setResumen] = useState<any>(null), [detalle, setDetalle] = useState<any>(null);
  const [busy, setBusy] = useState(true), [detalleBusy, setDetalleBusy] = useState(false);
  const [exportando, setExportando] = useState(false), [pdfBusy, setPdfBusy] = useState(false), [error, setError] = useState(''), [detalleError, setDetalleError] = useState('');
  useEffect(() => {
    const abort = new AbortController(); setBusy(true); setError('');
    solicitud(`/reportes/resumen?${query(filtros, { tipo })}`, { signal: abort.signal })
      .then(r => setResumen(r.data))
      .catch(e => { if (e.name !== 'AbortError') { setError(e.message); setResumen(null); } })
      .finally(() => { if (!abort.signal.aborted) setBusy(false); });
    return () => abort.abort();
  }, [filtros, tipo]);
  useEffect(() => {
    if (tab !== 'detalle') return;
    const abort = new AbortController(); setDetalleBusy(true); setDetalleError(''); setDetalle(null);
    solicitud(`/reportes/detalle?${query(filtros, { tipo, buscar: busqueda, page: String(page), limit: '25' })}`, { signal: abort.signal })
      .then(setDetalle)
      .catch(e => { if (e.name !== 'AbortError') setDetalleError(e.message); })
      .finally(() => { if (!abort.signal.aborted) setDetalleBusy(false); });
    return () => abort.abort();
  }, [filtros, busqueda, page, tab, tipo]);
  function consultar(e: React.FormEvent) {
    e.preventDefault();
    try {
      const periodo = crearPeriodo(form, mes, anios);
      setFiltros(periodo); setPage(1); setBusqueda(''); setBusquedaForm('');
    } catch (e) { void dialogo.avisar({ titulo: 'Revisa el periodo', mensaje: (e as Error).message }); }
  }
  function limpiar() {
    setForm({ ...VACIOS }); setMes(''); setAnios([2026]); setFiltros({ ...PERIODO_VACIO });
    setBusqueda(''); setBusquedaForm(''); setPage(1);
  }
  function avisarFechas() {
    void dialogo.avisar({ titulo: 'Selección por mes completo',
      mensaje: 'Has seleccionado un mes completo. Para elegir fechas Desde y Hasta, pulsa «Quitar mes» o selecciona «Sin selección por mes».' });
  }
  async function exportar() {
    setExportando(true); setError('');
    try { await descargar(`/reportes/exportar?${query(filtros, { tipo, ...(tab === 'detalle' ? { buscar: busqueda } : {}) })}`, `PRISMA_${cancelaciones ? 'Cancelaciones' : 'Constancias'}.xlsx`); }
    catch (e) { setError((e as Error).message); } finally { setExportando(false); }
  }
  async function exportarPdf() {
    setPdfBusy(true); setError('');
    try {
      await descargar(`/reportes/pdf?${query(filtros, { tipo, vista: tab, ...(tab === 'detalle' ? { buscar: busqueda } : {}) })}`, `PRISMA_${cancelaciones ? 'Cancelaciones' : 'Constancias'}_${tab}.pdf`);
    } catch (e) { setError((e as Error).message); } finally { setPdfBusy(false); }
  }
  const filtrosTexto = `${textoPeriodo(filtros)} · ${DELEGACIONES.find(d => d.clave === filtros.delegacion)?.nombre || 'Todas las delegaciones'}`;
  const total = resumen?.total || 0;
  const maxMes = Math.max(1, ...(resumen?.meses || []).map((m: any) => m.total));
  const puedeExportar = tab === 'detalle' ? !detalleBusy && (detalle?.total || 0) > 0 : total > 0;
  const filasDetalle = (detalle?.data || []).flatMap((r: any) => cancelaciones ? r.detalle_referencias.map((d: any, i: number) => ({
    ...r, fila_id: `${r.id}:${i}`, referencia: d.referencia, folio_real_electronico: d.folio_real_electronico,
  })) : [{ ...r, fila_id: r.id }]);
  return <><ErrorCarga mensaje={error} />
    <form className="sub-panel sub-filters no-imprimir" onSubmit={consultar}>
      <div className="sub-filter-heading"><Icono nombre="filtro" size={19} /><strong>Periodo de ingreso</strong><span>Todos los indicadores usan fecha de ingreso.</span></div>
      <div className="sub-filter-grid sub-period-grid">
        <div className="sub-month-selector">
          <label className="sub-label">Mes completo<select aria-label="Mes completo" value={mes} onChange={e => setMes(e.target.value)}><option value="">Sin selección por mes</option>{MESES.map((nombre, i) => <option key={nombre} value={String(i + 1).padStart(2, '0')}>{nombre}</option>)}</select></label>
          <div className="sub-month-years"><fieldset disabled={!mes}><legend>Años</legend>{ANIOS.map(anio => <label key={anio}><input type="checkbox" checked={anios.includes(anio)} onChange={e => setAnios(prev => e.target.checked ? [...prev, anio].sort() : prev.filter(a => a !== anio))} />{anio}</label>)}</fieldset>{mes && <button type="button" className="sub-link-button" onClick={() => setMes('')}>Quitar mes</button>}</div>
        </div>
        {(['desde', 'hasta'] as const).map(campo => <div key={campo} className={`sub-date-slot${mes ? ' sub-date-disabled' : ''}`}><label className="sub-label" htmlFor={`sub-${campo}`}>{campo === 'desde' ? 'Desde' : 'Hasta'}<input id={`sub-${campo}`} type="date" disabled={!!mes} value={form[campo]} min={campo === 'hasta' ? form.desde || undefined : undefined} max={campo === 'desde' ? form.hasta || undefined : undefined} onChange={e => setForm(prev => ({ ...prev, [campo]: e.target.value }))} /></label>{mes && <button type="button" className="sub-date-overlay" aria-label={`Información sobre ${campo === 'desde' ? 'Desde' : 'Hasta'} bloqueado por mes completo`} onClick={avisarFechas} title="Quita la selección por mes para elegir un rango de fechas" />}</div>)}
        <label className="sub-label">Delegación<select aria-label="Delegación" value={form.delegacion} onChange={e => setForm(prev => ({ ...prev, delegacion: e.target.value }))}><option value="">Todas</option>{DELEGACIONES.map(d => <option key={d.clave} value={d.clave}>{d.nombre}</option>)}</select></label>
        <div className="sub-period-hint">{mes ? `Se consultará ${MESES[Number(mes) - 1].toLowerCase()} de ${anios.length ? [...anios].sort().join(', ') : 'los años que selecciones'}. Desde y Hasta están deshabilitados.` : ''}</div>
        <div className="sub-actions"><button type="submit" className="sub-button" disabled={busy}><Icono nombre="buscar" size={17} />Consultar</button><button type="button" className="sub-button sub-secondary" disabled={busy} onClick={limpiar}>Limpiar</button></div>
      </div>
    </form>
    <div className="sub-report-caption"><div><strong>{cancelaciones ? 'Cancelaciones de gravamen' : 'Constancias de propiedad'}</strong><p>{filtrosTexto}</p></div><div className="sub-actions no-imprimir"><button className="sub-button sub-secondary" disabled={busy || !puedeExportar || exportando} onClick={exportar}><Icono nombre="descargar" size={16} />{exportando ? 'Exportando…' : tab === 'detalle' ? 'Excel del detalle' : 'Excel'}</button><button className="sub-button sub-secondary" disabled={busy || !puedeExportar || pdfBusy} onClick={exportarPdf}><Icono nombre="documento" size={16} />{pdfBusy ? 'Generando PDF…' : 'Exportar PDF'}</button></div></div>
    {cancelaciones && <div className="sub-alert sub-info"><Icono nombre="informacion" size={19} /><span>Conteo provisional: un trámite por NCI y delegación. Las referencias adicionales se muestran con advertencia en el detalle y no aumentan el total.</span></div>}
    {busy ? <section className="sub-panel sub-empty" role="status">Consultando solicitudes…</section> : resumen && <>
      <div className="sub-cards"><Tarjeta titulo="Solicitudes únicas" valor={numero(total)} detalle="Total del periodo seleccionado" principal />{resumen.delegaciones.map((d: any) => <Tarjeta key={d.clave} titulo={d.nombre} valor={numero(d.total)} detalle={`${total ? (100 * d.total / total).toLocaleString('es-MX', { maximumFractionDigits: 1 }) : 0}% del periodo`} icono="edificio" />)}</div>
      <div className="sub-data-note"><span>Ingresos presentes: <strong>{fecha(resumen.desde)} — {fecha(resumen.hasta)}</strong></span><span>Última carga: {resumen.ultima_carga ? new Date(resumen.ultima_carga.confirmado_en).toLocaleString('es-MX') : 'Sin cargas confirmadas'}</span></div>
      {!total ? <section className="sub-panel sub-empty"><Icono nombre="buscar" size={34} /><h2>{resumen.ultima_carga ? 'Sin resultados para estos filtros' : 'Todavía no hay datos cargados'}</h2><p>{resumen.ultima_carga ? 'Ajusta el periodo o la delegación. La ausencia de datos no acredita cero trámites.' : `Un usuario con permiso de carga debe importar y confirmar el Excel de ${tipo}.`}</p></section> : <>
      <div className="sub-tabs no-imprimir" role="tablist" aria-label="Vistas del reporte">{[['resumen', 'Resumen mensual'], ['delegaciones', 'Por delegación'], ['detalle', 'Detalle de solicitudes']].map(([k, label]) => <button key={k} role="tab" id={`sub-tab-${k}`} aria-controls={`sub-panel-${k}`} aria-selected={tab === k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>)}</div>
      <section className={`sub-panel${tab !== 'resumen' ? ' sub-hidden-printable' : ''}`} role="tabpanel" aria-labelledby="sub-tab-resumen" id="sub-panel-resumen"><div className="sub-section-title"><Icono nombre="grafica" size={23} /><div><h2>Ingresos por mes</h2><p>Solicitudes únicas; las referencias no multiplican los totales.</p></div></div>
        <div className="sub-legend">{DELEGACIONES.map(d => <span key={d.clave}><i style={{ background: d.color }} />{d.nombre}</span>)}</div>
        <div className="sub-chart" role="img" aria-label="Barras mensuales por delegación. Los valores exactos aparecen en la tabla siguiente.">{resumen.meses.map((m: any) => <div className="sub-chart-row" key={m.mes}><span>{mesNombre(m.mes)}</span><div className="sub-chart-track">{DELEGACIONES.map(d => <div key={d.clave} title={`${d.nombre}: ${numero(m[d.clave])}`} style={{ width: `${100 * m[d.clave] / maxMes}%`, background: d.color }} />)}</div><strong>{numero(m.total)}</strong></div>)}</div>
        <div className="sub-table-wrap"><table><caption className="sub-sr-only">Solicitudes mensuales por delegación</caption><thead><tr><th>Mes de ingreso</th>{DELEGACIONES.map(d => <th className="sub-num" key={d.clave}>{d.nombre}</th>)}<th className="sub-num">Total</th></tr></thead><tbody>{resumen.meses.map((m: any) => <tr key={m.mes}><td className="sub-capitalize">{mesNombre(m.mes)}{m.periodo_parcial && <small className="sub-block">Rango parcial seleccionado</small>}</td>{DELEGACIONES.map(d => <td className="sub-num" key={d.clave}>{numero(m[d.clave])}</td>)}<td className="sub-num"><strong>{numero(m.total)}</strong></td></tr>)}</tbody><tfoot><tr><th>Total</th>{resumen.delegaciones.map((d: any) => <th className="sub-num" key={d.clave}>{numero(d.total)}</th>)}<th className="sub-num">{numero(total)}</th></tr></tfoot></table></div>
        <p className="sub-muted">Último ingreso incluido: {fecha(resumen.hasta)}. Un mes sin registros o con pocos registros puede reflejar una exportación incompleta.</p>
      </section>
      <section className={`sub-panel${tab !== 'delegaciones' ? ' sub-hidden-printable' : ''}`} role="tabpanel" aria-labelledby="sub-tab-delegaciones" id="sub-panel-delegaciones"><h2>Participación por delegación</h2><div className="sub-delegation-list">{resumen.delegaciones.map((d: any, i: number) => <article key={d.clave}><div><strong>{d.nombre}</strong><span>{numero(d.total)} solicitudes · {(100 * d.total / total).toLocaleString('es-MX', { maximumFractionDigits: 1 })}%</span></div><div className="sub-progress"><span style={{ width: `${100 * d.total / total}%`, background: DELEGACIONES[i].color }} /></div></article>)}</div></section>
      {tab === 'detalle' && <section className="sub-panel no-imprimir" role="tabpanel" aria-labelledby="sub-tab-detalle" id="sub-panel-detalle"><div className="sub-section-title"><Icono nombre="lista" size={22} /><div><h2>Detalle de solicitudes</h2><p>{cancelaciones ? 'Busca por NCI dentro del periodo y la delegación consultados. Las filas con advertencia corresponden al mismo trámite.' : 'Busca por solicitud o NCI dentro del periodo y la delegación consultados.'}</p></div></div>
        <form className="sub-detail-search" onSubmit={e => { e.preventDefault(); setPage(1); setBusqueda(busquedaForm.trim()); }}>
          <label className="sub-label">{cancelaciones ? 'Buscar por NCI' : 'Buscar por solicitud o NCI'}<input type="search" maxLength={100} value={busquedaForm} onChange={e => setBusquedaForm(e.target.value)} placeholder={cancelaciones ? 'Escribe el NCI' : 'Escribe el número de solicitud o NCI'} /></label>
          <div className="sub-actions"><button type="submit" className="sub-button" disabled={detalleBusy}><Icono nombre="buscar" size={17} />Buscar</button><button type="button" className="sub-button sub-secondary" disabled={detalleBusy || (!busqueda && !busquedaForm)} onClick={() => { setBusqueda(''); setBusquedaForm(''); setPage(1); }}>Limpiar búsqueda</button></div>
        </form>
        <p className="sub-muted">La búsqueda filtra solo este detalle; los totales del periodo no cambian.{busqueda && <> Resultados para: <strong>{busqueda}</strong>.</>}</p>
        <ErrorCarga mensaje={detalleError} />
        {detalleBusy && <p role="status" className="sub-muted">Buscando solicitudes…</p>}
        <div className="sub-table-wrap"><table aria-busy={detalleBusy}><thead><tr><th>{cancelaciones ? 'NCI' : 'Solicitud / NCI'}</th><th>Delegación</th><th>Ingreso</th><th>Resolución</th><th>Días naturales</th><th>Referencias y observaciones</th></tr></thead><tbody>{filasDetalle.map((r: any) => <tr key={r.fila_id}><td>{cancelaciones ? <><strong className="sub-id">{r.nci}</strong>{r.alertas.includes('varias_referencias') && <span className="sub-nci-warning" role="img" aria-label="NCI con varias referencias: se cuenta un solo trámite" title="NCI con varias referencias: se cuenta un solo trámite"><Icono nombre="alerta" size={18} /></span>}</> : <><strong>{r.llsolicitud}</strong><small className="sub-block sub-id">{r.nci}</small></>}</td><td>{DELEGACIONES.find(d => d.clave === r.delegacion)?.nombre}</td><td className="sub-nowrap">{fecha(r.fecha_ingreso)}</td><td className="sub-nowrap">{fecha(r.fecha_resuelto)}</td><td className="sub-num">{r.alertas.includes('resolucion_anterior') || r.alertas.includes('dias_no_coinciden') ? 'Por revisar' : r.dias_diferencia ?? 'Sin dato'}</td><td><details><summary>{cancelaciones ? r.referencia || 'Sin referencia' : `${numero(r.referencias.length)} referencias`}</summary><div className="sub-ref-list">{(cancelaciones ? (r.referencia ? [r.referencia] : []) : r.referencias).map((s: string) => <code key={s}>{s}</code>)}</div><p>F.R.E.: {r.folio_real_electronico || 'Sin dato'}</p>{r.conceptos.map((s: string) => <p key={s}>{s}</p>)}{r.alertas.map((a: string) => <small className="sub-block" key={a}>{ALERTAS[a] || a}</small>)}</details></td></tr>)}{!detalleBusy && !detalleError && detalle?.total === 0 && <tr><td colSpan={6} className="sub-empty">No hay solicitudes que coincidan con esta búsqueda.</td></tr>}</tbody></table></div><div className="sub-pagination"><button className="sub-button sub-secondary" disabled={page === 1 || detalleBusy} onClick={() => setPage(p => p - 1)}>Anterior</button><span>Página {page} de {Math.max(1, Math.ceil((detalle?.total || 0) / 25))} · {numero(detalle?.total || 0)} solicitudes</span><button className="sub-button sub-secondary" disabled={detalleBusy || page * 25 >= (detalle?.total || 0)} onClick={() => setPage(p => p + 1)}>Siguiente</button></div></section>}
      <section className="sub-panel sub-quality"><h2>Calidad de los datos del periodo</h2><div className="sub-quality-chips">{cancelaciones && <><span>NCI con varias referencias: <strong>{numero(resumen.varias_referencias)}</strong></span><span>NCI con duplicado sin folio absorbido: <strong>{numero(resumen.duplicado_sin_folio)}</strong></span><span>Trámites con referencias sin folio: <strong>{numero(resumen.sin_fre)}</strong></span></>}<span>Sin concepto: <strong>{numero(resumen.sin_concepto)}</strong></span><span>Sin resolución: <strong>{numero(resumen.sin_resolucion)}</strong></span><span>Resolución anterior al ingreso: <strong>{numero(resumen.resolucion_anterior)}</strong></span></div><p className="sub-muted">Las observaciones no eliminan solicitudes del conteo de ingresos. No se calculan montos de subsidio porque la fuente no contiene importes.</p></section>
      </>}
    </>}
  </>;
}
