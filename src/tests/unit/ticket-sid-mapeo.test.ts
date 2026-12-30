import { describe, it, expect } from 'vitest';
import {
  estadoDesdeSid, variantesSidDeEstado, ESTADO_A_SID, urgenciaDesdeSid, URGENCIA_A_SID,
  tipoDesdeSid, TIPO_A_SID, categoriaDesdeSid, armarTicketCode, bitacoraDesdeSid, nombreCoincide,
} from '../../modules/tickets/services/ticket-sid.mapeo';
import { configurarSidEscritura } from '../../modules/sid/sid-escritura.connection';
import { resolverAcceso, puedeRecibirTickets, SIN_DEFINIR, alcanceDeTickets, puedeVerTicketSid, puedeEditarTicketSid, oficinasDestinoSid, type CuentaSid, type TicketParaPermiso } from '../../modules/tickets/services/ticket-sid.permisos';
import { armarPersona, DirectorioPrisma, esNumeroDePrisma, oficinaDeUnidad } from '../../modules/sid/sid-identidad';
import { rutaAbsolutaSid, nombreArchivoSid, nombreDesdeRutaSid, extensionSid, mimeDesdeRutaSid } from '../../modules/tickets/services/ticket-sid.archivos';
import { ESTADOS_TICKET, URGENCIAS_TICKET, TIPOS_TICKET } from '../../modules/tickets/dtos/ticket.dto';

describe('Tickets en SID: traducción de valores', () => {
  it('lee los estados de SID sin importar mayúsculas ni espacios', () => {
    expect(estadoDesdeSid('En Proceso')).toBe('EN_PROCESO');
    expect(estadoDesdeSid(' en proceso ')).toBe('EN_PROCESO');
    expect(estadoDesdeSid('En curso')).toBe('EN_PROCESO');
    expect(estadoDesdeSid('cerrado')).toBe('CERRADO');
    expect(estadoDesdeSid('algo raro')).toBe('NUEVO');
    expect(estadoDesdeSid(null)).toBe('NUEVO');
  });

  it('lo que escribe PRISMA se vuelve a leer igual (ida y vuelta)', () => {
    for (const e of ESTADOS_TICKET) expect(estadoDesdeSid(ESTADO_A_SID[e])).toBe(e);
    for (const u of URGENCIAS_TICKET) expect(urgenciaDesdeSid(URGENCIA_A_SID[u])).toBe(u);
    for (const t of TIPOS_TICKET) expect(tipoDesdeSid(TIPO_A_SID[t])).toBe(t);
  });

  it('el filtro de estado incluye todas las formas que usa SID', () => {
    expect(ESTADOS_TICKET).toEqual(['NUEVO', 'EN_PROCESO', 'CERRADO']);
    expect(variantesSidDeEstado('EN_PROCESO').sort()).toEqual(['en curso', 'en espera', 'en proceso']);
    expect(variantesSidDeEstado('CERRADO').sort()).toEqual(['cerrado', 'resuelto']);
  });

  it('urgencias históricas de SID', () => {
    expect(urgenciaDesdeSid('Muy urgente')).toBe('MUY_URGENTE');
    expect(urgenciaDesdeSid('mediana')).toBe('MEDIA');
    expect(urgenciaDesdeSid('')).toBe('INDEFINIDA');
  });

  it('reconoce las categorías de SID y conserva aparte las de tickets viejos', () => {
    for (const c of ['FOLIO', 'ENTIDAD_RAIZ', 'IMAGENES', 'OTROS']) {
      expect(categoriaDesdeSid(c)).toEqual({ categoria: c, categoria_legacy: null });
    }
    expect(categoriaDesdeSid('Acuerdo')).toEqual({ categoria: null, categoria_legacy: 'Acuerdo' });
    expect(categoriaDesdeSid('  ')).toEqual({ categoria: null, categoria_legacy: null });
  });

  it('arma el folio como lo hace SID (YYMM + consecutivo de 3 dígitos)', () => {
    expect(armarTicketCode('2612', 40)).toBe('2612040');
    expect(armarTicketCode('2612', 1)).toBe('2612001');
    expect(armarTicketCode('2612', 1234)).toBe('26121234');
  });

  it('busca personas sin importar acentos, mayúsculas ni el orden', () => {
    expect(nombreCoincide('ERIKA ROCIO ALBA HERNÁNDEZ', 'erika hernandez')).toBe(true);
    expect(nombreCoincide('Erika Rocio Alba Hernandez', 'Hernández Erika')).toBe(true);
    expect(nombreCoincide('ERIKA ROCIO ALBA HERNÁNDEZ', 'erika echeverria')).toBe(false);
    expect(nombreCoincide(null, 'erika')).toBe(false);
    expect(nombreCoincide('Erika', '  ')).toBe(false);
  });

  it('convierte la bitácora del trigger de SID', () => {
    const [e] = bitacoraDesdeSid([{
      at: '2026-10-26T11:04:18-05:00', action: 'CAMBIO_ESTADO',
      user: { id: 138, nombre: 'Maria Jose Loeza Marfil', email: 'x@y.mx', rol: 'Mesa de control', rol_id: 11, oficina: 'Cozumel', oficina_id: 4 },
      diff: { estado: { old: 'Nuevo', new: 'En Proceso' }, titulo: { old: 'a', new: 'b' } },
    }]);
    expect(e.user).toMatchObject({ id: 138, nombre: 'Maria Jose Loeza Marfil', unidad_id: 4, unidad_nombre: 'Cozumel' });
    expect(e.diff.estado).toEqual({ old: 'NUEVO', new: 'EN_PROCESO' });
    expect(e.diff.titulo).toEqual({ old: 'a', new: 'b' });
    expect(bitacoraDesdeSid(null)).toEqual([]);
  });
});

