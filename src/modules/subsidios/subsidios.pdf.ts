import { PDFDocument, PDFPage, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import { readFileSync } from 'fs';
import path from 'path';
import { AppError } from '../../utils/AppError';
import { DELEGACIONES, expandirCancelaciones } from './subsidios.excel';
import type { FiltrosSubsidios } from './subsidios.service';

export type VistaPdf = 'resumen' | 'delegaciones' | 'detalle';
const TITULOS: Record<VistaPdf, string> = {
  resumen: 'Resumen mensual', delegaciones: 'Distribución por delegación', detalle: 'Detalle de solicitudes',
};
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const W = 792, H = 612, M = 36, CW = W - 2 * M, BOTTOM = H - 60;
const WINE = rgb(171 / 255, 10 / 255, 61 / 255), DARK = rgb(68 / 255, 4 / 255, 18 / 255);
const INK = rgb(.24, .22, .21), GRAY = rgb(.45, .43, .40), LIGHT = rgb(.96, .95, .93), BORDER = rgb(.88, .86, .83);
const COLORES = [WINE, rgb(.714, .518, 0), DARK, rgb(.467, .45, .416)];
const numero = (v: any) => Number(v || 0).toLocaleString('es-MX');
const fecha = (v: string | null) => v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : 'Sin dato';
const nombreMes = (v: string) => `${MESES[Number(v.slice(5, 7)) - 1]} ${v.slice(0, 4)}`;

export function validarVistaPdf(v: unknown): VistaPdf {
  if (typeof v !== 'string' || !Object.prototype.hasOwnProperty.call(TITULOS, v)) throw new AppError('Selecciona un apartado válido para el PDF.', 400);
  return v as VistaPdf;
}
export function periodoPdf(f: FiltrosSubsidios): string {
  const periodo = f.mes ? `${MESES[f.mes - 1]} de ${(f.anios || []).join(', ')}` :
    `${f.desde ? fecha(f.desde) : 'Inicio del histórico'} al ${f.hasta ? fecha(f.hasta) : 'último ingreso cargado'}`;
  return `${periodo} | Delegación: ${DELEGACIONES.find(d => d.clave === f.delegacion)?.nombre || 'Todas'}`;
}

/** Texto vectorial, tablas y marcas institucionales. No captura ni imprime el DOM. */
export async function generarPdfSubsidios(vista: VistaPdf, filtros: FiltrosSubsidios, resumen: any, filas: any[] = []): Promise<Uint8Array> {
  const cancelaciones = filtros.tipo === 'cancelaciones';
  const detalle = cancelaciones ? expandirCancelaciones(filas) : filas;
  if (vista === 'detalle' && detalle.length > 20000) throw new AppError('El PDF admite hasta 20,000 filas. Reduce el periodo o descarga el detalle en Excel.', 400);
  const doc = await PDFDocument.create();
  doc.setTitle(`PRISMA - ${cancelaciones ? 'Cancelaciones' : 'Constancias'} - ${TITULOS[vista]}`); doc.setSubject(cancelaciones ? 'Cancelaciones con subsidio; conteo provisional por NCI y delegación.' : 'Constancias con subsidio incorporadas a PRISMA; una solicitud por delegación.'); doc.setAuthor('RPPC - PRISMA'); doc.setCreator('PRISMA'); doc.setProducer('PRISMA');
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  // db/ se incluye en las imágenes API de desarrollo y producción del proyecto.
  const recursos = path.join(process.cwd(), 'db', 'recursos', 'subsidios');
  const prisma = await doc.embedPng(readFileSync(path.join(recursos, 'prisma.png')));
  const rppc = await doc.embedPng(readFileSync(path.join(recursos, 'rppc.png')));
  const generado = new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Cancun' }).format(new Date());
  let page: PDFPage, y = 0;
  const safe = (value: any) => [...String(value ?? '')].map(c => {
    if (c === '\n' || c === '\r') return ' ';
    try { regular.encodeText(c); return c; } catch { return '?'; }
  }).join('');
  function text(value: any, x: number, top: number, size = 9, font: PDFFont = regular, color = INK) {
    page.drawText(safe(value), { x, y: H - top - size, size, font, color });
  }
  function rect(x: number, top: number, width: number, height: number, color: ReturnType<typeof rgb>) {
    page.drawRectangle({ x, y: H - top - height, width, height, color });
  }
  function line(top: number, color = BORDER, width = .7) {
    page.drawLine({ start: { x: M, y: H - top }, end: { x: W - M, y: H - top }, thickness: width, color });
  }
  function wrap(value: any, width: number, size: number, font: PDFFont = regular): string[] {
    const words = safe(value).split(/\s+/); const out: string[] = []; let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= width) { current = candidate; continue; }
      if (current) { out.push(current); current = ''; }
      for (const c of word) {
        if (current && font.widthOfTextAtSize(current + c, size) > width) { out.push(current); current = ''; }
        current += c;
      }
    }
    if (current || !out.length) out.push(current);
    return out;
  }
  function newPage() {
    page = doc.addPage([W, H]);
    const left = prisma.scaleToFit(105, 43), right = rppc.scaleToFit(112, 45);
    page.drawImage(prisma, { x: M, y: H - M - left.height, ...left });
    page.drawImage(rppc, { x: W - M - right.width, y: H - M - right.height, ...right });
    text('REPORTES DE SUBSIDIOS', M + 126, M + 1, 15, bold, DARK);
    text(TITULOS[vista], M + 126, M + 24, 11, bold, WINE);
    const captions = [...(cancelaciones ? ['Cancelaciones de gravamen | Conteo provisional: un trámite por NCI y delegación.'] : []), periodoPdf(filtros), ...(vista === 'detalle' && filtros.buscar ? [`Búsqueda: ${filtros.buscar}`] : [])];
    y = M + 57;
    for (const caption of captions) for (const l of wrap(caption, CW, 8.5)) { text(l, M, y, 8.5, regular, GRAY); y += 11; }
    line(y + 5, WINE, 1.4); y += 18;
  }
  function ensure(height: number) { if (y + height > BOTTOM) newPage(); }
  function note(value: string) {
    const lines = wrap(value, CW, 8); ensure(lines.length * 11 + 12);
    y += 8; for (const l of lines) { text(l, M, y, 8, regular, GRAY); y += 11; }
  }
  function title(value: string) { ensure(30); text(value, M, y, 10.5, bold, DARK); y += 22; }
  function metricas() {
    ensure(64);
    const values = [{ nombre: 'TOTAL DE SOLICITUDES', total: resumen.total }, ...resumen.delegaciones];
    const gap = 8, width = (CW - gap * 4) / 5;
    values.forEach((v, i) => {
      const x = M + i * (width + gap); rect(x, y, width, 52, i === 0 ? DARK : LIGHT);
      text(v.nombre, x + 10, y + 9, i === 0 ? 7 : 8, bold, i === 0 ? rgb(1, 1, 1) : GRAY);
      text(numero(v.total), x + 10, y + 23, 19, bold, i === 0 ? rgb(1, 1, 1) : DARK);
    });
    y += 68;
  }
  interface Col { titulo: string; width: number; right?: boolean; }
  function table(cols: Col[], rows: string[][], section: string, totalRow = false, size = 9, minHeight = 20) {
    const heading = () => {
      title(section); rect(M, y, CW, 24, WINE); let x = M;
      cols.forEach(c => {
        const tw = bold.widthOfTextAtSize(safe(c.titulo), 8);
        text(c.titulo, c.right ? x + c.width - tw - 9 : x + 9, y + 7, 8, bold, rgb(1, 1, 1)); x += c.width;
      }); y += 24;
    };
    ensure(70); heading();
    rows.forEach((row, i) => {
      const isTotal = totalRow && i === rows.length - 1, font = isTotal ? bold : regular;
      const cellLines = cols.map((c, j) => wrap(row[j], c.width - 18, size, font));
      const height = Math.max(minHeight, Math.max(...cellLines.map(v => v.length)) * (size + 2) + 9);
      if (y + height > BOTTOM) { newPage(); heading(); }
      if (isTotal || i % 2 === 0) rect(M, y, CW, height, isTotal ? rgb(.94, .90, .90) : LIGHT);
      let x = M;
      cols.forEach((c, j) => {
        cellLines[j].forEach((l, k) => text(l, c.right ? x + c.width - 9 - font.widthOfTextAtSize(l, size) : x + 9,
          y + 5 + k * (size + 2), size, font, isTotal ? DARK : INK));
        x += c.width;
      });
      y += height; line(y);
    });
  }
  newPage();
  if (vista === 'resumen') {
    metricas();
    const cols = [{ titulo: 'Mes de ingreso', width: 180 }, ...DELEGACIONES.map(d => ({ titulo: d.nombre, width: 108, right: true }))];
    cols.push({ titulo: 'Total', width: 108, right: true });
    // Las seis columnas suman el ancho útil de la hoja (720 pt).
    cols[0].width = 180; cols.slice(1).forEach(c => { c.width = 108; });
    const rows = resumen.meses.map((r: any) => [nombreMes(r.mes), ...DELEGACIONES.map(d => numero(r[d.clave])), numero(r.total)]);
    rows.push(['Total', ...resumen.delegaciones.map((r: any) => numero(r.total)), numero(resumen.total)]);
    table(cols, rows, 'Solicitudes por mes y delegación', true, 9, 19);
    note(`Ingresos presentes en los datos: ${fecha(resumen.desde)} al ${fecha(resumen.hasta)}. Los conteos utilizan fecha de ingreso.`);
  } else if (vista === 'delegaciones') {
    metricas(); title('Participación en el periodo');
    rect(M, y, CW, 25, WINE);
    [['Delegación', 10], ['Solicitudes', 216], ['Participación', 332], ['Distribución', 458]].forEach(([label, x]) => text(label, M + Number(x), y + 7, 8.5, bold, rgb(1, 1, 1)));
    y += 25;
    resumen.delegaciones.forEach((d: any, i: number) => {
      const share = resumen.total ? d.total / resumen.total : 0;
      if (i % 2 === 0) rect(M, y, CW, 45, LIGHT);
      text(d.nombre, M + 10, y + 15, 10, bold);
      text(numero(d.total), M + 216, y + 15, 11, bold, DARK);
      text(`${(share * 100).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`, M + 332, y + 15, 10);
      rect(M + 458, y + 16, 242, 12, BORDER); if (share) rect(M + 458, y + 16, 242 * share, 12, COLORES[i]);
      y += 45; line(y);
    });
    y += 13; text(`Total del periodo: ${numero(resumen.total)} solicitudes`, M, y, 11, bold, DARK); y += 20;
    note(`Ingresos presentes: ${fecha(resumen.desde)} al ${fecha(resumen.hasta)}. La participación corresponde al total del periodo consultado.`);
  } else {
    text(`${numero(filas.length)} solicitudes encontradas`, M, y, 11, bold, DARK); y += 20;
    const rows = detalle.map(r => {
      const revisar = r.alertas.includes('resolucion_anterior') || r.alertas.includes('dias_no_coinciden');
      const refs = r.referencias.length === 1 ? r.referencias[0] : `${numero(r.referencias.length)} referencias`;
      const delegacion = DELEGACIONES.find(d => d.clave === r.delegacion)?.nombre || r.delegacion;
      if (cancelaciones) return [r.nci + (r.alertas.includes('varias_referencias') ? ' *' : ''), delegacion,
        r.folio_real_electronico || 'Sin dato', fecha(r.fecha_ingreso), fecha(r.fecha_resuelto),
        revisar ? 'Revisar' : r.dias_diferencia == null ? 'Sin dato' : String(r.dias_diferencia), refs];
      return [String(r.llsolicitud), r.nci, delegacion,
        fecha(r.fecha_ingreso), fecha(r.fecha_resuelto), revisar ? 'Revisar' : r.dias_diferencia == null ? 'Sin dato' : String(r.dias_diferencia), refs];
    });
    note(cancelaciones ? `${numero(detalle.length)} filas de detalle. * NCI con varias referencias: se cuenta un solo trámite. Las filas sin folio absorbidas no se repiten. Revisar indica inconsistencia temporal.` : 'Días naturales. Revisar indica una inconsistencia temporal. Si hay varias referencias se muestra su cantidad; consulta el listado completo en Excel.');
    table(cancelaciones ? [{ titulo: 'NCI', width: 150 }, { titulo: 'Delegación', width: 100 }, { titulo: 'Folio', width: 137 },
      { titulo: 'Ingreso', width: 74 }, { titulo: 'Resolución', width: 74 }, { titulo: 'Días', width: 45 }, { titulo: 'Referencia', width: 140 }] :
      [{ titulo: 'Solicitud', width: 68 }, { titulo: 'NCI', width: 147 }, { titulo: 'Delegación', width: 120 },
      { titulo: 'Ingreso', width: 90 }, { titulo: 'Resolución', width: 90 }, { titulo: 'Días', width: 60 },
      { titulo: 'Referencias', width: 145 }], rows, cancelaciones ? 'Trámites de cancelación' : 'Solicitudes de constancia', false, 8.5, 23);
    if (!rows.length) note('Sin solicitudes para los filtros seleccionados.');
  }
  const pages = doc.getPages();
  pages.forEach((p, i) => {
    page = p; line(H - 43);
    text(`RPPC - PRISMA | ${generado} | Unidad: ${cancelaciones ? 'NCI por delegación (provisional)' : 'solicitud por delegación'}`, M, H - 34, 7.5, regular, GRAY);
    const label = `Página ${i + 1} de ${pages.length}`;
    text(label, W - M - regular.widthOfTextAtSize(label, 7.5), H - 34, 7.5, regular, GRAY);
  });
  return doc.save();
}
