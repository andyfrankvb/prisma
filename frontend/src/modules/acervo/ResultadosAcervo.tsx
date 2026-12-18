import { VistaPreviaAcervo, useVistaPreviaAcervo } from './VistaPreviaAcervo';
import React from 'react';
import { Icono } from '../../components/Icono';
import { CLASE_SECUNDARIO } from './CamposAcervo';
import { mostrarDato, mostrarFoliosRpp } from './campos';
import { IconoOrdenAcervo } from './IconoOrdenAcervo';
import { CeldaAcervo } from './CeldaAcervo';
import { superficieFicha } from './MotivosAcervo';
import type {
  AcervoBusqueda, AcervoOrden, CampoOrdenAcervo, AntecedenteResultado, FilaAcervo, InmuebleResultado,
} from './types';

export interface ColumnaAcervo<T> {
  etiqueta: string;
  ordenarPor?: CampoOrdenAcervo;
  numerica?: boolean;
  ancho?: number;
  valor: (fila: T) => string;
}

// La misma anchura fija permite conservar Folio y F.R.E. al desplazar la tabla.
export const ANCHO_FOLIO_ACERVO = 112;

export const COLUMNAS_ANTECEDENTE: ColumnaAcervo<AntecedenteResultado>[] = [
  { etiqueta: 'Folio', ordenarPor: 'folio', valor: (fila) => fila.folio },
  { etiqueta: 'F.R.E.', ordenarPor: 'fre', ancho: 10, numerica: true, valor: (fila) => mostrarFoliosRpp(fila, true) },
  { etiqueta: 'Sección', ancho: 8, numerica: true, valor: (fila) => mostrarDato(fila.seccion) },
  { etiqueta: 'Tomo', ancho: 10, numerica: true, valor: (fila) => mostrarDato(fila.tomo) },
  { etiqueta: 'Volumen', ancho: 10, numerica: true, valor: (fila) => mostrarDato(fila.volumen) },
  { etiqueta: 'Inscripción', ancho: 13, numerica: true, ordenarPor: 'inscripcion', valor: (fila) => mostrarDato(fila.registro) },
  { etiqueta: 'Inscripción final', ancho: 16, numerica: true, ordenarPor: 'inscripcion_final', valor: (fila) => mostrarDato(fila.registro_final) },
  { etiqueta: 'Foja inicial', ancho: 12, numerica: true, ordenarPor: 'foja_inicial', valor: (fila) => mostrarDato(fila.foja_inicial) },
  { etiqueta: 'Foja final', ancho: 12, numerica: true, ordenarPor: 'foja_final', valor: (fila) => mostrarDato(fila.foja_final) },
  { etiqueta: 'Acto', ancho: 9, numerica: true, valor: (fila) => mostrarDato(fila.acto) },
];

export const COLUMNAS_INMUEBLE: ColumnaAcervo<InmuebleResultado>[] = [
  { etiqueta: 'Folio', ordenarPor: 'folio', ancho: 112, valor: f=>f.folio },
  { etiqueta: 'F.R.E.', numerica: true, ordenarPor: 'fre', ancho: 144, valor: f=>mostrarFoliosRpp(f,true) },
  { etiqueta: 'Titulares', ordenarPor: 'propietario', ancho: 300, valor: f=>f.propietarios.join(' · ') || '—' },
  { etiqueta: 'Clave catastral', ordenarPor: 'clave_catastral', ancho: 170, valor: f=>mostrarDato(f.clave_catastral) },
  { etiqueta: 'Superficie total', numerica: true, ordenarPor: 'superficie_total', ancho: 150, valor: f=>superficieFicha(f.superficie_total,f.unidad_superficie) },
  { etiqueta: 'Calle', ordenarPor: 'calle', ancho: 260, valor: f=>mostrarDato(f.calle) },
  { etiqueta: 'No. exterior', numerica: true, ancho: 120, valor: f=>mostrarDato(f.no_exterior) },
  { etiqueta: 'No. interior', numerica: true, ancho: 120, valor: f=>mostrarDato(f.no_interior) },
  { etiqueta: 'Colonia', ordenarPor: 'colonia', ancho: 200, valor: f=>mostrarDato(f.colonia) },
  { etiqueta: 'Lote', numerica: true, ordenarPor: 'lote', ancho: 110, valor: f=>mostrarDato(f.lote) },
  { etiqueta: 'Manzana', numerica: true, ordenarPor: 'manzana', ancho: 120, valor: f=>mostrarDato(f.manzana) },
  { etiqueta: 'Localidad', ordenarPor: 'localidad', ancho: 180, valor: f=>mostrarDato(f.localidad) },
  { etiqueta: 'Supermanzana', numerica: true, ancho: 130, valor: f=>mostrarDato(f.super_manzana) },
  { etiqueta: 'Fraccionamiento', ancho: 210, valor: f=>mostrarDato(f.fraccionamiento) },
  { etiqueta: 'Condominio', ancho: 210, valor: f=>mostrarDato(f.condominio) },
  { etiqueta: 'Predio conocido', ancho: 260, valor: f=>mostrarDato(f.predio_conocido) },
  { etiqueta: 'Colindancias', ancho: 300, valor: f=>mostrarDato(f.colindancias) },
];

