import React, { useEffect, useState } from 'react';
import { Icono } from '../components/Icono';
import { AccesoSubsidios, Apartados, Cabecera, ErrorCarga, Tarjeta } from '../modules/subsidios/Compartidos';
import { ALERTAS, DELEGACIONES, descargar, fecha, numero, solicitud } from '../modules/subsidios/api';
import type { TipoSubsidio } from '../modules/subsidios/api';

export function CargaSubsidios() { return <AccesoSubsidios clave="carga_datos_subsidios"><SelectorCarga /></AccesoSubsidios>; }
function SelectorCarga() {
  const [tipo, setTipo] = useState<TipoSubsidio>('constancias');
  return <main className="subsidios"><Cabecera carga /><Apartados tipo={tipo} seleccionar={setTipo} /><Carga key={tipo} tipo={tipo} /></main>;
}
function Carga({ tipo }: { tipo: TipoSubsidio }) {
  const cancelaciones = tipo === 'cancelaciones';
  const [archivo, setArchivo] = useState<File | null>(null), [hoja, setHoja] = useState('');
  const [preview, setPreview] = useState<any>(null), [hojas, setHojas] = useState<string[]>([]);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [mensaje, setMensaje] = useState('');
  const [contrato, setContrato] = useState<any>(null), [historial, setHistorial] = useState<any[]>([]);
  const [page, setPage] = useState(1), [siguiente, setSiguiente] = useState(false), [revision, setRevision] = useState(0);
  const [acepta, setAcepta] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    solicitud(`/cargas/contrato?tipo=${tipo}`, { signal: abort.signal }).then(setContrato).catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => abort.abort();
  }, [tipo]);
  useEffect(() => {
    const abort = new AbortController();
    solicitud(`/cargas?page=${page}&tipo=${tipo}`, { signal: abort.signal }).then(r => { setHistorial(r.data); setSiguiente(r.siguiente); })
      .catch(e => { if (e.name !== 'AbortError') setError(e.message); });
    return () => abort.abort();
  }, [page, revision, tipo]);
  function invalidar() { setPreview(null); setAcepta(false); setMensaje(''); }
  async function analizar(e: React.FormEvent) {
    e.preventDefault(); if (!archivo) return;
    setBusy(true); setError(''); setMensaje(''); setAcepta(false); setPreview(null);
    try {
      const fd = new FormData(); fd.append('archivo', archivo); fd.append('tipo', tipo); if (hoja) fd.append('hoja', hoja);
      const r = await solicitud('/cargas/previsualizar', { method: 'POST', body: fd });
      if (r.data.requiere_hoja) { setHojas(r.data.hojas); setMensaje('El libro tiene varias hojas. Selecciona una y vuelve a analizar.'); }
      else { setPreview(r.data); setRevision(v => v + 1); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function confirmar() {
    if (!preview?.id || !acepta) return;
    setBusy(true); setError('');
    try {
      const r = await solicitud(`/cargas/${preview.id}/confirmar`, { method: 'POST' });
      setMensaje(`Carga confirmada: ${numero(r.data.nuevas)} nuevas, ${numero(r.data.actualizadas)} actualizadas y ${numero(r.data.sin_cambio)} sin cambios.`);
      setPreview(null); setAcepta(false); setPage(1); setRevision(v => v + 1);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function descartar(id: string) {
    setBusy(true); setError('');
    try { await solicitud(`/cargas/${id}`, { method: 'DELETE' }); if (preview?.id === id) setPreview(null); setMensaje('Carga cancelada. No se incorporaron datos.'); setRevision(v => v + 1); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const bloqueado = busy || Boolean(preview?.id);
  return <><ErrorCarga mensaje={error} />
    {mensaje && <div className="sub-alert sub-info" role="status"><Icono nombre="informacion" size={19} /><span>{mensaje}</span></div>}
    <div className="sub-load-grid"><section className="sub-panel"><div className="sub-section-title"><span className="sub-step">1</span><div><h2>Selecciona el archivo</h2><p>{cancelaciones ? 'Cancelaciones de gravamen' : 'Constancias de propiedad'} · Excel .xlsx · Máximo 20 MB</p></div></div>
      <form onSubmit={analizar}>
        <label className="sub-file"><Icono nombre="subir" size={30} /><strong>{archivo ? archivo.name : `Seleccionar Excel de ${tipo}`}</strong><span>El archivo se analiza antes de incorporar sus solicitudes.</span><input disabled={bloqueado} required type="file" accept=".xlsx" onChange={e => { invalidar(); setArchivo(e.target.files?.[0] || null); setHoja(''); setHojas([]); }} /></label>
        {hojas.length > 0 && <label className="sub-label">Hoja del libro<select required disabled={bloqueado} value={hoja} onChange={e => { invalidar(); setHoja(e.target.value); }}><option value="">Selecciona una hoja</option>{hojas.map(h => <option key={h}>{h}</option>)}</select></label>}
        <button className="sub-button" disabled={!archivo || bloqueado} type="submit"><Icono nombre="buscar" size={17} />{busy ? 'Procesando…' : 'Analizar y previsualizar'}</button>
      </form></section>
      <aside className="sub-panel sub-contract"><h2>Formato obligatorio</h2><p className="sub-muted">Se validan los {cancelaciones ? 10 : 11} encabezados por nombre; el orden puede cambiar.</p><div className="sub-headers">{contrato?.encabezados?.map((h: string) => <code key={h} title={h}>{h}</code>)}</div><div className="sub-note"><strong>NCI y referencia deben ser texto.</strong><p>Convertirlos a número puede perder dígitos.</p></div><p className="sub-muted">{cancelaciones ? 'Conteo provisional: un trámite por NCI y delegación. Las referencias adicionales no multiplican el total.' : 'Una solicitud puede tener varias referencias; se cuenta una sola vez.'}</p></aside></div>
    {preview && <section className="sub-panel sub-preview"><div className="sub-section-title"><span className="sub-step">2</span><div><h2>{preview.valido ? 'Revisa antes de confirmar' : 'Corrige el archivo'}</h2><p>{preview.valido ? `${fecha(preview.desde)} al ${fecha(preview.hasta)} · Hoja ${preview.hoja}` : 'No se han incorporado solicitudes al reporte.'}</p></div></div>
      {!preview.valido ? <><p role="alert">Se detectaron {numero(preview.errores_total)} errores. Se muestran los primeros 100.</p><div className="sub-table-wrap"><table><thead><tr><th>Fila</th><th>Campo</th><th>Problema</th></tr></thead><tbody>{preview.errores?.map((r: any, i: number) => <tr key={i}><td>{r.fila}</td><td><code>{r.campo}</code></td><td>{r.mensaje}</td></tr>)}</tbody></table></div></> : <>
        <div className="sub-cards"><Tarjeta titulo="Filas del archivo" valor={numero(preview.filas)} /><Tarjeta titulo="Solicitudes únicas" valor={numero(preview.solicitudes)} principal /><Tarjeta titulo="Nuevas" valor={numero(preview.nuevas)} /><Tarjeta titulo="Con cambios" valor={numero(preview.actualizadas)} /><Tarjeta titulo="Sin cambios" valor={numero(preview.sin_cambio)} /></div>
        <p className="sub-muted">{cancelaciones ? `${numero(preview.duplicadas)} filas duplicadas absorbidas (incluye coincidencias sin folio) y ${numero(preview.variantes)} filas adicionales conservadas en el detalle.` : `${numero(preview.duplicadas)} repeticiones idénticas y ${numero(preview.variantes)} filas adicionales por referencia/concepto.`} No aumentan el total de solicitudes.</p>
        <div className="sub-quality-chips">{preview.delegaciones?.map((d: any) => <span key={d.clave}>{d.nombre}: <strong>{numero(d.total)}</strong></span>)}</div>
        <details className="sub-details"><summary>Observaciones de calidad y cambios</summary><div className="sub-quality-chips">{Object.entries(preview.observaciones || {}).map(([k, n]) => <span key={k}>{ALERTAS[k] || k}: <strong>{numero(Number(n))}</strong></span>)}</div>
          {preview.cambios?.map((c: any) => <div key={`${c.delegacion}:${c.solicitud}`} className="sub-change"><strong>Solicitud {c.solicitud} · {DELEGACIONES.find(d => d.clave === c.delegacion)?.nombre}</strong>{c.campos.filter((campo: any) => !['alcance', 'programa', 'cobertura'].includes(campo.campo)).map((campo: any) => <p key={campo.campo}><code>{campo.campo}</code>: {JSON.stringify(campo.anterior)} → {JSON.stringify(campo.nuevo)}</p>)}</div>)}
          {preview.cambios_limitados && <p>Se muestran las primeras 20 solicitudes con cambios. El original y la bitácora conservan el detalle de la carga.</p>}
        </details>
        <label className="sub-accept"><input disabled={busy} type="checkbox" checked={acepta} onChange={e => setAcepta(e.target.checked)} /><span>Revisé las observaciones y los cambios. Confirmo incorporar esta carga.</span></label>
        <div className="sub-actions"><button className="sub-button" disabled={busy || !acepta} onClick={confirmar}><Icono nombre="check" size={17} />{busy ? 'Guardando…' : 'Confirmar carga'}</button><button className="sub-button sub-secondary" disabled={busy} onClick={() => descartar(preview.id)}>Cancelar carga</button></div>
      </>}
    </section>}
    <section className="sub-panel"><div className="sub-section-title"><Icono nombre="historial" size={22} /><div><h2>Historial de cargas</h2><p>Quién cargó cada archivo y qué se incorporó.</p></div></div><div className="sub-table-wrap"><table><thead><tr><th>Archivo / usuario</th><th>Fecha</th><th>Estado</th><th>Solicitudes</th><th>Nuevas</th><th>Actualizadas</th><th>Acciones</th></tr></thead><tbody>{historial.map(r => <tr key={r.id}><td><strong>{r.archivo_nombre}</strong><small className="sub-block">{r.usuario_nombre} · {r.hoja}</small></td><td>{new Date(r.creado_en).toLocaleString('es-MX')}</td><td><span className="sub-badge">{r.estado === 'confirmada' ? 'Confirmada' : 'Vista previa'}</span></td><td>{numero(r.resumen.solicitudes)}</td><td>{numero(r.resumen.nuevas)}</td><td>{numero(r.resumen.actualizadas)}</td><td><div className="sub-actions"><button disabled={busy} className="sub-link-button" onClick={() => { descargar(`/cargas/${r.id}/original`, r.archivo_nombre).catch(e => setError(e.message)); }}>Original</button>{r.estado === 'previsualizada' && <button disabled={busy} className="sub-link-button" onClick={() => descartar(r.id)}>Cancelar carga</button>}</div></td></tr>)}{!historial.length && <tr><td colSpan={7} className="sub-empty">Aún no hay cargas.</td></tr>}</tbody></table></div><div className="sub-pagination"><button className="sub-button sub-secondary" disabled={page === 1 || busy} onClick={() => setPage(p => p - 1)}>Anterior</button><span>Página {page}</span><button className="sub-button sub-secondary" disabled={!siguiente || busy} onClick={() => setPage(p => p + 1)}>Siguiente</button></div></section>
  </>;
}
