import { CATALOGO_REPORTES } from './catalogo';
import { COLORES_REPORTES, IMAGENES_REPORTES, tintaSobreBlanco } from './identidad';
import { FUENTES_REPORTES } from './fuentes';
import { fechaCivil, periodoTexto } from './periodo';
import type { ElementoReporte, FilaCantidad, LienzoReporte, ReporteGenerado } from './types';

const C = {
  vino: COLORES_REPORTES.guinda, oscuro: COLORES_REPORTES.guindaOscuro,
  oro: COLORES_REPORTES.dorado, tinta: COLORES_REPORTES.texto,
  claro: tintaSobreBlanco(COLORES_REPORTES.gris, .14), franja: tintaSobreBlanco(COLORES_REPORTES.gris, .28),
  destacado: tintaSobreBlanco(COLORES_REPORTES.dorado, .12), fondo: tintaSobreBlanco(COLORES_REPORTES.gris, .08),
  sombra: tintaSobreBlanco(COLORES_REPORTES.gris, .5),
};
export const numeroReporte = (n: number) => n.toLocaleString('es-MX');
export const dineroReporte = (n: number) => '$' + n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const porcentajeReporte = (n: number, total: number) => total ? Math.round(n * 100 / total) + '%' : '0%';

export function medirTexto(texto: string, tamano: number, negrita: boolean): number {
  const anchos = FUENTES_REPORTES[negrita ? 'negrita' : 'regular'].anchos;
  return Array.from(texto).reduce((suma, c) => suma + (anchos[c.charCodeAt(0)] ?? anchos[32]), 0) * tamano / 1000;
}
function envolver(texto: string, ancho: number, tamano: number, negrita = false): string[] {
  const lineas: string[] = [];
  let actual = '';
  for (const palabra of texto.split(/\s+/)) {
    if (actual && medirTexto(actual + ' ' + palabra, tamano, negrita) > ancho) { lineas.push(actual); actual = palabra; }
    else actual += (actual ? ' ' : '') + palabra;
  }
  if (actual) lineas.push(actual);
  return lineas;
}