export const CLASE_CABECERA = 'acervo-border-0 acervo-border-b acervo-border-solid acervo-border-borde acervo-bg-fondo acervo-px-4 acervo-py-3 acervo-text-center acervo-text-[10px] acervo-font-bold acervo-uppercase acervo-tracking-wide acervo-text-gris acervo-whitespace-nowrap';
export const CLASE_CELDA = 'acervo-border-0 acervo-border-b acervo-border-solid acervo-border-borde/60 acervo-px-4 acervo-py-3 acervo-text-left acervo-text-xs acervo-leading-5 acervo-align-top acervo-text-carbon';
export const CLASE_CELDA_NUMERICA = CLASE_CELDA + ' acervo-celda-numerica';
export const CLASE_CELDA_FOLIO = CLASE_CELDA + ' acervo-celda-folio';

interface TablaProps<T extends FilaAcervo> {
  nombre: string;
  filas: T[];
  columnas: ColumnaAcervo<T>[];
  claveFila: (fila: T) => string;
  onSeleccionar: (fila: T, aproximado: boolean, origen?: HTMLElement) => void;
  sugerida?: boolean;
  seleccionado?: string;
  orden?: AcervoOrden;
  onOrden?: (campo: CampoOrdenAcervo) => void;
  cargando?: boolean;
  anchoMinimo?: number;
  terminos?: string[];
}

const columnaMinima = (etiqueta: string) => Math.min(175, 42 + etiqueta.length * 7);

