import { AppError } from '../../utils/AppError';
import { CATALOGO_REPORTES } from './catalogo';
import { columnaBi } from './motor-bi-crudo';
import { crearRevisionIncrementalBi } from './identificadores-bi';
import type { ColumnaBi, ProcesadorBi } from './motor-bi-crudo';
import type { PeriodoReporte } from './types';
import type { ReporteBiId, ResultadoOrigenBi } from './origen-bi';
type Calculos = Pick<ResultadoOrigenBi, 'metricas' | 'pendientes' | 'advertencias' | 'calidadIdentificadores' | 'ventanaDatos'>;

/** Las etiquetas y reglas públicas provienen del cálculo existente; sólo acumula el estado necesario. */
export function crearResumenBi(id: ReporteBiId, periodo: PeriodoReporte, columnas: ColumnaBi[], base: Calculos, diaLocal: (v: unknown) => string, maxEstadoBytes = 128 * 1024 * 1024): ProcesadorBi<Calculos> {
  const fechaNombre = id === 'ciudadano' ? 'fecha_registro' : id === 'portal-notarios' ? 'Fecha de solicitud' : id === 'foraneos' ? 'fcingreso' : id === 'alertas' ? 'fecha_solicitud' : 'fecha_firma';
  const inicio = CATALOGO_REPORTES.find(r => r.id === id)?.inicioAcumulado;
  let estadoBytes = 0, filasSeleccionadas = 0, suma = 0, falloFecha = '', falloSuma = '';
  const reservar = (bytes: number) => { estadoBytes += bytes; if (estadoBytes > maxEstadoBytes) throw new AppError('Los identificadores superan el presupuesto de memoria. No se calcularon resultados parciales.', 502); };
  const etiqueta = (nombre: string) => { try { return columnaBi(columnas, nombre).etiquetaUi; } catch { return undefined; } };
  const fecha = etiqueta(fechaNombre), identificador = etiqueta(id === 'portal-notarios' ? 'Folio de la solicitud' : id === 'alertas' ? 'folio_solicitud' : 'nci');
  const compararFilas = id === 'portal-notarios' || id === 'foraneos';
  const fuente = compararFilas && identificador ? crearRevisionIncrementalBi(identificador, 'fuente', { compararFilas, reservar }) : undefined;
  const acumulado = identificador && id !== 'ciudadano' ? crearRevisionIncrementalBi(identificador, 'acumulado', { compararFilas, reservar }) : undefined;
  const curp = etiqueta('curp'), personas = id === 'alertas' && curp ? crearRevisionIncrementalBi(curp, 'acumulado', { aceptaNumero: false, mayusculas: true, reservar }) : undefined;
  const total = etiqueta('total_por_actos');
  const falloIds = (revision: typeof acumulado) => {
    const q = revision?.calidad;
    return q && (q.vacios || q.invalidos) ? `${q.columna}: ${q.vacios} identificadores vacíos y ${q.invalidos} inválidos en las filas seleccionadas. El conteo queda pendiente para evitar omisiones.` : '';
  };
  return {
    agregar(fila) {
      fuente?.agregar(fila);
      if (!fecha) return;
      let dia: string;
      try { dia = diaLocal(fila[fecha]); } catch (e) { falloFecha ||= e instanceof Error ? e.message : 'Datos insuficientes para este cálculo.'; return; }
      if (dia > periodo.hasta || (inicio && dia < inicio)) return;
      filasSeleccionadas++;
      const primero = acumulado?.agregar(fila);
      personas?.agregar(fila);
      if (id === 'foraneos' && primero && total) {
        const valor = fila[total];
        if (!((typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0) || (typeof valor === 'string' && /^\d+$/.test(valor)))) falloSuma ||= 'Total Por Actos contiene cantidades vacías o inválidas.';
        else {
          const numero = Number(valor);
          if (!Number.isSafeInteger(numero) || !Number.isSafeInteger(suma + numero)) falloSuma ||= 'Total Por Actos excede el rango de conteo admitido.';
          else suma += numero;
        }
      }
    },
    terminar() {
      const valores: Record<string, [number, string]> = {
        usuariosAlCorte: id === 'ciudadano' ? [filasSeleccionadas, ''] : [personas?.calidad.unicos ?? 0, falloIds(personas)],
        solicitudesAlCorte: [acumulado?.calidad.unicos ?? 0, falloIds(acumulado)],
        actosTerminados: [filasSeleccionadas, ''],
        solicitudesTerminadas: [acumulado?.calidad.unicos ?? 0, falloIds(acumulado)],
        solicitudesIngresadas: [acumulado?.calidad.unicos ?? 0, falloIds(acumulado)],
        inscripcionesAlCorte: [acumulado?.calidad.unicos ?? 0, falloIds(acumulado)],
        actosAsociados: [suma, falloIds(acumulado) || (acumulado?.calidad.entidadesConDatosDistintos ? `${acumulado.calidad.entidadesConDatosDistintos} NCI repetidos tienen datos diferentes. La suma de actos queda pendiente hasta confirmar su granularidad.` : falloSuma)],
      };
      return {
        ...base,
        metricas: base.metricas.map(m => {
          if (m.pendiente) return m;
          const [valor, error] = valores[m.clave];
          const pendiente = falloFecha || error || (!Number.isSafeInteger(valor) || valor < 0 ? 'El resultado excede el rango admitido para conteos.' : '');
          return pendiente ? { ...m, valor: null, pendiente } : { ...m, valor };
        }),
        ...(compararFilas ? { calidadIdentificadores: [...(fuente ? [{ ...fuente.calidad }] : []), ...(acumulado && fecha && !falloFecha ? [{ ...acumulado.calidad }] : [])] } : {}),
      };
    },
  };
}
