import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Icono } from '../../components/Icono';
import { periodoTexto } from './periodo';
import type { PeriodoReporte, ReportesApi, VistaPreviaCompleta } from './types';
import { SIN_DATOS_REPORTES, DATOS_CAMBIARON_REPORTES } from './mensajes';
import { ErrorReportes } from '../../services/reportesEstadisticosApi';

interface Props { periodo: PeriodoReporte | null; cliente: ReportesApi; onClose(): void; }
export const VistaCompletaReportes: React.FC<Props> = ({ periodo, cliente, onClose }) => {
  const [vista, setVista] = useState<VistaPreviaCompleta | null>(null);
  const [cargando, setCargando] = useState(false), [descargando, setDescargando] = useState(false);
  const [indice, setIndice] = useState(0), [revision, setRevision] = useState(0);
  const [error, setError] = useState(''), [mensaje, setMensaje] = useState('');
  const descarga = useRef<AbortController | null>(null);
  useEffect(() => {
    const c = new AbortController();
    setVista(null); setError(''); setMensaje(''); setIndice(0); setDescargando(false);
    if (periodo) {
      setCargando(true);
      cliente.generarTodos(periodo, c.signal).then(v => { if (!c.signal.aborted) setVista(v); })
        .catch(() => { if (!c.signal.aborted) setError(SIN_DATOS_REPORTES); })
        .finally(() => { if (!c.signal.aborted) setCargando(false); });
    } else setCargando(false);
    return () => { c.abort(); descarga.current?.abort(); };
  }, [cliente, periodo, revision]);
  const exportar = async () => {
    if (!vista || cargando || descargando) return;
    const c = new AbortController(); descarga.current = c;
    setDescargando(true); setError(''); setMensaje('');
    try {
      const blob = await cliente.exportarTodos(vista, c.signal);
      if (c.signal.aborted) return;
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = `PRISMA_13_reportes_${vista.periodo.desde}_${vista.periodo.hasta}.pdf`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
      setMensaje('PDF completo generado. Revisa las descargas del navegador.');
    } catch (e) {
      if (!c.signal.aborted) { setError(e instanceof ErrorReportes && e.message === DATOS_CAMBIARON_REPORTES ? DATOS_CAMBIARON_REPORTES : SIN_DATOS_REPORTES); setVista(null); }
    } finally { if (!c.signal.aborted) setDescargando(false); }
  };
  const actual = vista?.reportes[indice];
  return <Modal open={!!periodo} title="Vista previa de los 13 reportes" onClose={onClose} width={1200}>
    <div className="re-completo">
      {periodo && <p className="re-nota">Período: {periodoTexto(periodo)}</p>}
      {cargando && <p role="status" className="re-vacio">Preparando los 13 reportes…</p>}
      {error && <div className="re-error" role="alert">{error}</div>}
      {!cargando && !vista && <button type="button" className="re-boton" onClick={() => setRevision(v => v + 1)}>Actualizar vista previa completa</button>}
      {vista && actual && <>
        <div className="re-completo-nav">
          <button type="button" className="re-boton" disabled={!indice || descargando} onClick={() => setIndice(i => i - 1)}>Anterior</button>
          <label>Reporte del PDF completo<select aria-label="Reporte del PDF completo" disabled={descargando} value={indice} onChange={e => setIndice(Number(e.target.value))}>
            {vista.reportes.map((r, i) => <option key={r.id} value={i}>{i + 1}. {r.titulo}</option>)}
          </select></label>
          <button type="button" className="re-boton" disabled={indice === vista.reportes.length - 1 || descargando} onClick={() => setIndice(i => i + 1)}>Siguiente</button>
          <span>{indice + 1} de {vista.reportes.length}</span>
        </div>
        <div className="re-vista"><div className="re-hoja" dangerouslySetInnerHTML={{ __html: actual.svg }} /></div>
      </>}
      <div className="re-completo-acciones"><button type="button" className="re-boton re-primario" disabled={!vista || cargando || descargando} onClick={exportar}>
        <Icono nombre="descargar" size={17} /> {descargando ? 'Generando PDF…' : 'Descargar PDF completo (13 páginas)'}</button></div>
      {mensaje && <p role="status" className="re-mensaje">{mensaje}</p>}
    </div>
  </Modal>;
};