export function TablaAcervo<T extends FilaAcervo>({
  nombre, filas, columnas, claveFila, onSeleccionar, sugerida = false, seleccionado, orden, onOrden, cargando = false, anchoMinimo = 1000, terminos = [],
}: TablaProps<T>) {
  const previa = useVistaPreviaAcervo();
  React.useEffect(() => { previa.cerrar(); }, [filas, cargando, previa.cerrar]);
  const anchos = columnas.map((c,i)=>i===0 ? ANCHO_FOLIO_ACERVO : i===1 ? 144 : Math.max(116, columnaMinima(c.etiqueta), c.ancho ?? 140));
  return <div className="acervo-tabla-desplazamiento acervo-overflow-x-auto acervo-rounded-b-xl" tabIndex={0} aria-label={'Desplazamiento de ' + nombre}>
    <table aria-label={nombre} className="acervo-tabla-fija acervo-w-full acervo-border-collapse"
      style={{ minWidth: Math.max(anchoMinimo,anchos.reduce((a,b)=>a+b,0)) }}>
      <colgroup>{columnas.map((columna, indice) => <col key={columna.etiqueta}
        style={{ width: anchos[indice] }} />)}</colgroup>
      <thead><tr>{columnas.map((columna) => {
        const campo = columna.ordenarPor;
        const ordenable = Boolean(campo && onOrden);
        const direccion = orden && orden.campo === campo ? orden.direccion : undefined;
        const siguiente = direccion === 'asc' ? 'descendente' : 'ascendente';
        return <th key={columna.etiqueta} scope="col" className={CLASE_CABECERA}
          aria-sort={ordenable ? (direccion === 'asc' ? 'ascending' : direccion === 'desc' ? 'descending' : 'none') : undefined}>
          {ordenable && campo
            ? <button type="button" className="acervo-orden-cabecera" aria-disabled={cargando}
                onClick={() => { if (!cargando) onOrden?.(campo); }}
                aria-label={'Ordenar por ' + columna.etiqueta + ' ' + siguiente}
                title={'Ordenar por ' + columna.etiqueta + ' de ' + (siguiente === 'ascendente' ? 'menor a mayor' : 'mayor a menor')}>
                <span>{columna.etiqueta}</span><IconoOrdenAcervo direccion={direccion} />
              </button>
            : columna.etiqueta}
        </th>;
      })}</tr></thead>
      <tbody>{filas.map((fila) =>
          <tr key={claveFila(fila)} tabIndex={cargando ? -1 : 0}
            aria-describedby={previa.ancla?.fila === fila ? previa.id : undefined}
            onMouseEnter={e => { if (!cargando) previa.programar(fila, e.currentTarget, e.clientX); }}
            onMouseLeave={previa.salir}
            onFocus={e => {
              if (!cargando && e.target === e.currentTarget && e.currentTarget.matches(':focus-visible'))
                previa.programar(fila, e.currentTarget, e.currentTarget.getBoundingClientRect().left + 90);
            }}
            onBlur={previa.cerrar}
            aria-label={'Folio ' + fila.folio} aria-selected={seleccionado === fila.folio_id} aria-disabled={cargando}
            className={'acervo-fila-interactiva ' + (seleccionado === fila.folio_id ? 'acervo-fila-seleccionada' : 'hover:acervo-bg-fondo/70')}
            onClick={(evento) => { if (!cargando) onSeleccionar(fila, sugerida, evento.currentTarget); }}
            onKeyDown={(evento) => {
              if (evento.target === evento.currentTarget && (evento.key === 'Enter' || evento.key === ' ')) {
                evento.preventDefault();
                previa.cerrar();
                if (!cargando) onSeleccionar(fila, sugerida, evento.currentTarget);
              }
            }}>
            {columnas.map((columna, columnaIndice) => <td key={columna.etiqueta} className={columnaIndice === 0 ? CLASE_CELDA_FOLIO : columna.numerica ? CLASE_CELDA_NUMERICA : CLASE_CELDA}>
              <CeldaAcervo valor={columna.valor(fila)} etiqueta={columna.etiqueta} terminos={[...terminos, ...(fila.coincidencias ?? []).map(m => m.criterio ?? '')]}
                deshabilitada={cargando} abrirDetalle={columnaIndice === 0
                  ? origen=>onSeleccionar(fila,sugerida,origen) : undefined}/>

            </td>)}
          </tr>
      )}</tbody>
    </table>
    <VistaPreviaAcervo previa={previa} />
  </div>;
}

interface Props<T extends FilaAcervo> extends Pick<TablaProps<T>, 'columnas' | 'claveFila' | 'onSeleccionar' | 'seleccionado' | 'orden' | 'onOrden' | 'terminos'> {
  resultado: AcervoBusqueda<T> | null;
  cargando: boolean;
  onPagina: (pagina: number) => void;
  onCompletar?: () => void;
  ampliando?: boolean;
  cancelar?: () => void;
  cancelando?: boolean;
  errorCancelacion?: string | null;
}

