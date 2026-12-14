import sharp from 'sharp';
import { deflateSync } from 'zlib';
import { IMAGENES_REPORTES } from './identidad';
import { medirTexto } from './diseno';
import { FUENTES_REPORTES } from './fuentes';
import type { LienzoReporte } from './types';

const encoder = new TextEncoder();
const bytes = (s: string) => encoder.encode(s);
const unir = (partes: Uint8Array[]): Uint8Array => {
  const salida = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of partes) { salida.set(p, offset); offset += p.length; }
  return salida;
};
const decimal = (n: number) => Number(n.toFixed(4)).toString();
const color = (hex: string) => [1, 3, 5].map(i => decimal(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ') + ' rg';
const WIN_ANSI: Record<string, number> = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136,
  '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151,
  '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
function textoPdf(s: string): string {
  return '<' + Array.from(s.normalize('NFC')).map(c => {
    const n = WIN_ANSI[c] ?? c.charCodeAt(0);
    // Fallar de forma explícita evita exportar nombres incompletos cuando cambie la fuente.
    if (n > 255) throw new Error('El reporte contiene un carácter que no admite la fuente PDF.');
    return n.toString(16).padStart(2, '0');
  }).join('') + '>';
}
function rectangulo(x: number, y: number, w: number, h: number, r: number): string {
  if (!r) return `${x} ${y} ${w} ${h} re f`;
  r = Math.min(r, w / 2, h / 2);
  const k = r * 0.5522847498, n = decimal;
  return [
    `${n(x + r)} ${n(y)} m ${n(x + w - r)} ${n(y)} l`,
    `${n(x + w - r + k)} ${n(y)} ${n(x + w)} ${n(y + r - k)} ${n(x + w)} ${n(y + r)} c`,
    `${n(x + w)} ${n(y + h - r)} l`,
    `${n(x + w)} ${n(y + h - r + k)} ${n(x + w - r + k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c`,
    `${n(x + r)} ${n(y + h)} l`,
    `${n(x + r - k)} ${n(y + h)} ${n(x)} ${n(y + h - r + k)} ${n(x)} ${n(y + h - r)} c`,
    `${n(x)} ${n(y + r)} l`,
    `${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)} c h f`,
  ].join('\n');
}
async function comprimir(datos: Uint8Array): Promise<{ datos: Uint8Array; filtro: string }> {
  return { datos: deflateSync(datos), filtro: '/Filter /FlateDecode ' };
}
async function leerIcono(clave: string): Promise<{ ancho: number; alto: number; rgb: Uint8Array; alfa: Uint8Array }> {
  const recurso = IMAGENES_REPORTES[clave];
  if (!recurso?.src.startsWith('data:image/png;base64,')) throw new Error('Recurso institucional no disponible.');
  const { data, info } = await sharp(Buffer.from(recurso.src.split(',')[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rgb = new Uint8Array(info.width * info.height * 3), alfa = new Uint8Array(info.width * info.height);
  const tinte = recurso.tinte ? [1, 3, 5].map(i => parseInt(recurso.tinte!.slice(i, i + 2), 16)) : null;
  for (let p = 0; p < alfa.length; p++) {
    rgb[p * 3] = tinte ? tinte[0] : data[p * 4];
    rgb[p * 3 + 1] = tinte ? tinte[1] : data[p * 4 + 1];
    rgb[p * 3 + 2] = tinte ? tinte[2] : data[p * 4 + 2]; alfa[p] = data[p * 4 + 3];
  }
  return { ancho: info.width, alto: info.height, rgb, alfa };
}

/** PDF 1.4 autónomo, con texto seleccionable, figuras vectoriales e iconos originales.
 * No imprime la página web ni introduce librerías en el proyecto existente.
 */
export async function crearPdfReporte(lienzo: LienzoReporte): Promise<Uint8Array> {
  const objetos: Uint8Array[] = [];
  const reservar = () => { objetos.push(new Uint8Array()); return objetos.length; };
  const fijar = (id: number, contenido: string | Uint8Array) => { objetos[id - 1] = typeof contenido === 'string' ? bytes(contenido) : contenido; };
  const stream = (dic: string, contenido: Uint8Array) => unir([bytes(`<< ${dic} /Length ${contenido.length} >>\nstream\n`), contenido, bytes('\nendstream')]);
  const catalogo = reservar(), paginas = reservar(), pagina = reservar(), fuente = reservar(), negrita = reservar(), contenido = reservar();
  // Las fuentes se embeben para que otro equipo conserve la misma tipografía.
  for (const [id, clave] of [[fuente, 'regular'], [negrita, 'negrita']] as const) {
    const f = FUENTES_REPORTES[clave], descriptor = reservar(), archivo = reservar();
    const ttf = Buffer.from(f.base64, 'base64');
    const comprimida = await comprimir(ttf);
    fijar(archivo, stream(`/Length1 ${ttf.length} ${comprimida.filtro}`, comprimida.datos));
    fijar(descriptor, `<< /Type /FontDescriptor /FontName /${f.nombre} /Flags 32 /FontBBox [${f.bbox.join(' ')}] /ItalicAngle 0 /Ascent ${f.ascenso} /Descent ${f.descenso} /CapHeight ${f.mayusculas} /StemV 80 /FontFile2 ${archivo} 0 R >>`);
    fijar(id, `<< /Type /Font /Subtype /TrueType /BaseFont /${f.nombre} /FirstChar 32 /LastChar 255 /Widths [${f.anchos.slice(32).join(' ')}] /FontDescriptor ${descriptor} 0 R /Encoding /WinAnsiEncoding >>`);
  }
  const iconos = new Map<string, { nombre: string; id: number; ancho: number; alto: number }>();
  for (const e of lienzo.elementos) {
    if (e.tipo !== 'icono' || iconos.has(e.clave)) continue;
    const im = await leerIcono(e.clave);
    const alfa = reservar(), imagen = reservar();
    const a = await comprimir(im.alfa), rgb = await comprimir(im.rgb);
    fijar(alfa, stream(`/Type /XObject /Subtype /Image /Width ${im.ancho} /Height ${im.alto} /ColorSpace /DeviceGray /BitsPerComponent 8 ${a.filtro}`, a.datos));
    fijar(imagen, stream(`/Type /XObject /Subtype /Image /Width ${im.ancho} /Height ${im.alto} /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ${alfa} 0 R ${rgb.filtro}`, rgb.datos));
    iconos.set(e.clave, { nombre: 'Im' + iconos.size, id: imagen, ancho: im.ancho, alto: im.alto });
  }
  const horizontal = lienzo.ancho > lienzo.alto;
  const anchoPagina = horizontal ? 792 : 612, altoPagina = horizontal ? 612 : 792;
  const escala = Math.min((anchoPagina - 36) / lienzo.ancho, (altoPagina - 36) / lienzo.alto);
  const x0 = (anchoPagina - lienzo.ancho * escala) / 2, y0 = (altoPagina - lienzo.alto * escala) / 2;
  const comandos = [`q ${decimal(escala)} 0 0 ${decimal(escala)} ${decimal(x0)} ${decimal(y0)} cm`];
  for (const e of lienzo.elementos) {
    if (e.tipo === 'rect') comandos.push(color(e.color), rectangulo(e.x, lienzo.alto - e.y - e.alto, e.ancho, e.alto, e.radio || 0));
    else if (e.tipo === 'texto') {
      const ancho = medirTexto(e.texto, e.tamano, e.negrita);
      const x = e.x - (e.alinear === 'middle' ? ancho / 2 : e.alinear === 'end' ? ancho : 0);
      comandos.push(color(e.color), `BT /${e.negrita ? 'F2' : 'F1'} ${e.tamano} Tf 1 0 0 1 ${decimal(x)} ${decimal(lienzo.alto - e.y)} Tm ${textoPdf(e.texto)} Tj ET`);
    } else {
      const im = iconos.get(e.clave)!;
      const k = Math.min(e.ancho / im.ancho, e.alto / im.alto);
      const w = im.ancho * k, h = im.alto * k;
      const x = e.x + (e.ancho - w) / 2, y = lienzo.alto - e.y - (e.alto + h) / 2;
      comandos.push(`q ${decimal(w)} 0 0 ${decimal(h)} ${decimal(x)} ${decimal(y)} cm /${im.nombre} Do Q`);
    }
  }
  comandos.push('Q');
  fijar(contenido, stream('', bytes(comandos.join('\n'))));
  const xobjects = Array.from(iconos.values()).map(im => `/${im.nombre} ${im.id} 0 R`).join(' ');
  fijar(pagina, `<< /Type /Page /Parent ${paginas} 0 R /MediaBox [0 0 ${anchoPagina} ${altoPagina}] /Resources << /Font << /F1 ${fuente} 0 R /F2 ${negrita} 0 R >> /XObject << ${xobjects} >> >> /Contents ${contenido} 0 R >>`);
  fijar(paginas, `<< /Type /Pages /Kids [${pagina} 0 R] /Count 1 >>`);
  fijar(catalogo, `<< /Type /Catalog /Pages ${paginas} 0 R >>`);
  const info = reservar();
  fijar(info, `<< /Title ${textoPdf(lienzo.titulo)} /Producer (PRISMA - Reportes Estadisticos) >>`);
  const partes: Uint8Array[] = [bytes('%PDF-1.4\n%PRISMA\n')], offsets: number[] = [0];
  let posicion = partes[0].length;
  objetos.forEach((objeto, i) => {
    const p = unir([bytes(`${i + 1} 0 obj\n`), objeto, bytes('\nendobj\n')]);
    offsets.push(posicion); posicion += p.length; partes.push(p);
  });
  const xref = ['xref', `0 ${objetos.length + 1}`, '0000000000 65535 f ',
    ...offsets.slice(1).map(n => `${String(n).padStart(10, '0')} 00000 n `),
    `trailer\n<< /Size ${objetos.length + 1} /Root ${catalogo} 0 R /Info ${info} 0 R >>`,
    `startxref\n${posicion}\n%%EOF\n`].join('\n');
  partes.push(bytes(xref));
  return unir(partes);
}