describe('Conexión de escritura a SID', () => {
  const url = 'postgresql://prisma_tickets:secreto@10.0.0.1:5432/sid_rppc';

  it('valida la URL y no la abre en solo lectura', () => {
    const c = configurarSidEscritura(url);
    expect(c).toMatchObject({ host: '10.0.0.1', port: 5432, database: 'sid_rppc', user: 'prisma_tickets' });
    expect(String(c.options)).not.toContain('read_only');
    expect(() => configurarSidEscritura('mysql://x@y/z')).toThrow();
    expect(() => configurarSidEscritura('postgresql://u:p@h:5432/')).toThrow();
  });
});

describe('Adjuntos de Tickets en la carpeta de SID', () => {
  const raiz = '/montaje/SID';

  it('resuelve las rutas de todas las versiones de SID dentro de la carpeta SID', () => {
    expect(rutaAbsolutaSid('archivos/TCK-2003-CamScanner 10-21-2026 16.16-1792617450.pdf', raiz))
      .toBe('/montaje/SID/archivos/TCK-2003-CamScanner 10-21-2026 16.16-1792617450.pdf');
    expect(rutaAbsolutaSid('PDF/bf/540ea4.PDF', raiz)).toBe('/montaje/SID/PDF/bf/540ea4.PDF');
    expect(rutaAbsolutaSid('archivos\\x.pdf', raiz)).toBe('/montaje/SID/archivos/x.pdf');
  });

  it('rechaza rutas inválidas o que se salen de la carpeta', () => {
    expect(rutaAbsolutaSid('0', raiz)).toBeNull();
    expect(rutaAbsolutaSid('', raiz)).toBeNull();
    expect(rutaAbsolutaSid('../../etc/passwd', raiz)).toBeNull();
    expect(rutaAbsolutaSid('archivos/../../otra/x.pdf', raiz)).toBeNull();
  });

  it('arma el nombre como SID y limpia lo que Windows no permite', () => {
    expect(nombreArchivoSid(2003, 'CamScanner 10-21-2026 16.16.pdf', 1792617450))
      .toBe('TCK-2003-CamScanner 10-21-2026 16.16-1792617450.pdf');
    expect(nombreArchivoSid(2017, 'Escaneo: oficio 12/2026.PDF', 1)).toBe('TCK-2017-Escaneo_ oficio 12_2026-1.pdf');
    expect(nombreArchivoSid(5, '.pdf', 1)).toBe('TCK-5-archivo-1.pdf');
  });
});

describe('Metadatos de adjuntos como los maneja SID', () => {
  it('saca nombre, extensión y tipo de la ruta (SID no guarda original_name)', () => {
    expect(nombreDesdeRutaSid('PDF/bf/540ea4.PDF')).toBe('540ea4.PDF');
    expect(nombreDesdeRutaSid('archivos/TCK-2003-Scan-1.pdf')).toBe('TCK-2003-Scan-1.pdf');
    expect(extensionSid('PDF/bf/540ea4.PDF')).toBe('pdf');
    expect(mimeDesdeRutaSid('TIF/01/x.TIF')).toBe('image/tiff');
    expect(mimeDesdeRutaSid('0')).toBe('application/octet-stream');
  });
});

