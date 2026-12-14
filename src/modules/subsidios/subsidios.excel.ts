import ExcelJS from 'exceljs';
import { createHash } from 'crypto';

export const ENCABEZADOS = ['llsolicitud', 'llacto', 'delegacion', 'nci', 'folio_real_electronico',
  'dsacto', 'fecha_ingreso', 'fecha_resuelto', 'dias_diferencia', 'referencia', 'concepto_encontrado'] as const;
export const ENCABEZADOS_CANCELACIONES = ['delegacion', 'nci', 'folio_registral_electronico', 'acto',
  'descripcion_acto', 'fecha_ingreso', 'fecha_resuelto', 'dias_diferencia', 'referencia', 'concepto_encontrado'] as const;
export type TipoSubsidio = 'constancias' | 'cancelaciones';
export interface ReferenciaCancelacion { referencia: string | null; folio_real_electronico: string | null; conceptos: string[]; }
export const DELEGACIONES = [
  { clave: 'chetumal', origen: 'Othón P Blanco', nombre: 'Chetumal' },
  { clave: 'cancun', origen: 'Benito Juárez', nombre: 'Cancún' },
  { clave: 'playa_del_carmen', origen: 'Playa del Carmen', nombre: 'Playa del Carmen' },
  { clave: 'cozumel', origen: 'Cozumel', nombre: 'Cozumel' },
];
export interface SolicitudSubsidio {
  delegacion: string; llsolicitud: number | null; llacto: number | null; nci: string;
  folio_real_electronico: string | null; dsacto: string;
  fecha_ingreso: string; fecha_resuelto: string | null; dias_diferencia: number | null;
  referencias: string[]; conceptos: string[]; filas: number[]; alertas: string[];
  tipo?: TipoSubsidio; codigo_acto?: string; detalle_referencias?: ReferenciaCancelacion[];
}
export interface ResultadoExcel {
  hoja: string; hojas: string[]; requiere_hoja?: boolean; valido: boolean;
  filas: number; solicitudes: SolicitudSubsidio[];
  duplicadas: number; variantes: number;
  errores: { fila: number; campo: string; mensaje: string }[]; errores_total: number;
  observaciones: Record<string, number>;
}
export function hash(value: unknown): string {
  return createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
}
export const claveSolicitud = (r: Pick<SolicitudSubsidio, 'delegacion' | 'llsolicitud'> & Partial<SolicitudSubsidio>) =>
  r.tipo === 'cancelaciones' ? `cancelaciones:${r.delegacion}:${r.nci}` : `${r.delegacion}:${r.llsolicitud}`;

/** Regla provisional acordada: un trámite por NCI y delegación. Conserva las
 * referencias para el detalle; una fila sin folio queda absorbida únicamente
 * cuando existe el MISMO NCI/referencia con folio. El original nunca se altera. */
export function normalizarCancelacion(r: SolicitudSubsidio, anterior?: any): SolicitudSubsidio {
  const originales: ReferenciaCancelacion[] = [...(anterior?.detalle_referencias || []), ...(r.detalle_referencias || [])];
  const porReferencia = new Map<string | null, ReferenciaCancelacion[]>();
  for (const d of originales) {
    const grupo = porReferencia.get(d.referencia) || []; grupo.push(d); porReferencia.set(d.referencia, grupo);
  }
  const detalle: ReferenciaCancelacion[] = []; let absorbida = false;
  for (const [referencia, grupo] of porReferencia) {
    const folios = [...new Set(grupo.map(d => d.folio_real_electronico).filter(Boolean))] as string[];
    if (referencia && folios.length && grupo.some(d => !d.folio_real_electronico)) absorbida = true;
    // Sin referencia no se puede acreditar la coincidencia: conservar el vacío.
    const destinos = [...folios, ...((!folios.length || (!referencia && grupo.some(d => !d.folio_real_electronico))) ? [null] : [])];
    for (const folio of destinos) {
      const matching = grupo.filter(d => d.folio_real_electronico === folio || (referencia && !d.folio_real_electronico));
      detalle.push({ referencia, folio_real_electronico: folio,
        conceptos: [...new Set(matching.flatMap(d => d.conceptos))].sort() });
    }
  }
  detalle.sort((a, b) => `${a.referencia || ''}:${a.folio_real_electronico || ''}`.localeCompare(`${b.referencia || ''}:${b.folio_real_electronico || ''}`));
  const folios = [...new Set(detalle.map(d => d.folio_real_electronico).filter(Boolean))];
  const referencias = [...new Set(detalle.map(d => d.referencia).filter(Boolean))] as string[];
  const managed = ['varias_referencias', 'duplicado_sin_folio', 'varios_folios', 'sin_fre', 'sin_referencia', 'sin_concepto'];
  const alertas = r.alertas.filter(a => !managed.includes(a));
  if (referencias.length > 1) alertas.push('varias_referencias');
  if (absorbida || r.alertas.includes('duplicado_sin_folio') || anterior?.alertas?.includes('duplicado_sin_folio')) alertas.push('duplicado_sin_folio');
  if (folios.length > 1) alertas.push('varios_folios');
  if (detalle.some(d => !d.folio_real_electronico)) alertas.push('sin_fre');
  if (detalle.some(d => !d.referencia)) alertas.push('sin_referencia');
  const conceptos = [...new Set(detalle.flatMap(d => d.conceptos))].sort();
  if (!conceptos.length) alertas.push('sin_concepto');
  return { ...r, detalle_referencias: detalle, referencias: referencias.sort(), conceptos,
    folio_real_electronico: folios.length === 1 ? folios[0]! : null, alertas: [...new Set(alertas)].sort() };
}
export function expandirCancelaciones(filas: any[]): any[] {
  return filas.flatMap(r => r.tipo !== 'cancelaciones' ? [r] : r.detalle_referencias.map((d: ReferenciaCancelacion) => ({
    ...r, folio_real_electronico: d.folio_real_electronico, referencias: d.referencia ? [d.referencia] : [], conceptos: d.conceptos,
  })));
}

