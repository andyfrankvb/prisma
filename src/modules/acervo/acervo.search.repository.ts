import { MemoriaAcervo, TurnosAcervo } from './acervo.rendimiento';
import { Knex } from 'knex';
import { consultaInmuebles, CAMPOS_ANTECEDENTE, CriterioRegistral } from './acervo.inmuebles';
import { consultaAntecedentes } from './acervo.antecedentes';
import type { ControlConsultaAcervo } from './acervo.search.cancelacion';
import { AppError } from '../../utils/AppError';
import { AcervoOrigen, ACERVO_DEMO } from './acervo.origin';
import { AcervoStage, FuentesAcervo } from './acervo.stage';
import {
  AcervoBusqueda, AcervoDelegacion, AcervoFolioDetalle, AcervoOrden, AcervoSearchRepository,
  AcervoSugerencia, AntecedenteFiltros, AntecedenteResultado,
  DatosFoliosRpp, InmuebleFiltros, InmuebleResultado, CAMPOS_INMUEBLE,
} from './acervo.search.types';

interface SqlResult<T> { rows: T[]; }
interface BusquedaRow<T> {
  delegacion: AcervoDelegacion | null;
  total_resultados: number;
  total_folios: number;
  resultados: T[];
  total_aproximados: number;
  total_sugeridos_completos?: number;
  total_sugeridos_parciales?: number;
  aproximados: AcervoSugerencia<T>[];
  rpp_ambiguos?: number;
  hay_mas_principales?: boolean;
}
function propietariosSql(fuentes: FuentesAcervo, id: string): string {
  return `coalesce((SELECT jsonb_agg(t.nombre ORDER BY t.nombre, t.id)
    FROM ${fuentes.titulares} t WHERE t.folio_id = ${id}), '[]'::jsonb)`;
}
function inmuebleSql(origen: AcervoOrigen): string {
  return `f.id::text AS folio_id, f.folio, f.folio AS folio_gisnet,
    ${origen.modo === 'copia_local' ? 'f.propietarios' : "'[]'::jsonb"} AS propietarios,
    f.clave_catastral, f.superficie_total::text AS superficie_total,
    f.calle, f.colonia, f.lote, f.manzana, f.colindancias, f.localidad,
    f.no_exterior, f.no_interior, f.super_manzana, f.fraccionamiento,
    f.condominio, f.predio_conocido
    ${origen.modo !== 'demo' ? ', f.unidad_superficie' : ''}`;
}

function antecedenteSql(idFolio = 'f.id'): string {
  return `a.id::text AS antecedente_id, ${idFolio}::text AS folio_id, f.folio,
    a.seccion, a.tomo, a.volumen, a.inscripcion AS registro,
    a.inscripcion_final AS registro_final, a.foja_inicial, a.foja_final, a.acto`;
}

export class PostgresAcervoSearchRepository implements AcervoSearchRepository {
  private readonly memoria = new MemoriaAcervo();
  private readonly turnos = new TurnosAcervo();
  private readonly stage?: AcervoStage;
  constructor(private readonly connection: Knex, private readonly origen: AcervoOrigen = ACERVO_DEMO, stage?: AcervoStage) {
    this.stage = stage ?? (origen.modo === 'servidor' ? new AcervoStage(connection, origen) : undefined);
  }
  private async fuentes(delegacionId: number, folioId?: string): Promise<FuentesAcervo> {
    if (this.stage) return this.stage.fuentes(delegacionId, folioId);
    const esquema = this.origen.esquema;
    return { prefijo: '', folios: esquema + '.folios', titulares: esquema + '.titulares',
      antecedentes: esquema + '.antecedentes', actos: esquema + '.actos', delegaciones: esquema + '.delegaciones',
      vinculos: esquema + '.vinculos_acto_antecedente' };
  }

  private comprobarDelegacion(delegacionId: number): void {
    if (this.origen.modo === 'copia_local' && delegacionId !== 4) {
      throw new AppError('Esta copia local contiene las consultas verificadas de Cozumel. Selecciona Cozumel.', 400);
    }
  }

  async delegaciones(): Promise<AcervoDelegacion[]> {
    if (this.stage) return (await this.stage.catalogo()).map(({ id, nombre, oficina, disponible, rpp_disponible }) => ({ id, nombre, oficina, disponible, rpp_disponible }));
    const result = await this.connection.raw<SqlResult<AcervoDelegacion>>(
      `SELECT id, nombre, oficina ${this.origen.modo === 'copia_local' ? ', disponible' : ''}
        FROM ${this.origen.esquema}.delegaciones ORDER BY id`,
    );
    return result.rows;
  }