/** La misma escena se dibuja como SVG en la vista y como vectores/texto en PDF. */
export function crearDisenoReporte(reporte: ReporteGenerado): LienzoReporte {
  const def = CATALOGO_REPORTES.find(d => d.id === reporte.id)!;
  const alturas: Record<ReporteGenerado['id'], number> = {
    ciudadano: 640, 'portal-notarios': 730, notarios: 580, foraneos: 620, autoridades: 600,
    alertas: 640, vivienda: 580, pemr: 640, infonavit: 470, cear: 840, catastro: 780, satq: 700, costos: 1390,
  };
  const alto = alturas[reporte.id], elementos: ElementoReporte[] = [];
  const rect = (x: number, y: number, ancho: number, altura: number, color = C.claro, radio = 12) => elementos.push({ tipo: 'rect', x, y, ancho, alto: altura, color, radio });
  const texto = (x: number, y: number, contenido: string | number, tamano = 22, negrita = false, color: string = C.tinta, alinear: 'start' | 'middle' | 'end' = 'start') => {
    elementos.push({ tipo: 'texto', x, y, texto: String(contenido), tamano, negrita, color, alinear });
  };
  const parrafo = (x: number, y: number, contenido: string, ancho: number, tamano = 21, negrita = false, color: string = C.tinta, centro = false) => {
    const lineas = envolver(contenido, ancho, tamano, negrita);
    lineas.forEach((s, i) => texto(x, y + i * tamano * 1.35, s, tamano, negrita, color, centro ? 'middle' : 'start'));
    return lineas.length * tamano * 1.35;
  };
  const icono = (clave: string, x: number, y: number, ancho = 75, altura = 70) => elementos.push({ tipo: 'icono', clave, x, y, ancho, alto: altura });
  const ficha = (x: number, y: number, ancho: number, altura: number, etiqueta: string, valor: string | number, clave?: string, nota?: string, tamano = 43) => {
    rect(x, y, ancho, altura);
    const bordeIcono = clave ? 78 : 0;
    if (clave) icono(clave, x + 10, y + 30, 75, 75);
    const centro = x + bordeIcono + (ancho - bordeIcono) / 2;
    parrafo(centro, y + 25, etiqueta, ancho - bordeIcono - 16, 18, false, C.tinta, true);
    texto(centro, y + 96, valor, tamano, true, C.vino, 'middle');
    if (nota) texto(centro, y + altura - 14, nota, 16, false, C.tinta, 'middle');
  };
  const top = (x: number, y: number, ancho: number, filas: FilaCantidad[], titulo: string, paso = 38) => {
    texto(x + 18, y + 34, titulo, 29, true, C.vino);
    const max = Math.max(1, ...filas.map(f => f.cantidad));
    filas.forEach((f, i) => {
      const yy = y + 73 + i * paso;
      texto(x + 18, yy, `${i + 1}.`, 19, true);
      // Reservar ancho fijo para las cantidades evita que las barras las invadan.
      const etiquetaAncho = ancho * 0.62 - 55;
      let tamano = 19;
      while (medirTexto(f.nombre, tamano, false) > etiquetaAncho && tamano > 14) tamano--;
      texto(x + 45, yy, f.nombre, tamano);
      rect(x + ancho * 0.64, yy - 15, ancho * 0.22, 15, '#FFFFFF', 2);
      if (f.cantidad) rect(x + ancho * 0.64, yy - 15, ancho * 0.22 * f.cantidad / max, 15, C.vino, 2);
      texto(x + ancho - 18, yy, numeroReporte(f.cantidad), 21, true, C.tinta, 'end');
    });
  };
  const lista = (x: number, y: number, puntos: string[], ancho: number, tamano = 21, separacion = 15) => {
    let yy = y;
    for (const punto of puntos) { texto(x, yy, '•', tamano); yy += parrafo(x + 20, yy, punto, ancho - 20, tamano) + separacion; }
  };

  rect(0, 0, 1080, alto, C.fondo, 0);
  rect(26, 29, 1034, alto - 67, C.sombra, 35);
  rect(20, 20, 1040, alto - 66, '#FFFFFF', 34);
  const titulos = def.titulo.split('\n'), cabecera = titulos.length === 1 ? 118 : 145;
  rect(20, 20, 1040, cabecera, C.vino, 34);
  rect(20, 54, 1040, cabecera - 34, C.vino, 0);
  titulos.forEach((s, i) => texto(540, 73 + i * 39, s, titulos.length === 1 ? 43 : 31, true, '#FFFFFF', 'middle'));
  const corteTexto = fechaCivil(reporte.periodo.hasta)!.toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const leyendaFechas = def.alcance === 'Acumulado al corte' ? `ACUMULADO AL ${corteTexto.toUpperCase()}` : `PERÍODO: ${periodoTexto(reporte.periodo).toUpperCase()}`;
  texto(540, 20 + cabecera - 18, leyendaFechas, 16, false, '#FFFFFF', 'middle');
  const y = cabecera + 42;
  const footer = reporte.fuente === 'dummy' ? 'PRISMA · DATOS SIMULADOS · SIN VALIDEZ OFICIAL' : 'PRISMA · REPORTES ESTADÍSTICOS';
  texto(540, alto - 16, footer, 13, true, C.tinta, 'middle');

  switch (reporte.id) {
    case 'ciudadano': {
      const d = reporte.datos;
      ficha(48, y, 318, 137, 'Consultas realizadas', numeroReporte(d.consultas), 'consulta', 'Acumulado al corte', 39);
      ficha(380, y, 312, 137, 'Usuarios totales', numeroReporte(d.usuarios), 'usuarios', 'Desde 14/03/2025', 39);
      ficha(706, y, 326, 137, 'Trámites firmados', porcentajeReporte(d.firmados, d.solicitudes), 'firmados', `${numeroReporte(d.firmados)} de ${numeroReporte(d.solicitudes)}`);
      rect(48, y + 155, 757, 267); top(48, y + 155, 757, d.tramites, 'Top 5 de Trámites');
      rect(821, y + 155, 211, 267, C.destacado);
      texto(926, y + 202, 'Total Top 5', 25, true, C.tinta, 'middle');
      texto(926, y + 370, numeroReporte(d.tramites.reduce((total, fila) => total + fila.cantidad, 0)), 44, true, C.vino, 'middle');
      break;
    }
    case 'portal-notarios': {
      const d = reporte.datos;
      ficha(48, y, 310, 145, 'Consultas realizadas', numeroReporte(d.consultas), 'consulta', 'Acumulado al corte', 38);
      ficha(372, y, 340, 145, 'Notarios registrados', porcentajeReporte(d.registrados, d.universo), 'notarios', `${d.registrados} de ${d.universo} notarios`);
      ficha(727, y, 305, 145, 'Promedio de atención', `${d.diasAtencion} DÍAS`, 'dias', 'Trámites atendidos', 36);
      rect(48, y + 161, 664, 312); top(48, y + 169, 664, d.tramites, 'Top 5 de Trámites', 44);
      ficha(727, y + 161, 305, 145, 'Trámites firmados', porcentajeReporte(d.firmados, d.solicitudes), 'firmados', `${numeroReporte(d.firmados)} de ${numeroReporte(d.solicitudes)}`);
      rect(727, y + 320, 305, 153, C.destacado);
      texto(879, y + 363, 'Total Top 5', 26, true, C.tinta, 'middle');
      texto(879, y + 434, numeroReporte(d.tramites.reduce((total, fila) => total + fila.cantidad, 0)), 49, true, C.vino, 'middle');
      break;
    }
    case 'notarios': {
      const d = reporte.datos;
      [[d.registrados, 'Notarios registrados', 'notarios'], [d.usuarios, 'Usuarios totales', 'usuarios'],
        [d.inscripciones, 'Inscripciones', 'inscripciones'], [d.certificaciones, 'Certificaciones', 'certificaciones']].forEach((a, i) => {
        ficha(48 + i * 249, y, 237, 133, String(a[1]), numeroReporte(Number(a[0])), String(a[2]), undefined, 36);
      });
      rect(48, y + 150, 984, 200);
      rect(48, y + 150, 984, 42, C.franja);
      [110, 240, 763, 926].forEach((x, i) => texto(x, y + 179, ['Notaría', 'Notario', 'Trámites', 'Ubicación'][i], 21, true, C.vino, i === 1 ? 'start' : 'middle'));
      d.listado.forEach((f, i) => {
        const yy = y + 228 + i * 43;
        let nombreTamano = 22, ubicacionTamano = 19;
        while (medirTexto(f.nombre, nombreTamano, false) > 480 && nombreTamano > 16) nombreTamano--;
        while (medirTexto(f.ubicacion, ubicacionTamano, false) > 180 && ubicacionTamano > 12) ubicacionTamano--;
        texto(110, yy, f.numero, 21, true, C.tinta, 'middle'); texto(240, yy, f.nombre, nombreTamano);
        texto(763, yy, numeroReporte(f.tramites), 25, true, C.tinta, 'middle'); texto(926, yy, f.ubicacion, ubicacionTamano, false, C.tinta, 'middle');
      }); break;
    }
    case 'foraneos': {
      const d = reporte.datos;
      rect(48, y, 380, 188);
      texto(134, y + 35, 'Notarios', 19, false, C.tinta, 'middle'); texto(134, y + 61, 'registrados', 19, false, C.tinta, 'middle');
      texto(134, y + 125, d.registrados, 59, true, C.vino, 'middle');
      d.estados.forEach((f, i) => {
        let tamano = 18;
        const ancho = 178 - medirTexto(String(f.cantidad), 21, true) - 10;
        while (medirTexto(`${i + 1}. ${f.nombre}`, tamano, false) > ancho && tamano > 12) tamano--;
        texto(230, y + 32 + i * 31, `${i + 1}. ${f.nombre}`, tamano); texto(408, y + 32 + i * 31, f.cantidad, 21, true, C.tinta, 'end');
      });
      ficha(48, y + 204, 184, 142, 'Inscripciones', numeroReporte(d.inscripciones), undefined, undefined, 37);
      ficha(244, y + 204, 184, 142, 'Certificaciones', numeroReporte(d.certificaciones), undefined, undefined, 37);
      rect(444, y, 588, 346); top(444, y, 588, d.tramites, 'Top 6 de Trámites', 38);
      rect(444, y + 308, 588, 38, C.franja);
      texto(1012, y + 334, `Total general: ${numeroReporte(d.inscripciones + d.certificaciones)}`, 21, true, C.tinta, 'end'); break;
    }
    case 'autoridades': {
      const d = reporte.datos;
      ficha(48, y, 288, 156, 'Usuarios registrados', d.usuarios, 'usuarios');
      ficha(48, y + 171, 288, 156, 'Movimientos registrados', numeroReporte(d.movimientos), 'movimientos');
      rect(352, y, 680, 327);
      texto(495, y + 59, 'Total de', 25, true, C.vino, 'middle'); texto(495, y + 94, 'autoridades', 25, true, C.vino, 'middle');
      icono('autoridades', 387, y + 128, 90, 90); texto(520, y + 214, d.instituciones.length, 81, true, C.vino, 'middle');
      d.instituciones.forEach((s, i) => texto(630, y + 35 + i * 32, `${i + 1}. ${s}`, i > 6 ? 14 : 20)); break;
    }
    case 'alertas': {
      const d = reporte.datos;
      texto(540, y + 14, reporte.fuente === 'dummy' ? 'Precio en UMA (datos de prueba)' : 'Precio en UMA', 23, true, C.tinta, 'middle');
      rect(48, y + 31, 984, 61, C.franja);
      texto(540, y + 72, `${dineroReporte(d.uma)} | ${d.umas} UMA = ${dineroReporte(d.precio)} MXN`, 29, true, C.vino, 'middle');
      ficha(48, y + 110, 235, 142, 'Alertas activas', d.activas, 'alertas');
      ficha(297, y + 110, 235, 142, 'Usuarios registrados', d.usuariosActivos, 'usuarios');
      ficha(548, y + 110, 235, 142, 'Alertas inactivas', d.inactivas, 'alertas');
      ficha(797, y + 110, 235, 142, 'Usuarios inactivos', d.usuariosInactivos, 'usuarios');
      [d.valorActivas, d.valorInactivas].forEach((v, i) => {
        const x = 48 + i * 500; rect(x, y + 269, 484, 115);
        texto(x + 242, y + 302, i === 0 ? 'Valor de propiedades con alertas activas' : 'Valor de propiedades con alertas inactivas', 20, false, C.tinta, 'middle');
        texto(x + 242, y + 353, dineroReporte(v), 33, true, C.vino, 'middle');
      }); break;
    }
    case 'vivienda': {
      const d = reporte.datos;
      ficha(48, y, 355, 144, 'Constancias emitidas', numeroReporte(d.total), 'constancias');
      ficha(48, y + 158, 355, 144, 'Promedio de atención', `${d.diasAtencion} DÍAS`, 'dias', 'Promedio ponderado', 37);
      rect(419, y, 613, 302);
      texto(440, y + 38, 'Delegación', 22, true, C.vino); texto(802, y + 38, 'Total', 22, true, C.vino, 'middle');
      texto(951, y + 30, 'Tiempo', 20, true, C.vino, 'middle'); texto(951, y + 53, 'promedio', 20, true, C.vino, 'middle');
      d.delegaciones.forEach((f, i) => { const yy = y + 101 + i * 52;
        texto(440, yy, `${i + 1}. ${f.nombre}`, 21); texto(802, yy, numeroReporte(f.cantidad), 27, true, C.tinta, 'middle');
        texto(951, yy, `${f.dias} días`, 23, true, C.tinta, 'middle');
      }); break;
    }
    case 'pemr': {
      const d = reporte.datos;
      rect(48, y, 429, 118); texto(262, y + 32, 'Presupuesto', 27, false, C.tinta, 'middle');
      texto(262, y + 88, `$${(d.presupuesto / 1000000).toFixed(1)} MDP`, 48, true, C.vino, 'middle');
      rect(48, y + 134, 429, 218); texto(72, y + 169, 'Objetivo clave', 27, true, C.vino);
      lista(72, y + 205, d.objetivos, 378, 19);
      [d.federal, d.estatal].forEach((v, i) => {
        const yy = y + i * 184; rect(493, yy, 539, 168); icono('presupuesto', 513, yy + 43, 105, 105);
        texto(645, yy + 58, i === 0 ? 'Federal' : 'Estatal', 31, true, C.vino);
        texto(645, yy + 115, dineroReporte(v), 36, true, C.vino);
      }); break;
    }
    case 'infonavit': {
      rect(129, y + 10, 822, 182);
      icono('cancelaciones', 178, y + 47, 117, 117);
      texto(352, y + 68, 'Total de cancelaciones', 30);
      texto(352, y + 133, `${numeroReporte(reporte.datos.cancelaciones)} EMITIDAS`, 51, true, C.vino); break;
    }
    case 'cear': {
      const d = reporte.datos;
      ficha(48, y, 245, 139, 'Libros resguardados', numeroReporte(d.resguardados), 'libros', 'Existencia al cierre', 35);
      ficha(307, y, 245, 139, 'Capacidad total', numeroReporte(d.capacidad), 'capacidad', 'Número de libros', 35);
      rect(568, y, 464, 139); texto(800, y + 38, 'PEM 2025', 29, true, C.vino, 'middle');
      d.pem2025.forEach((f, i) => { texto(587, y + 81 + i * 33, `• Libros ${f.nombre}`, 19); texto(1010, y + 81 + i * 33, numeroReporte(f.cantidad), 25, true, C.vino, 'end'); });
      rect(48, y + 155, 470, 213); texto(283, y + 194, 'PEM 2026', 29, true, C.vino, 'middle');
      d.pem2026.forEach((f, i) => { texto(67, y + 237 + i * 39, `• Libros ${f.nombre}`, 19); texto(498, y + 237 + i * 39, numeroReporte(f.cantidad), 25, true, C.vino, 'end'); });
      ficha(534, y + 155, 239, 213, 'Total proyectado', numeroReporte(d.proyectados), undefined, 'Incluye resguardados', 40);
      ficha(789, y + 155, 243, 213, 'Espacio disponible', numeroReporte(d.disponible), undefined, undefined, 40);
      texto(910, y + 278, 'Capacidad menos existencia', 15, false, C.tinta, 'middle');
      texto(910, y + 310, 'Después del proyecto:', 16, false, C.tinta, 'middle');
      texto(910, y + 340, `${numeroReporte(d.disponibleProyectado)} libros`, 24, true, C.vino, 'middle');
      rect(48, y + 384, 724, 188); texto(410, y + 421, 'CARACTERÍSTICAS CEAR', 27, true, C.vino, 'middle');
      lista(68, y + 458, d.caracteristicas.slice(0, 3), 350, 16, 10);
      lista(427, y + 458, d.caracteristicas.slice(3), 323, 16, 10);
      rect(788, y + 384, 244, 188); texto(910, y + 439, d.archiveros, 45, true, C.vino, 'middle');
      texto(910, y + 474, 'archiveros', 26, false, C.tinta, 'middle');
      texto(910, y + 514, `• ${d.moviles} móviles`, 21, false, C.tinta, 'middle');
      texto(910, y + 545, `• ${d.fijos} fijos`, 21, false, C.tinta, 'middle'); break;
    }
    case 'catastro':
    case 'satq': {
      const d = reporte.datos;
      rect(48, y, 984, 104); parrafo(540, y + 34, d.descripcion, 925, 22, false, C.tinta, true);
      const altura = reporte.id === 'catastro' ? 360 : 326;
      rect(48, y + 120, 492, altura); rect(556, y + 120, 476, altura);
      const titAltura = parrafo(294, y + 160, d.tituloIzquierdo, 452, 24, true, C.vino, true);
      lista(72, y + 174 + titAltura, d.puntos, 440, 21, 18);
      if (d.beneficios) {
        texto(794, y + 160, d.tituloDerecho!, 25, true, C.vino, 'middle');
        lista(578, y + 202, d.beneficios, 430, 21, 18);
      } else parrafo(794, y + 220, d.mensaje!, 406, 24, false, C.tinta, true);
      break;
    }
    case 'costos': {
      const d = reporte.datos;
      rect(48, y, 984, 66, C.oscuro);
      [254, 680, 950].forEach((x, i) => texto(x, y + 43, ['TRÁMITE', 'CONCEPTO', 'COSTO'][i], 25, true, '#FFFFFF', 'middle'));
      d.filas.forEach((f, i) => {
        const yy = y + 78 + i * 112;
        rect(48, yy, 984, 100, i % 2 ? C.fondo : C.claro);
        const titulo = envolver(f.tramite, 356, 21, true);
        titulo.forEach((s, k) => texto(244, yy + 55 - (titulo.length - 1) * 14 + k * 28, s, 21, true, C.vino, 'middle'));
        const concepto = envolver(f.concepto, 380, 20);
        concepto.forEach((s, k) => texto(447, yy + 55 - (concepto.length - 1) * 13 + k * 26, s, 20));
        texto(1007, yy + 61, dineroReporte(f.costo), 29, true, C.vino, 'end');
      }); break;
    }
  }
  // Reservar espacio real para los logotipos conserva el diseño y evita cubrir el título.
  const espacioEncabezado = 136;
  const encabezado: ElementoReporte[] = [
    { tipo: 'rect', x: 0, y: 0, ancho: 1080, alto: espacioEncabezado, color: '#FFFFFF' },
    { tipo: 'icono', clave: 'marca-institucional', x: 48, y: 20, ancho: 420, alto: 102 },
    { tipo: 'icono', clave: 'marca-prisma', x: 722, y: 30, ancho: 310, alto: 82 },
    { tipo: 'rect', x: 48, y: 129, ancho: 984, alto: 2, color: C.oro },
  ];
  return { ancho: 1080, alto: alto + espacioEncabezado, titulo: def.titulo.replace(/\n/g, ' '),
    elementos: [...encabezado, ...elementos.map(e => ({ ...e, y: e.y + espacioEncabezado }))] };
}