describe('Permisos de Tickets copiados de SID', () => {
  const t = (o: Partial<TicketParaPermiso>): TicketParaPermiso =>
    ({ ticket_code: '2612001', remitente_id: 1, destinatario_id: 2, remitente_oficina_id: 1, ...o });
  const c = (rolId: number | null, oficinaId: number | null = 1): CuentaSid =>
    ({ sidId: 50, numeros: [50, 1_000_007], soloPrisma: false, rolId, oficinaId });

  it('ve según el rol de SID (getTicketsByRol)', () => {
    for (const rol of [1, 6, 7, 8, 11, 15]) expect(alcanceDeTickets(c(rol), false).tipo).toBe('TODOS');
    for (const rol of [2, 5]) expect(alcanceDeTickets(c(rol), false).tipo).toBe('PROPIOS');
    expect(alcanceDeTickets(c(3), false).tipo).toBe('OFICINA');
    for (const rol of [9, 12, 13, 14, 25]) expect(alcanceDeTickets(c(rol), false).tipo).toBe('NINGUNO');
    expect(alcanceDeTickets(null, false).tipo).toBe('NINGUNO');
    expect(alcanceDeTickets(null, true).tipo).toBe('TODOS');
  });

  it('propios: creó o le asignaron; oficina: su oficina o T2', () => {
    const propios = alcanceDeTickets(c(2), false);
    expect(puedeVerTicketSid(propios, t({ remitente_id: 50 }))).toBe(true);
    expect(puedeVerTicketSid(propios, t({ destinatario_id: 50 }))).toBe(true);
    expect(puedeVerTicketSid(propios, t({ ticket_code: 'T2-1' }))).toBe(false);
    const oficina = alcanceDeTickets(c(3, 2), false);
    expect(puedeVerTicketSid(oficina, t({ remitente_oficina_id: 2 }))).toBe(true);
    expect(puedeVerTicketSid(oficina, t({ remitente_oficina_id: 3 }))).toBe(false);
    expect(puedeVerTicketSid(oficina, t({ remitente_oficina_id: 3, ticket_code: 't2-55' }))).toBe(true);
  });

  it('editan los roles 1, 6, 11, 12 y 15', () => {
    expect([1, 6, 11, 12, 15].every((r) => puedeEditarTicketSid(c(r)))).toBe(true);
    expect([2, 3, 5, 7, 8, 9].some((r) => puedeEditarTicketSid(c(r)))).toBe(false);
    expect(puedeEditarTicketSid(null)).toBe(false);
  });

  it('destino: oficinas 2-4 solo a la 1; roles centrales a cualquiera; el resto a la suya', () => {
    expect(oficinasDestinoSid(c(2, 3))).toEqual([1]);
    expect(oficinasDestinoSid(c(1, 4))).toEqual([1]);
    expect(oficinasDestinoSid(c(11, 1))).toBeNull();
    expect(oficinasDestinoSid(c(2, 1))).toEqual([1]);
    expect(oficinasDestinoSid(c(2, null))).toEqual([]);
  });
});

