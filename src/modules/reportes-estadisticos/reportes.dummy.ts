import type { DatosPorReporte, FilaCantidad, PeriodoReporte, ReporteGenerado, ReporteId, FuenteReportes } from './types';
import { movimientosDummy, validarPeriodo } from './periodo';

const sumar = (filas: FilaCantidad[]) => filas.reduce((n, f) => n + f.cantidad, 0);
const NOMBRES = ['Certificado de Gravamen', 'Constancia de Propiedad', 'Copias Certificadas', 'Certificado de Historial Registral', 'Constancia de Inscripción'];

/** Única fuente provisional. Los números se calculan desde registros diarios simulados;
 * los presupuestos, tarifas y capacidades son fixtures y nunca se prorratean por fecha.
 * No existe fetch ni conexión a ninguna base de datos dentro de este adaptador.
 */
function datosDummy(id: ReporteId, periodo: PeriodoReporte): DatosPorReporte[ReporteId] {
  const mov = (base: number, semilla = 1, inicio?: string) => movimientosDummy(periodo, base, semilla, inicio);
  const corte = { desde: '2025-03-14', hasta: periodo.hasta };
  const alCorte = (base: number) => movimientosDummy(corte, base, 4);
  const top = (nombres: string[], bases: number[]): FilaCantidad[] => nombres.map((nombre, i) => ({ nombre, cantidad: mov(bases[i], i + 1) })).sort((a, b) => b.cantidad - a.cantidad);
  switch (id) {
    case 'ciudadano': {
      const tramites = top(NOMBRES, [120, 16, 8, 4, 2]);
      return { consultas: mov(800), usuarios: alCorte(30), firmados: sumar(tramites), solicitudes: sumar(tramites) + mov(4, 9), tramites };
    }
    case 'portal-notarios': {
      const tramites = top(['Certificado de Gravamen', 'Primer Aviso Preventivo', 'Segundo Aviso Preventivo', 'Traslativo de Dominio', 'Compraventa con Gravamen'], [65, 44, 32, 10, 8]);
      return { consultas: mov(400), usuarios: 113, registrados: 113, universo: 124, diasAtencion: 11,
        firmados: sumar(tramites), solicitudes: sumar(tramites) + mov(6, 9), tramites };
    }
    case 'notarios': return {
      registrados: 113, usuarios: 113, inscripciones: mov(138), certificaciones: mov(70),
      listado: [49, 30, 68].map((numero, i) => ({ numero, nombre: `Notario de prueba ${i + 1}`,
        tramites: mov(32 - i * 5, i), ubicacion: 'Benito Juárez' })),
    };
    case 'foraneos': {
      const tramites = top([...NOMBRES, 'Adjudicación por Herencia'], [12, 10, 9, 2, 1, 5]);
      const total = sumar(tramites), certificaciones = Math.round(total * 0.4);
      return { registrados: 21, estados: [5, 4, 2, 2, 8].map((cantidad, i) => ({ nombre: ['CDMX', 'Yucatán', 'Puebla', 'Coahuila', 'Otros'][i], cantidad })),
        tramites, inscripciones: total - certificaciones, certificaciones };
    }
    case 'autoridades': return { usuarios: 62, movimientos: mov(14), instituciones: [
      'INSUS', 'INFONAVIT', 'SEFIPLAN', 'SATQ', 'AGEPRO', 'RAN', 'PODER JUDICIAL',
      'INSTITUTO DE REGULARIZACIÓN Y VIVIENDA', 'CATASTRO MUNICIPAL DE BENITO JUÁREZ',
    ] };
    case 'alertas': return { uma: 117.31, umas: 10, precio: Math.round(117.31 * 10 * 100) / 100,
      activas: 84, usuariosActivos: 33, inactivas: 18, usuariosInactivos: 32,
      valorActivas: 1754480570.03, valorInactivas: 2160122860.10 };
    case 'vivienda': {
      const delegaciones = ['Benito Juárez', 'Playa del Carmen', 'Othón P. Blanco', 'Cozumel'].map((nombre, i) => ({
        nombre, cantidad: mov([40, 20, 15, 1][i], i, '2025-08-10'), dias: [5, 8, 8, 7][i],
      }));
      const total = delegaciones.reduce((n, d) => n + d.cantidad, 0);
      return { total, diasAtencion: total ? Math.round(delegaciones.reduce((n, d) => n + d.cantidad * d.dias, 0) / total) : 0, delegaciones };
    }
    case 'pemr': return { federal: 6000000, estatal: 12702230.40, presupuesto: 6000000 + 12702230.40,
      objetivos: ['Validación de imágenes digitales contra físicos y emplayado de libros.', 'Delegaciones: Othón P. Blanco, Benito Juárez y Playa del Carmen.'] };
    case 'infonavit': return { cancelaciones: mov(29, 3, '2026-01-01') };
    case 'cear': {
      const pem2025 = [{ nombre: 'Othón P. Blanco', cantidad: 849 }, { nombre: 'Cozumel', cantidad: 472 }];
      const pem2026 = [{ nombre: 'Benito Juárez', cantidad: 2268 }, { nombre: 'Playa del Carmen', cantidad: 186 }, { nombre: 'Othón P. Blanco', cantidad: 1206 }];
      const resguardados = sumar(pem2025), proyectados = resguardados + sumar(pem2026), capacidad = 6718;
      return { resguardados, capacidad, pem2025, pem2026, proyectados, disponible: capacidad - resguardados,
        disponibleProyectado: capacidad - proyectados, archiveros: 8, moviles: 6, fijos: 2,
        caracteristicas: ['Temperatura y humedad controladas', 'Protección contra incendios', 'Archiveros especializados españoles',
          'Sistema móvil de almacenamiento', 'Protección retardante al fuego'] };
    }
    case 'catastro': return {
      descripcion: 'Benito Juárez se consolida como el primer municipio en operar el trámite de cambio de propietario mediante el Portal de Notarios de SIQROO.',
      tituloIzquierdo: 'PROBLEMÁTICA', puntos: ['Desactualización entre el Registro Público y Catastro por falta de actualización del nuevo propietario.',
        'Diferencias entre la información registral y catastral.', 'Duplicidad de gestiones y retrasos en trámites posteriores.'],
      tituloDerecho: 'BENEFICIOS', beneficios: ['Interoperabilidad segura entre instituciones.', 'Mayor certeza jurídica.',
        'Simplificación de trámites.', 'Transformación digital de procesos.', 'Actualización registral y catastral sincronizada.'],
    };
    case 'satq': return {
      descripcion: 'Intercambio seguro y oportuno de información de avalúos que forman parte de los trámites registrales.',
      tituloIzquierdo: 'FORTALECIMIENTO DE LA GESTIÓN INSTITUCIONAL', puntos: ['Trazabilidad de trámites.', 'Interoperabilidad institucional.',
        'Prevención de información apócrifa.', 'Procesos optimizados.', 'Certeza jurídica.'],
      mensaje: 'El Gobierno del Estado impulsa la modernización institucional mediante la interoperabilidad entre dependencias.',
    };
    case 'costos': return { filas: [
      { tramite: 'INSCRIPCIÓN DE ACTO', concepto: '2. Análisis y calificación de documentos que contengan actos anotables.', costo: 7625 },
      { tramite: 'CANCELACIÓN DE GRAVAMEN INFONAVIT O FOVISSSTE', concepto: '1.5 Cancelación de créditos hipotecarios. Valor de vivienda no mayor a $800,000.', costo: 7625 },
      { tramite: 'FOJAS', concepto: '2.1 Fojas del documento incluyendo anexos (cantidad de fojas).', costo: 23 },
      { tramite: 'HISTORIAL REGISTRAL', concepto: '6. Expedición de constancias de asiento registral.', costo: 587 },
      { tramite: 'CONSTANCIAS DE INSCRIPCIÓN Y DE PROPIEDAD', concepto: '7. Búsquedas para la expedición de constancias de propiedad y de no propiedad.', costo: 587 },
      { tramite: 'CERTIFICADO DE LIBRE GRAVAMEN (CLG)', concepto: '5. Expedición de certificados de información o datos que obren en el sistema de registro.', costo: 587 },
      { tramite: 'COPIAS CERTIFICADAS POR HOJA', concepto: '4. Copias certificadas de actos que obran en el programa informático, por hoja.', costo: 235 },
      { tramite: '1ER Y 2DO AVISO PREVENTIVO', concepto: '3. Primer aviso preventivo con vigencia de 30 días o segundo aviso preventivo.', costo: 1408 },
      { tramite: 'ALERTA INMOBILIARIA', concepto: '16. Servicio de alertas registrales inmobiliarias por folio electrónico por 12 meses.', costo: 1173.10 },
    ] };
  }
}

export const fuenteReportesDummy: FuenteReportes = {
  async generar(id, periodo, signal) {
    signal?.throwIfAborted();
    const error = validarPeriodo(periodo);
    if (error) throw new Error(error);
    // Una nueva petición obtiene datos nuevos, sin compartir objetos mutables entre vistas.
    const datos = datosDummy(id, periodo);
    signal?.throwIfAborted();
    return { id, periodo: { ...periodo }, fuente: 'dummy', datos } as ReporteGenerado;
  },
};