  async antecedentes(filtros: AntecedenteFiltros, control?: ControlConsultaAcervo): Promise<AcervoBusqueda<AntecedenteResultado>> {
    if (filtros.alcance !== 'folio') return this.antecedentesPorCampos(filtros, control);
    const criterios = CAMPOS_ANTECEDENTE.flatMap(campo => filtros[campo] !== undefined
      ? [{ campo, valor: String(filtros[campo]) }] : []);
    const pagina = await this.universal<AntecedenteResultado & InmuebleResultado>(
      { ...filtros, orden_por: 'folio' }, criterios, filtros.orden_por, control, true);
    return { ...pagina, unidad_resultado:'antecedentes', resultados: pagina.resultados.map(fila=>({...fila,resumen:{...fila}})),
      aproximados: pagina.aproximados.map(s=>({...s,resultado:{...s.resultado,resumen:{...s.resultado}}})) };
  }

  private async antecedentesPorCampos(filtros: AntecedenteFiltros, control?: ControlConsultaAcervo): Promise<AcervoBusqueda<AntecedenteResultado>> {
    this.comprobarDelegacion(filtros.delegacion_id);
    const fuentes = await this.fuentes(filtros.delegacion_id);
    const { sql, bindings, orden, enriquecer } = consultaAntecedentes(filtros, fuentes);
    const ejecutar = <T>(sentencia: string, params: (string | number)[]) =>
      this.turnos.ejecutar(control, () => control
        ? control.ejecutar<SqlResult<T>>(this.connection, sentencia, params)
        : this.connection.raw<SqlResult<T>>(sentencia, params));
    type Fila = AntecedenteResultado;
    const { rows: [datos] } = await ejecutar<{
      delegacion: AcervoDelegacion | null;
      resultados: Fila[]; sugeridos: Fila[]; numeros: string[];
      total_resultados: number; total_aproximados: number;
    }>(sql, bindings);
    if (!datos?.delegacion) throw new AppError('No se encontró la delegación de Acervo.', 503);
    const sugerencias = (filas: Fila[]): AcervoSugerencia<Fila>[] => filas.map(resultado => ({
      resultado,
      campos_coincidentes: (resultado.coincidencias ?? []).map(c => c.campo),
      campos_diferentes: [],
    }));
    const salida: AcervoBusqueda<Fila> = {
      modo: this.origen.modo, delegacion: datos.delegacion, unidad_resultado: 'antecedentes', alcance_antecedente: 'campos',
      tipo_busqueda: filtros.tipo_busqueda, orden, pagina: filtros.pagina, tamano_pagina: filtros.tamano_pagina,
      paginas_totales: Math.ceil(Math.max(datos.total_resultados, datos.total_aproximados) / filtros.tamano_pagina),
      total_resultados: datos.total_resultados, total_folios: datos.total_resultados,
      total_aproximados: datos.total_aproximados, total_sugeridos_parciales: datos.total_aproximados,
      limite_aproximados: filtros.tamano_pagina, resultados: datos.resultados, aproximados: sugerencias(datos.sugeridos),
      mensaje: datos.total_resultados ? null : 'No hay coincidencias completas en los campos del antecedente.',
    };
    if (!enriquecer || !datos.numeros.length || !fuentes.rpp) return salida;
    control?.avance?.({ ...salida, provisional: true });
    const { rows } = await ejecutar<DatosFoliosRpp & { numero_folio: string }>(
      fuentes.rpp.resumenSql(`q.nu_folio IN (${datos.numeros.map(() => '?::numeric').join(', ')})`), datos.numeros);
    const frePorFolio = new Map(rows.map(r => [r.numero_folio, r]));
    const completar = (fila: Fila): Fila => {
      const fre = frePorFolio.get(fila.folio);
      return { ...fila, folios_rpp: fre?.folios_rpp ?? [], rpp_estado: fre?.rpp_estado ?? 'sin_coincidencia' };
    };
    return { ...salida, resultados: datos.resultados.map(completar), aproximados: sugerencias(datos.sugeridos.map(completar)) };
  }

  async inmuebles(filtros: InmuebleFiltros, control?: ControlConsultaAcervo): Promise<AcervoBusqueda<InmuebleResultado>> {
    const criterios = CAMPOS_INMUEBLE.flatMap(campo => filtros[campo] !== undefined
      ? [{ campo, valor: String(filtros[campo]) }] : []);
    return this.universal<InmuebleResultado>(filtros, criterios, filtros.orden_por, control);
  }