describe('Permisos de Tickets concedidos por persona', () => {
  const c = (rolId: number | null, oficinaId: number | null = 1): CuentaSid =>
    ({ sidId: 50, numeros: [50, 1_000_007], soloPrisma: false, rolId, oficinaId });
  const t = (o: Partial<TicketParaPermiso>): TicketParaPermiso =>
    ({ ticket_code: '2612001', remitente_id: 1, destinatario_id: 2, remitente_oficina_id: 1, ...o });

  it('sin definir nada, manda el rol de SID', () => {
    expect(resolverAcceso(c(11), SIN_DEFINIR, false)).toMatchObject({ alcance: { tipo: 'TODOS' }, enviar: true, atender: true });
    expect(resolverAcceso(c(2), SIN_DEFINIR, false)).toMatchObject({ alcance: { tipo: 'PROPIOS' }, enviar: true, atender: false });
    expect(resolverAcceso(c(9), SIN_DEFINIR, false)).toMatchObject({ alcance: { tipo: 'NINGUNO' }, atender: false });
  });

  it('lo concedido o negado gana al rol de SID', () => {
    const elena = resolverAcceso(c(11, 3), { tickets_enviar: true, tickets_atender: false, tickets_alcance: 'TODOS' }, false);
    expect(elena).toMatchObject({ alcance: { tipo: 'TODOS' }, enviar: true, atender: false });
    expect(resolverAcceso(c(11), { ...SIN_DEFINIR, tickets_enviar: false }, false).enviar).toBe(false);
    expect(resolverAcceso(c(11), { ...SIN_DEFINIR, tickets_alcance: 'PROPIOS' }, false).alcance.tipo).toBe('PROPIOS');
    expect(resolverAcceso(c(2), { ...SIN_DEFINIR, tickets_atender: true }, false).atender).toBe(true);
  });

  it('quien recibe un permiso ve al menos los suyos', () => {
    expect(resolverAcceso(c(9), { ...SIN_DEFINIR, tickets_enviar: true }, false).alcance).toEqual({ tipo: 'PROPIOS', numeros: [50, 1_000_007] });
  });

  it('su oficina: los de la oficina y los propios, sin los T2 de otra', () => {
    const { alcance } = resolverAcceso(c(2, 4), { ...SIN_DEFINIR, tickets_alcance: 'OFICINA' }, false);
    expect(puedeVerTicketSid(alcance, t({ remitente_oficina_id: 4 }))).toBe(true);
    expect(puedeVerTicketSid(alcance, t({ destinatario_id: 50 }))).toBe(true);
    expect(puedeVerTicketSid(alcance, t({ ticket_code: 'T2-1' }))).toBe(false);
  });

  it('si su cuenta vinculada ya no existe en SID no envía ni atiende, ni siendo SUPERADMIN', () => {
    const todo = { tickets_enviar: true, tickets_atender: true, tickets_alcance: 'TODOS' as const };
    expect(resolverAcceso(null, todo, false)).toMatchObject({ alcance: { tipo: 'NINGUNO' }, enviar: false, atender: false });
    expect(resolverAcceso(null, todo, true)).toMatchObject({ alcance: { tipo: 'TODOS' }, enviar: false, atender: false });
  });

  it('recibe: Mesa de control de la oficina permitida, o a quien se le concedió', () => {
    const mesa = (oficinaId: number) => ({ rolId: 11, oficinaId });
    expect(puedeRecibirTickets(mesa(1), null, [1])).toBe(true);
    expect(puedeRecibirTickets(mesa(3), null, [1])).toBe(false);
    expect(puedeRecibirTickets(mesa(3), null, null)).toBe(true);
    expect(puedeRecibirTickets({ rolId: 2, oficinaId: 3 }, null, null)).toBe(false);
    expect(puedeRecibirTickets({ rolId: 2, oficinaId: 3 }, true, [1])).toBe(true);
    expect(puedeRecibirTickets(mesa(1), false, [1])).toBe(false);
  });
});