function xml(s: string): string { return s.replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!)); }
export function disenoComoSvg(lienzo: LienzoReporte): string {
  const contenido = lienzo.elementos.map(e => {
    if (e.tipo === 'rect') return `<rect x="${e.x}" y="${e.y}" width="${e.ancho}" height="${e.alto}" rx="${e.radio || 0}" fill="${e.color}"/>`;
    if (e.tipo === 'icono') {
      const imagen = IMAGENES_REPORTES[e.clave];
      return `<image href="${xml(imagen.src)}" x="${e.x}" y="${e.y}" width="${e.ancho}" height="${e.alto}" preserveAspectRatio="xMidYMid meet"${imagen.tinte ? ' filter="url(#re-dorado-institucional)"' : ''}><title>${xml(imagen.descripcion)}</title></image>`;
    }
    return `<text x="${e.x}" y="${e.y}" font-size="${e.tamano}" font-weight="${e.negrita ? 700 : 500}" fill="${e.color}" text-anchor="${e.alinear}">${xml(e.texto)}</text>`;
  }).join('');
  const fuentes = `<defs><style>@font-face{font-family:MontserratReporte;font-weight:500;src:url(data:font/ttf;base64,${FUENTES_REPORTES.regular.base64}) format('truetype')}@font-face{font-family:MontserratReporte;font-weight:700;src:url(data:font/ttf;base64,${FUENTES_REPORTES.negrita.base64}) format('truetype')}</style><filter id="re-dorado-institucional" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB"><feFlood flood-color="${C.oro}"/><feComposite in2="SourceGraphic" operator="in"/></filter></defs>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lienzo.ancho} ${lienzo.alto}" width="${lienzo.ancho}" height="${lienzo.alto}" font-family="MontserratReporte, Arial, sans-serif" style="font-kerning:none;font-variant-ligatures:none" role="img" aria-label="${xml(lienzo.titulo)}"><title>${xml(lienzo.titulo)}</title>${fuentes}${contenido}</svg>`;
}