  private async universal<T>(filtros: InmuebleFiltros, criterios: CriterioRegistral[],
    ordenarPor?: AcervoOrden['campo'], control?: ControlConsultaAcervo, antecedente = false): Promise<AcervoBusqueda<T>> {
    if (!criterios.length) throw new AppError('Ingresa al menos un criterio.',400);
    this.comprobarDelegacion(filtros.delegacion_id);
    const { entrega, ...captura } = filtros;
    const clave = JSON.stringify([antecedente, captura, criterios, ordenarPor]);
    const anterior = this.memoria.leer<AcervoBusqueda<T>>(clave);
    if (anterior && (control?.avance || entrega)) return anterior;
    if (entrega === 'principales') {
      return this.turnos.ejecutar(control, () => this.consultar<T>(filtros, criterios, ordenarPor, control, true));
    }
    if (!entrega && control?.avance && this.stage) {
      const primera = await this.turnos.ejecutar(control, () => this.consultar<T>(filtros, criterios, ordenarPor, control, true));
      control.avance(antecedente ? { ...primera, unidad_resultado: 'antecedentes',
        resultados: primera.resultados.map(fila => ({ ...fila, resumen: { ...fila } })) } : primera);
    }
    return this.turnos.ejecutar(control, async () => {
      const guardada = (control?.avance || entrega) && this.memoria.leer<AcervoBusqueda<T>>(clave);
      if (guardada) return guardada;
      const completa = await this.consultar<T>(filtros, criterios, ordenarPor, control, false);
      if ((control?.avance || entrega) && !control?.cancelada) this.memoria.guardar(clave, completa, 60000);
      return completa;
    });
  }

  private async consultar<T>(filtros: InmuebleFiltros, criterios: CriterioRegistral[],
    ordenarPor: AcervoOrden['campo'] | undefined, control: ControlConsultaAcervo | undefined, principales: boolean): Promise<AcervoBusqueda<T>> {
    const fuentes = await this.fuentes(filtros.delegacion_id);
    const {sql,bindings,orden} = consultaInmuebles(filtros,this.origen,fuentes,
      inmuebleSql(this.origen), id=>propietariosSql(fuentes,id),criterios,ordenarPor, principales);
    type Respuesta = SqlResult<BusquedaRow<T>>;
    const respuesta = control ? await control.ejecutar<Respuesta>(this.connection,sql,bindings)
      : await this.connection.raw<Respuesta>(sql,bindings);
    const fila=respuesta.rows[0];
    if(!fila?.delegacion) throw new AppError('No se encontró la delegación de Acervo.',503);
    return {modo:this.origen.modo,delegacion:fila.delegacion,unidad_resultado:'folios',
      ...(principales ? { provisional: true, hay_mas_principales: fila.hay_mas_principales === true } : {}),
      tipo_busqueda:filtros.tipo_busqueda,orden,pagina:filtros.pagina,tamano_pagina:filtros.tamano_pagina,
      paginas_totales:principales ? 0 : Math.ceil(Math.max(fila.total_resultados,fila.total_aproximados)/filtros.tamano_pagina),
      total_resultados:fila.total_resultados,total_folios:fila.total_resultados,resultados:fila.resultados,
      total_aproximados:fila.total_aproximados,limite_aproximados:filtros.tamano_pagina,aproximados:fila.aproximados,
      total_sugeridos_completos:fila.total_sugeridos_completos,
      total_sugeridos_parciales:fila.total_sugeridos_parciales,
      mensaje:principales || fila.total_resultados ? null : fila.rpp_ambiguos ? 'Hay correspondencias ambiguas para este F.R.E.' : 'Sin coincidencias completas.',advertencia_rpp:fila.rpp_ambiguos ? 'Hay correspondencias ambiguas de F.R.E. que deben revisarse.' : null,
      advertencia_cobertura: fuentes.coberturaRestringida
        ? 'La búsqueda abarca los campos autorizados. Hay campos registrales pendientes de permiso de lectura.' : null };
  }