describe('Personas que viven solo en PRISMA', () => {
  const nueva = armarPersona({ id: 65, nombre: 'Gloria', email: null, unidad: 'Delegación Othón P. Blanco', clave: 'del_opb', tipo: 'DELEGACION', sid_usuario_id: null });
  const antigua = armarPersona({ id: 52, nombre: 'Claudia', email: null, unidad: 'Delegación Othón P. Blanco', clave: 'del_opb', tipo: 'DELEGACION', sid_usuario_id: 135 });
  const cuenta: CuentaSid = { sidId: nueva.numero, numeros: nueva.numeros, soloPrisma: true, rolId: null, oficinaId: 1 };
  const t = (o: Partial<TicketParaPermiso>): TicketParaPermiso =>
    ({ ticket_code: '2612001', remitente_id: 1, destinatario_id: 2, remitente_oficina_id: 1, ...o });

  it('sin cuenta escribe con un número propio; con cuenta, con el de SID', () => {
    expect(nueva).toMatchObject({ numero: 1_000_065, numeros: [1_000_065], cuentaSid: null });
    expect(antigua).toMatchObject({ numero: 135, numeros: [135, 1_000_052], cuentaSid: 135 });
    expect([171, 1_000_000].some(esNumeroDePrisma)).toBe(false);
    expect(esNumeroDePrisma(1_000_001)).toBe(true);
  });

  it('quien se vincula después conserva lo que hizo con su número de PRISMA', () => {
    const directorio = new DirectorioPrisma([nueva, antigua]);
    expect(directorio.deNumero(135)?.id).toBe(52);
    expect(directorio.deNumero(1_000_052)?.id).toBe(52);
    expect(directorio.deNumero(999)).toBeNull();
    expect(directorio.deNumero(null)).toBeNull();
    const { alcance } = resolverAcceso({ ...cuenta, sidId: 135, numeros: antigua.numeros, soloPrisma: false, rolId: 2 }, SIN_DEFINIR, false);
    expect(puedeVerTicketSid(alcance, t({ remitente_id: 1_000_052 }))).toBe(true);
    expect(puedeVerTicketSid(alcance, t({ remitente_id: 135 }))).toBe(true);
  });

  it('sin definir nada envía y ve los suyos, y no atiende ni recibe', () => {
    const acceso = resolverAcceso(cuenta, SIN_DEFINIR, false);
    expect(acceso).toMatchObject({ alcance: { tipo: 'PROPIOS' }, enviar: true, atender: false });
    expect(puedeVerTicketSid(acceso.alcance, t({ remitente_id: 1_000_065 }))).toBe(true);
    expect(puedeVerTicketSid(acceso.alcance, t({}))).toBe(false);
    expect(puedeRecibirTickets({ rolId: null, oficinaId: 1 }, null, null)).toBe(false);
    expect(puedeRecibirTickets({ rolId: null, oficinaId: 1 }, true, [1])).toBe(true);
    expect(oficinasDestinoSid(cuenta)).toEqual([1]);
  });

  it('la oficina sale de su unidad; las direcciones son de la central', () => {
    expect(oficinaDeUnidad({ clave: 'del_cancun', tipo: 'DELEGACION' })?.id).toBe(3);
    expect(oficinaDeUnidad({ clave: 'dir_admin', tipo: 'DIRECCION' })?.id).toBe(1);
    expect(oficinaDeUnidad({ clave: 'del_nueva', tipo: 'DELEGACION' })).toBeNull();
    expect(oficinaDeUnidad({ clave: null, tipo: null })).toBeNull();
  });

  it('la oficina de PRISMA vale también para quien tiene cuenta de SID, con todos sus números', () => {
    const sinUnidad = armarPersona({ id: 90, nombre: 'SIN UNIDAD', email: null, unidad: null, clave: null, tipo: null, sid_usuario_id: 170 });
    const dir = new DirectorioPrisma([nueva, antigua, sinUnidad]);
    expect(dir.numerosDeOficina(1)).toEqual([1_000_065, 135, 1_000_052]);
    // De quien no tiene oficina en PRISMA decide la de SID.
    expect(dir.numerosConOficina()).not.toContain(170);
    expect(dir.numerosConOficina()).toContain(135);
  });
});

describe('Bitácora de tickets cargados del sistema anterior', () => {
  const carga = [{ at: '2025-09-10T11:27:58-05:00', diff: {}, user: {}, action: 'CREATE' }];

  it('no inventa usuario: dice que ya no existe en SID y usa la fecha real de creación', () => {
    const [e] = bitacoraDesdeSid(carga, { remitenteId: 44, remitenteNombre: null, creado: '2015-04-30T15:33:49.000Z' });
    expect(e.user.nombre).toBe('Usuario anterior a SID (id 44)');
    expect(e.at).toBe('2015-04-30T15:33:49.000Z');
  });

  it('si el remitente sí existe, la creación se atribuye a él', () => {
    const [e] = bitacoraDesdeSid(carga, { remitenteId: 136, remitenteNombre: 'ELENA REJON', creado: '2025-01-02T00:00:00Z' });
    expect(e.user.nombre).toBe('ELENA REJON');
  });

  it('otras acciones sin usuario no se atribuyen al remitente ni cambian de fecha', () => {
    const [e] = bitacoraDesdeSid([{ at: '2025-09-12T10:00:00Z', user: {}, action: 'UPDATE' }], { remitenteId: 44, creado: '2015-01-01T00:00:00Z' });
    expect(e.user.nombre).toBe('Sin usuario registrado en SID');
    expect(e.at).toBe('2025-09-12T10:00:00Z');
  });
});