export function ResultadosAcervo<T extends FilaAcervo>({
  resultado, cargando, ampliando, cancelar, cancelando, errorCancelacion, onPagina, onCompletar, columnas, claveFila, onSeleccionar, seleccionado, orden, onOrden, terminos = [],
}: Props<T>) {
  if (cargando && !resultado) return <div role="status" className="acervo-mt-6 acervo-rounded-xl acervo-border acervo-border-solid acervo-border-borde acervo-bg-white acervo-p-10 acervo-text-center acervo-text-sm acervo-text-gris">Buscando coincidencias…</div>;
  if (!resultado) return <div className="acervo-mt-6 acervo-rounded-xl acervo-border acervo-border-dashed acervo-border-borde acervo-bg-white/70 acervo-p-8 acervo-text-center">
    <div className="acervo-flex acervo-justify-center acervo-text-gris"><Icono nombre="carpeta" size={28} /></div>
    <p className="acervo-mb-1 acervo-mt-3 acervo-text-sm acervo-font-bold acervo-text-carbon">Tus resultados aparecerán aquí</p>
  </div>;

  const antecedentes = resultado.unidad_resultado === 'antecedentes';
  const porCampos = resultado.alcance_antecedente === 'campos';
  const totalPendiente = resultado.provisional && !porCampos;
  const navegarSinTotal = totalPendiente && typeof resultado.hay_mas_principales === 'boolean';
  const haySiguiente = navegarSinTotal ? resultado.hay_mas_principales : resultado.pagina < resultado.paginas_totales;
  const desde = resultado.resultados.length ? (resultado.pagina - 1) * resultado.tamano_pagina + 1 : 0;
  const hasta = desde ? desde + resultado.resultados.length - 1 : 0;
  return <section className="acervo-mt-6 acervo-space-y-4" aria-label="Resultados de la búsqueda" aria-live="polite" aria-busy={cargando}>
    {resultado.advertencia_cobertura && <p role="status" className="acervo-m-0 acervo-text-xs acervo-text-gris">{resultado.advertencia_cobertura}</p>}
    <div className="acervo-rounded-xl acervo-border acervo-border-solid acervo-border-borde acervo-bg-white acervo-shadow-panel">
      <div className="acervo-flex acervo-flex-wrap acervo-items-center acervo-justify-between acervo-gap-3 acervo-px-5 acervo-py-4">
        <div>
          <h2 className="acervo-m-0 acervo-text-sm acervo-font-bold acervo-text-guinda-oscuro">
            {totalPendiente ? `Coincidencias mostradas: ${resultado.resultados.length}` : `Coincidencias en los campos capturados: ${resultado.total_resultados}`}
          </h2>
          <p className="acervo-mb-0 acervo-mt-1 acervo-text-xs acervo-text-gris">
            {antecedentes
              ? porCampos ? 'Un folio por fila. Se muestra el antecedente que coincide con los campos capturados.'
                : 'Un folio por fila. Se muestra su primer antecedente. El detalle conserva los motivos de coincidencia.'
              : 'Folios que contienen todos los criterios en sus datos registrales.'}
          </p>
        </div>
        <span role={cargando ? 'status' : undefined} className="acervo-estado-resultados acervo-rounded-full acervo-bg-fondo acervo-px-3 acervo-py-1.5 acervo-text-[11px] acervo-text-carbon">{cargando ? 'Actualizando…' : resultado.delegacion.nombre}</span>
      </div>
      {resultado.advertencia_rpp && resultado.total_resultados > 0 && <p role="status" className="acervo-m-0 acervo-px-5 acervo-pb-3 acervo-text-xs acervo-text-guinda">{resultado.advertencia_rpp}</p>}
      {resultado.total_resultados === 0
        ? <div className="acervo-border-0 acervo-border-t acervo-border-solid acervo-border-borde acervo-px-5 acervo-py-5">
            <p className="acervo-m-0 acervo-text-xs acervo-font-bold acervo-text-guinda">
              {totalPendiente ? 'Sin filas principales en esta página.' : resultado.mensaje ?? 'NO SE ENCONTRARON DATOS'}
            </p>
          </div>
        : <TablaAcervo nombre={antecedentes ? 'Antecedentes encontrados' : 'Inmuebles encontrados'}
            filas={resultado.resultados} columnas={columnas} claveFila={claveFila} terminos={terminos}
            onSeleccionar={onSeleccionar} seleccionado={seleccionado} orden={resultado.orden ?? orden} onOrden={onOrden} cargando={cargando} anchoMinimo={antecedentes ? 1000 : 1200} />}
      {(navegarSinTotal ? !!desde || resultado.pagina > 1 : !totalPendiente && resultado.paginas_totales > 0) && <div className="acervo-flex acervo-flex-wrap acervo-items-center acervo-justify-between acervo-gap-3 acervo-px-5 acervo-py-3">
        <span className="acervo-text-[11px] acervo-text-gris">{desde
          ? `Principales ${desde}–${hasta}${navegarSinTotal ? '' : ' de ' + resultado.total_resultados}`
          : 'Sin coincidencias principales en esta página.'}</span>
        <nav aria-label="Paginación" className="acervo-flex acervo-items-center acervo-gap-2">
          <button type="button" className={CLASE_SECUNDARIO} disabled={cargando || resultado.pagina <= 1} onClick={() => onPagina(resultado.pagina - 1)} aria-label="Página anterior"><Icono nombre="flechaIzq" size={14} /></button>
          <span className="acervo-text-xs acervo-text-carbon">Página {resultado.pagina}{navegarSinTotal ? '' : ' de ' + resultado.paginas_totales}</span>
          <button type="button" className={CLASE_SECUNDARIO} disabled={cargando || !haySiguiente} onClick={() => onPagina(resultado.pagina + 1)} aria-label="Página siguiente"><Icono nombre="flechaDer" size={14} /></button>
        </nav>
      </div>}
    </div>
    {ampliando && <div className="acervo-flex acervo-items-center acervo-justify-between acervo-gap-3 acervo-px-5 acervo-py-3" role="status">
      <span className="acervo-text-xs acervo-text-gris">{errorCancelacion || (porCampos ? 'Completando F.R.E.…' : 'Calculando el total, completando F.R.E. y buscando sugerencias…')}</span>
      <button type="button" className={CLASE_SECUNDARIO} onClick={cancelar} disabled={cancelando}>
        {cancelando ? 'Cancelando…' : porCampos ? '× Cancelar consulta de F.R.E.' : '× Cancelar sugerencias y conteo'}
      </button>
    </div>}
    {resultado.provisional && !ampliando && !cargando &&
      <div className="acervo-flex acervo-flex-wrap acervo-items-center acervo-justify-between acervo-gap-3 acervo-px-5">
        <p className="acervo-m-0 acervo-text-xs acervo-text-gris" role="status">
          {porCampos ? 'Se conservan las coincidencias. Quedó pendiente la consulta de F.R.E.'
            : 'Quedan pendientes las sugerencias, el conteo total y los F.R.E.'}
        </p>
        {navegarSinTotal && onCompletar &&
          <button type="button" className={CLASE_SECUNDARIO} onClick={onCompletar}>Completar búsqueda de esta página</button>}
      </div>}
    {resultado.aproximados.length > 0 && <div className="acervo-rounded-xl acervo-border acervo-border-solid acervo-border-dorado/40 acervo-bg-white">
      <div className="acervo-px-5 acervo-py-4">
        <h3 className="acervo-m-0 acervo-text-sm acervo-font-bold acervo-text-dorado-oscuro">Resultados Sugeridos: {resultado.total_aproximados}</h3>
      </div>
      <TablaAcervo nombre="Resultados sugeridos" filas={resultado.aproximados.map((item) => item.resultado)}
        columnas={[...columnas.slice(0,2), { etiqueta: 'Coincidencia', ancho: 190, valor: fila =>
          fila.prioridad === 1 ? 'Completa en otro apartado' : 'Parcial o aproximada' }, ...columnas.slice(2)]}
        claveFila={claveFila} onSeleccionar={onSeleccionar} terminos={terminos}
        orden={resultado.orden ?? orden} onOrden={onOrden}
        sugerida seleccionado={seleccionado} cargando={cargando} anchoMinimo={antecedentes ? 1000 : 1200} />
    </div>}
  </section>;
}