/** ExcelJS representa fechas Excel con componentes UTC; estos son fechas civiles,
 * no instantes UTC. Serializarlos sin Z conserva el calendario del archivo. */
export function fechaCivil(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime()) || value.getUTCFullYear() < 1900 || value.getUTCFullYear() > 9998) throw new Error('Fecha inválida o fuera de rango (1900–9998).');
    return value.toISOString().slice(0, 23);
  }
  if (typeof value !== 'string') throw new Error('Usa una fecha Excel o texto YYYY-MM-DD HH:mm:ss.');
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?)?$/);
  if (!m) throw new Error('Fecha ambigua. Usa YYYY-MM-DD HH:mm:ss.');
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] || '0', m[5] || '0', m[6] || '0'].map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  if (y < 1900 || y > 9998 || t.getUTCFullYear() !== y || t.getUTCMonth() + 1 !== mo || t.getUTCDate() !== d ||
      t.getUTCHours() !== h || t.getUTCMinutes() !== mi || t.getUTCSeconds() !== s) throw new Error('Fecha inexistente.');
  return `${m[1]}-${m[2]}-${m[3]}T${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}:${String(s).padStart(2, '0')}.${(m[7] || '').padEnd(3, '0')}`;
}
function texto(v: unknown, obligatorio = false): string | null {
  if (v == null || v === '') { if (obligatorio) throw new Error('Dato obligatorio.'); return null; }
  if (typeof v !== 'string') throw new Error('Debe ser texto; no se admiten fórmulas ni objetos.');
  const s = v.trim();
  if (!s) { if (obligatorio) throw new Error('Dato obligatorio.'); return null; }
  if (s.length > 2000) throw new Error('Texto demasiado largo (máximo 2,000 caracteres).');
  return s;
}
function entero(v: unknown, obligatorio = true): number | null {
  if (!obligatorio && (v == null || v === '')) return null;
  if (!(typeof v === 'number' || (typeof v === 'string' && /^-?\d+$/.test(v.trim())))) throw new Error('Debe ser un entero.');
  const n = Number(v);
  if (!Number.isSafeInteger(n) || (obligatorio && n < 1)) throw new Error('Entero fuera de rango.');
  return n;
}
function identificador(v: unknown, obligatorio: boolean): string | null {
  const s = texto(v, obligatorio);
  if (s && !/^\d+$/.test(s)) throw new Error('Identificador inválido: solo dígitos y celda de texto.');
  if (s && s.length > 100) throw new Error('Identificador demasiado largo.');
  return s;
}

/** Limita también el tamaño descomprimido antes de cargar el libro en memoria.
 * Un XLSX pequeño en disco puede contener XML excesivamente comprimido. */