  async detalle(folioId: string, delegacionId: number): Promise<AcervoFolioDetalle | null> {
    this.comprobarDelegacion(delegacionId);
    const fuentes = await this.fuentes(delegacionId, folioId);
    const result = await this.connection.raw<SqlResult<AcervoFolioDetalle>>(`WITH ${fuentes.prefijo}inmueble AS (
      SELECT ${inmuebleSql(this.origen)}, f.delegacion_id FROM ${fuentes.folios} f WHERE f.id = ?::bigint AND f.delegacion_id = ?::smallint
    ), identidad_folio AS (
      SELECT DISTINCT folio_id, folio FROM inmueble
    ), titulares AS (
      SELECT t.id::text AS id, t.nombre, t.vigente FROM ${fuentes.titulares} t
      JOIN identidad_folio i ON t.folio_id = i.folio_id::bigint ORDER BY t.nombre, t.id
    ), antecedentes AS (
      SELECT ${antecedenteSql('f.folio_id')} FROM ${fuentes.antecedentes} a
      JOIN identidad_folio f ON f.folio_id::bigint = a.folio_id
      ORDER BY a.seccion, a.tomo, a.inscripcion, a.id
    ), ${this.origen.modo !== 'demo' ? `vinculos_por_acto AS MATERIALIZED (
      SELECT v.folio_id, v.acto_id, jsonb_agg(v.antecedente_id::text ORDER BY v.antecedente_id) AS antecedentes_ids
      FROM ${fuentes.vinculos} v JOIN identidad_folio i ON v.folio_id=i.folio_id::bigint
      GROUP BY v.folio_id, v.acto_id
    ), ` : ''}actos AS (
      SELECT a.id::text AS id, a.acto, a.descripcion_acto,
        a.fecha_prelacion::text AS fecha_prelacion, a.fecha_registro::text AS fecha_registro,
        a.numero_prelacion, a.numero_consecutivo, a.estatus, a.estatus_movimiento, a.id_movimiento,
        ${this.origen.modo !== 'demo'
          ? "coalesce(v.antecedentes_ids, '[]'::jsonb)"
          : "'[]'::jsonb"} AS antecedentes_ids
      FROM ${fuentes.actos} a JOIN identidad_folio i ON a.folio_id = i.folio_id::bigint
      ${this.origen.modo !== 'demo'
        ? 'LEFT JOIN vinculos_por_acto v ON v.folio_id = a.folio_id AND v.acto_id = a.id' : ''}
      ORDER BY a.fecha_registro ASC NULLS LAST, a.id
    ) ${fuentes.rpp ? `, fre_detalle AS MATERIALIZED (
      ${fuentes.rpp.resumenSql('q.nu_folio IN (SELECT folio::numeric FROM identidad_folio)')}
    )` : ''} SELECT '${this.origen.modo}'::text AS modo,
      jsonb_build_object('id', d.id, 'nombre', d.nombre, 'oficina', d.oficina) AS delegacion,
      (to_jsonb(i)-'delegacion_id')
        ${this.origen.modo !== 'copia_local' ? `|| jsonb_build_object('propietarios', coalesce(
          (SELECT ${this.origen.modo === 'servidor' ? `jsonb_agg(DISTINCT nombre ORDER BY nombre)
            FROM titulares WHERE vigente IS DISTINCT FROM FALSE AND nombre <> ''`
            : 'jsonb_agg(nombre ORDER BY nombre, id::bigint) FROM titulares'}), '[]'::jsonb))` : ''}
        ${fuentes.rpp ? `|| jsonb_build_object('folios_rpp',coalesce(rf.folios_rpp,'[]'::jsonb),
          'rpp_estado',coalesce(rf.rpp_estado,'sin_coincidencia'))` : ''} AS inmueble,
      coalesce((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.nombre, t.id::bigint) FROM titulares t), '[]'::jsonb) AS titulares,
      coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.seccion, a.tomo, a.registro, a.antecedente_id::bigint) FROM antecedentes a), '[]'::jsonb) AS antecedentes,
      coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.fecha_registro ASC NULLS LAST, a.id::bigint) FROM actos a), '[]'::jsonb) AS actos,
      (SELECT count(*)::integer FROM titulares) AS total_titulares,
      (SELECT count(*)::integer FROM antecedentes) AS total_antecedentes,
      (SELECT count(*)::integer FROM actos) AS total_actos
      FROM inmueble i JOIN ${fuentes.delegaciones} d ON d.id = i.delegacion_id
      ${fuentes.rpp ? 'LEFT JOIN fre_detalle rf ON rf.numero_folio=i.folio::numeric' : ''}`, [folioId, delegacionId]);
    const detalle = result.rows[0] ?? null;
    if (detalle) {
      detalle.inmueble.folio_gisnet = detalle.inmueble.folio;
      if (!fuentes.rpp) Object.assign(detalle.inmueble, { folios_rpp: [], rpp_estado: 'no_disponible' });

    }
    return detalle;
  }
}
