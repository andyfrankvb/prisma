import React, { useEffect, useRef, useState } from 'react';
import type { CargaReportesApi, PeriodoCaptura, ReporteManualId, ProgresoConsultaBi } from './types';
import type { ResultadoOrigenBi } from './origen-bi.types';

const REPORTES_BI = new Set(['ciudadano', 'portal-notarios', 'notarios', 'foraneos', 'alertas', 'vivienda']);
interface Props { id: ReporteManualId; periodo: PeriodoCaptura; cliente: Pick<CargaReportesApi, 'origenBi'>; bloqueado?: boolean; onResultado?: (r: ResultadoOrigenBi, signal: AbortSignal) => Promise<string>; onEstadoConsulta?: (ocupado: boolean) => void; }
/** Consulta bajo demanda. No modifica el formulario ni contiene cálculos de negocio. */
export function OrigenBiPanel({ id, periodo, cliente, bloqueado = false, onResultado, onEstadoConsulta }: Props) {
  const [resultado, setResultado] = useState<ResultadoOrigenBi | null>(null), [error, setError] = useState(''), [ocupado, setOcupado] = useState(false);
  const [progreso, setProgreso] = useState<ProgresoConsultaBi | null>(null), [cancelada, setCancelada] = useState(false);
  const solicitud = useRef<AbortController | null>(null);
  const montado = useRef(true);
  const [aplicacion, setAplicacion] = useState('');
  useEffect(() => {
    montado.current = true;
    setResultado(null); setError(''); setOcupado(false); setProgreso(null); setCancelada(false); setAplicacion(''); onEstadoConsulta?.(false);
    return () => { montado.current = false; solicitud.current?.abort(); onEstadoConsulta?.(false); };
  }, [id, periodo.desde, periodo.hasta, cliente, onEstadoConsulta]);
  if (!REPORTES_BI.has(id) || !cliente.origenBi) return null;
  const consultar = async () => {
    if (ocupado || bloqueado || !cliente.origenBi) return;
    const c = new AbortController(); solicitud.current?.abort(); solicitud.current = c;
    setOcupado(true); setError(''); setResultado(null); setProgreso(null); setCancelada(false); setAplicacion(''); onEstadoConsulta?.(true);
    try {
      const r = await cliente.origenBi(id, periodo, c.signal, p => { if (!c.signal.aborted) setProgreso(p); });
      if (!c.signal.aborted) {
        if (r.reporte !== id || r.periodo.desde !== periodo.desde || r.periodo.hasta !== periodo.hasta) throw new Error('La consulta devolvió otro reporte o período. Vuelve a consultar.');
        setResultado(r);
        const aplicado = await onResultado?.(r, c.signal);
        if (!c.signal.aborted && montado.current) setAplicacion(aplicado || '');
      }
    } catch (e) { if (!c.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudo consultar la fuente.'); }
    finally { if (montado.current && solicitud.current === c) { setOcupado(false); onEstadoConsulta?.(false); } }
  };
  return <section className="cr-origen" aria-label="Datos de la fuente para revisión" aria-busy={ocupado}>
    <h3>Datos de la fuente</h3>
    <p>Consulta los totales acumulados hasta la fecha de corte, incluidas las semanas anteriores. La semana seleccionada identifica la edición del reporte.</p>
    <button type="button" disabled={ocupado || bloqueado} onClick={consultar}>{ocupado ? 'Consultando la fuente…' : 'Consultar datos de la API'}</button>
    {ocupado && <>
      <p role="status">{progreso ? `${progreso.pasada === 1 ? 'Extrayendo datos' : 'Comprobando consistencia'} · ${progreso.paginas.toLocaleString('es-MX')} páginas · ${progreso.filasLeidas.toLocaleString('es-MX')} registros revisados.` : 'Preparando consulta…'} El avance no es un total del reporte. Mantén esta pantalla abierta; puedes seguir trabajando en la captura.</p>
      <button type="button" onClick={() => { solicitud.current?.abort(); setOcupado(false); setProgreso(null); setCancelada(true); onEstadoConsulta?.(false); }}>Cancelar consulta</button>
    </>}
    {cancelada && <p role="status">Consulta cancelada. Las cifras guardadas se conservan.</p>}
    {aplicacion && <p className="cr-aviso" role="status">{aplicacion}</p>}
    {error && <p className="cr-error" role="alert">{error}</p>}
    {resultado && <div aria-live="polite">
      <p>Consulta realizada el {new Date(resultado.consultadoEn).toLocaleString('es-MX', { timeZone: 'America/Cancun' })}.</p>
      <p><strong>{resultado.ventanaDatos?.desde
        ? `Acumulado desde ${resultado.ventanaDatos.desde} hasta el corte ${resultado.ventanaDatos.hasta}.`
        : `Acumulado de la fuente disponible hasta el corte ${resultado.periodo.hasta}.`}</strong></p>
      <div className="cr-tabla cr-origen-tabla"><table><thead><tr><th scope="col">Cantidad disponible</th><th scope="col">Resultado</th><th scope="col">Criterio</th></tr></thead>
        <tbody>{resultado.metricas.map(m => <tr key={m.clave}><th scope="row">{m.etiqueta}</th><td>{m.valor === null ? 'Pendiente' : m.valor.toLocaleString('es-MX')}</td><td>{m.criterio}{m.pendiente && <p className="cr-origen-pendiente">{m.pendiente}</p>}</td></tr>)}</tbody>
      </table></div>
      {!!resultado.calidadIdentificadores?.length && <>
        <h3>Revisión de identificadores</h3>
        <div className="cr-tabla cr-origen-tabla"><table><thead><tr>
          <th scope="col">Registros revisados</th><th scope="col">Filas</th><th scope="col">Identificadores únicos</th><th scope="col">Filas con ID numérico</th>
          <th scope="col">Vacíos</th><th scope="col">Inválidos</th><th scope="col">Filas con ID repetido</th><th scope="col">Identificadores con datos diferentes</th>
        </tr></thead><tbody>{resultado.calidadIdentificadores.map(c => <tr key={`${c.columna}:${c.alcance}`}>
          <th scope="row">{c.columna} · {c.alcance === 'fuente' ? 'Fuente completa' : c.alcance === 'acumulado' ? 'Acumulado al corte' : 'Período seleccionado'}</th>
          <td>{c.filas.toLocaleString('es-MX')}</td><td>{c.unicos.toLocaleString('es-MX')}</td><td>{c.numericos.toLocaleString('es-MX')}</td><td>{c.vacios.toLocaleString('es-MX')}</td>
          <td>{c.invalidos.toLocaleString('es-MX')}</td><td>{c.filasRepetidas.toLocaleString('es-MX')}</td><td>{c.entidadesConDatosDistintos.toLocaleString('es-MX')}</td>
        </tr>)}</tbody></table></div>
        <p>Los identificadores numéricos válidos se aceptan. Los vacíos incluidos en el acumulado dejan su conteo pendiente. {id === 'foraneos' ? 'Un mismo NCI con datos diferentes impide sumar sus actos. ' : ''}No se muestran los valores de los identificadores.</p>
      </>}
      <h3>Información pendiente para el reporte</h3><ul>{resultado.pendientes.map(p => <li key={p}>{p}</li>)}</ul>
      <p className="cr-aviso">Consulta de referencia. Las cifras guardadas se conservan hasta que revises, completes y guardes una nueva versión.</p>
    </div>}
  </section>;
}