function comprobarZip(buffer: Buffer): void {
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i--)
    if (buffer.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('El archivo no es un libro .xlsx válido.');
  const entries = buffer.readUInt16LE(end + 10), start = buffer.readUInt32LE(end + 16);
  if (entries > 4096 || entries === 65535) throw new Error('El libro tiene demasiados componentes internos.');
  let pos = start, total = 0;
  for (let n = 0; n < entries; n++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) throw new Error('La estructura del libro está dañada.');
    const size = buffer.readUInt32LE(pos + 24); total += size;
    if (size > 64 * 1024 * 1024 || total > 128 * 1024 * 1024) throw new Error('El contenido descomprimido del libro supera el límite permitido. Divide el archivo.');
    pos += 46 + buffer.readUInt16LE(pos + 28) + buffer.readUInt16LE(pos + 30) + buffer.readUInt16LE(pos + 32);
  }
}

export const leerConstancias = (buffer: Buffer, hoja?: string) => leerExcel(buffer, hoja, 'constancias');
export const leerCancelaciones = (buffer: Buffer, hoja?: string) => leerExcel(buffer, hoja, 'cancelaciones');
async function leerExcel(buffer: Buffer, hoja: string | undefined, tipo: TipoSubsidio): Promise<ResultadoExcel> {
  const encabezados: readonly string[] = tipo === 'cancelaciones' ? ENCABEZADOS_CANCELACIONES : ENCABEZADOS;
  const out: ResultadoExcel = { hoja: '', hojas: [], valido: false, filas: 0, solicitudes: [],
    duplicadas: 0, variantes: 0, errores: [], errores_total: 0, observaciones: {} };
  const error = (fila: number, campo: string, mensaje: string) => {
    out.errores_total++; if (out.errores.length < 100) out.errores.push({ fila, campo, mensaje });
  };
  const workbook = new ExcelJS.Workbook();
  try { comprobarZip(buffer); }
  catch (e) { error(0, 'archivo', (e as Error).message); return out; }
  try { await workbook.xlsx.load(buffer as any); }
  catch { error(0, 'archivo', 'No se pudo leer el libro. Sube un archivo .xlsx válido, sin contraseña.'); return out; }
  const sheets = workbook.worksheets.filter(w => w.actualRowCount > 0);
  out.hojas = sheets.map(w => w.name);
  if (sheets.length > 10) { error(0, 'hoja', 'El libro supera las 10 hojas permitidas.'); return out; }
  if (!hoja && sheets.length > 1) { out.requiere_hoja = true; return out; }
  const ws = hoja ? sheets.find(w => w.name === hoja) : sheets[0];
  if (!ws) { error(0, 'hoja', 'No se encontró una hoja de datos.'); return out; }
  out.hoja = ws.name;
  if (ws.rowCount > 100001 || ws.columnCount > 100) {
    error(0, 'archivo', 'Máximo 100,000 filas de datos y 100 columnas físicas.'); return out;
  }
  const positions = new Map<string, number>();
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, i) => {
    const name = typeof cell.value === 'string' ? cell.value.replace(/^\uFEFF/, '').trim() : '';
    if (!name || !encabezados.includes(name)) error(1, String(i), `Encabezado inesperado: ${name || '(sin nombre)'}.`);
    else if (positions.has(name)) error(1, name, 'Encabezado duplicado.');
    else positions.set(name, i);
  });
  for (const h of encabezados) if (!positions.has(h)) error(1, h, 'Falta este encabezado obligatorio.');
  // Una columna con datos pero sin encabezado tampoco puede ignorarse.
  ws.eachRow((r, i) => { if (i > 1) r.eachCell((c, col) => {
    if (c.value != null && ![...positions.values()].includes(col) && !out.errores.some(e => e.campo === `columna ${col}`))
      error(1, `columna ${col}`, 'Columna con datos sin un encabezado válido.');
  }); });
  if (out.errores_total) return out;
  const grouped = new Map<string, SolicitudSubsidio>();
  const cores = new Map<string, string>();
  const exact = new Set<string>();
  ws.eachRow((row, i) => {
    if (i === 1 || !row.actualCellCount) return;
    if (!encabezados.some(h => { const v = row.getCell(positions.get(h)!).value; return v != null && v !== ''; })) return;
    out.filas++;
    const raw = Object.fromEntries(encabezados.map(h => [h, row.getCell(positions.get(h)!).value]));
    const parsed: any = {}; let invalid = false;
    for (const h of encabezados) {
      try {
        if (h === 'llsolicitud' || h === 'llacto') parsed[h] = entero(raw[h]);
        else if (h === 'dias_diferencia') parsed[h] = entero(raw[h], false);
        else if (h === 'nci' || h === 'referencia' || h === 'folio_registral_electronico') parsed[h] = identificador(raw[h], h === 'nci');
        else if (h === 'fecha_ingreso' || h === 'fecha_resuelto') {
          parsed[h] = fechaCivil(raw[h]); if (h === 'fecha_ingreso' && !parsed[h]) throw new Error('Fecha de ingreso obligatoria.');
        } else parsed[h] = texto(raw[h], ['delegacion', 'dsacto', 'acto', 'descripcion_acto'].includes(h));
      } catch (e) { invalid = true; error(i, h, (e as Error).message); }
    }
    if (invalid) return;
    if (tipo === 'cancelaciones') {
      if (parsed.acto !== 'BI38' || parsed.descripcion_acto !== 'Cancelación de gravamen') {
        error(i, 'acto/descripcion_acto', 'Esta carga admite solo Cancelación de gravamen (BI38).'); return;
      }
      Object.assign(parsed, { tipo, llsolicitud: null, llacto: null, codigo_acto: parsed.acto,
        dsacto: parsed.descripcion_acto, folio_real_electronico: parsed.folio_registral_electronico });
      delete parsed.acto; delete parsed.descripcion_acto; delete parsed.folio_registral_electronico;
    } else if (parsed.llacto !== 27 || parsed.dsacto !== 'Constancia de Propiedad') {
      error(i, 'llacto/dsacto', 'Esta carga admite solo Constancia de Propiedad (llacto 27).'); return;
    }
    const delegacion = DELEGACIONES.find(d => d.origen === parsed.delegacion);
    if (!delegacion) { error(i, 'delegacion', `Delegación no reconocida: ${parsed.delegacion}.`); return; }
    const { referencia, concepto_encontrado, ...core } = parsed;
    const key = claveSolicitud({ ...core, delegacion: delegacion.clave });
    const signature = hash(tipo === 'cancelaciones' ? { ...core, folio_real_electronico: null } : core);
    if (cores.has(key) && cores.get(key) !== signature) {
      error(i, 'solicitud', `La solicitud tiene datos principales contradictorios con la fila ${grouped.get(key)!.filas[0]}.`); return;
    }
    const rowHash = hash(encabezados.map(h => raw[h]));
    if (exact.has(rowHash)) out.duplicadas++; else exact.add(rowHash);
    if (!grouped.has(key)) {
      grouped.set(key, { ...core, delegacion: delegacion.clave, referencias: [], conceptos: [], filas: [], alertas: [],
        ...(tipo === 'cancelaciones' ? { detalle_referencias: [] } : {}) });
      cores.set(key, signature);
    }
    const request = grouped.get(key)!;
    request.filas.push(i);
    if (tipo === 'cancelaciones') request.detalle_referencias!.push({ referencia,
      folio_real_electronico: core.folio_real_electronico, conceptos: concepto_encontrado ? [concepto_encontrado] : [] });
    if (referencia && !request.referencias.includes(referencia)) request.referencias.push(referencia);
    if (concepto_encontrado && !request.conceptos.includes(concepto_encontrado)) request.conceptos.push(concepto_encontrado);
    if (!referencia && !request.alertas.includes('sin_referencia')) request.alertas.push('sin_referencia');
    if ((core.nci.length !== 20 || (referencia && referencia.length !== 17)) && !request.alertas.includes('longitud_identificador'))
      request.alertas.push('longitud_identificador');
  });
  out.solicitudes = [...grouped.values()].map(r => {
    r.referencias.sort(); r.conceptos.sort();
    if (!r.conceptos.length) r.alertas.push('sin_concepto');
    if (!r.folio_real_electronico) r.alertas.push('sin_fre');
    if (r.fecha_resuelto && r.fecha_resuelto < r.fecha_ingreso) r.alertas.push('resolucion_anterior');
    if (!r.fecha_resuelto) r.alertas.push('sin_resolucion');
    const days = r.fecha_resuelto ? Math.round((Date.parse(r.fecha_resuelto.slice(0, 10)) - Date.parse(r.fecha_ingreso.slice(0, 10))) / 86400000) : null;
    if (r.dias_diferencia !== days) r.alertas.push('dias_no_coinciden');
    if (tipo === 'cancelaciones') r = normalizarCancelacion(r);
    r.alertas.sort();
    for (const a of r.alertas) out.observaciones[a] = (out.observaciones[a] || 0) + 1;
    return r;
  });
  out.variantes = exact.size - grouped.size;
  if (tipo === 'cancelaciones') {
    const visibles = out.solicitudes.reduce((n, r) => n + r.detalle_referencias!.length, 0);
    out.duplicadas = out.filas - visibles;
    out.variantes = visibles - out.solicitudes.length;
  }
  if (!out.filas) error(2, 'archivo', 'La hoja no contiene solicitudes.');
  out.valido = out.errores_total === 0;
  return out;
}
