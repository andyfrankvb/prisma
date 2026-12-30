/**
 * Identidad de los usuarios de PRISMA en la base de SID
 * File: src/modules/sid/sid-identidad.ts
 *
 * SID guarda en cada registro solo el número del usuario. Ese número es:
 *
 *   · Con cuenta de SID (vínculo en `usuarios_sid`): el de su cuenta, para que
 *     conserve su historial.
 *   · Sin cuenta: `1,000,000 + id de PRISMA`. Esa persona vive solo en PRISMA;
 *     no se crea nada en los usuarios de SID (sus cuentas van en la 171).
 *
 * Si alguien empezó sin cuenta y después se vincula, sus dos números siguen
 * siendo suyos: escribe con el de SID y se le reconocen ambos.
 *
 * El vínculo existe solo para que cada quien vea su historial. La oficina de
 * cualquier usuario de PRISMA, tenga o no cuenta de SID, es la de su unidad en
 * PRISMA; la de SID se usa a falta de esa y para quien no está en PRISMA.
 *
 * El nombre de quien vive solo en PRISMA sale de su usuario de PRISMA, así que
 * los usuarios se desactivan, no se borran.
 */
import { db } from '../../db';

const BASE_SOLO_PRISMA = 1_000_000;

/** Número con el que SID identifica a quien vive solo en PRISMA. */
export const numeroDePrisma = (usuarioId: number): number => BASE_SOLO_PRISMA + usuarioId;

/** Si el número es de alguien que vive solo en PRISMA y no de una cuenta de SID. */
export const esNumeroDePrisma = (numero: number): boolean => numero > BASE_SOLO_PRISMA;

export interface OficinaSid { id: number; nombre: string }

const OFICINA_CENTRAL: OficinaSid = { id: 1, nombre: 'Othón P. Blanco' };

/** Delegación de PRISMA (`catalogo_unidades.clave`) → oficina de SID. */
const OFICINA_POR_DELEGACION: Readonly<Record<string, OficinaSid>> = {
  del_opb:     OFICINA_CENTRAL,
  del_playa:   { id: 2, nombre: 'Solidaridad' },
  del_cancun:  { id: 3, nombre: 'Benito Juárez' },
  del_cozumel: { id: 4, nombre: 'Cozumel' },
};

/**
 * Oficina de SID que corresponde a una unidad de PRISMA. Las direcciones son de
 * la central; una delegación que SID no conoce se queda sin oficina.
 */
export function oficinaDeUnidad(unidad: { clave: string | null; tipo: string | null }): OficinaSid | null {
  const delegacion = unidad.clave === null ? undefined : OFICINA_POR_DELEGACION[unidad.clave];
  if (delegacion) return delegacion;
  return unidad.tipo === 'DIRECCION' || unidad.tipo === 'DIRECCION_GENERAL' ? OFICINA_CENTRAL : null;
}

/** Usuario de PRISMA con su identidad en SID. */
export interface PersonaPrisma {
  id:           number;
  nombre:       string;
  email:        string | null;
  /** Dirección o delegación en PRISMA. */
  unidad:       string | null;
  /** DIRECCION_GENERAL, DIRECCION o DELEGACION. */
  tipoUnidad:   string | null;
  oficina:      OficinaSid | null;
  /** Cuenta de SID vinculada; null si vive solo en PRISMA. */
  cuentaSid:    number | null;
  /** Número con el que escribe en SID. */
  numero:       number;
  /** Todos los números que son suyos. */
  numeros:      readonly number[];
}

interface FilaPersona {
  id: number; nombre: string; email: string | null; unidad: string | null;
  clave: string | null; tipo: string | null; sid_usuario_id: number | null;
}

export function armarPersona(f: FilaPersona): PersonaPrisma {
  const propio = numeroDePrisma(f.id);
  return {
    id: f.id, nombre: f.nombre, email: f.email, unidad: f.unidad, tipoUnidad: f.tipo,
    oficina:   oficinaDeUnidad(f),
    cuentaSid: f.sid_usuario_id,
    numero:    f.sid_usuario_id ?? propio,
    numeros:   f.sid_usuario_id === null ? [propio] : [f.sid_usuario_id, propio],
  };
}

/** Usuarios de PRISMA, buscables por cualquiera de sus números de SID. */
export class DirectorioPrisma {
  private readonly porNumero = new Map<number, PersonaPrisma>();
  private readonly porId     = new Map<number, PersonaPrisma>();

  constructor(personas: readonly PersonaPrisma[]) {
    for (const p of personas) {
      this.porId.set(p.id, p);
      for (const n of p.numeros) this.porNumero.set(n, p);
    }
  }

  deNumero(numero: number | null): PersonaPrisma | null {
    return numero === null ? null : this.porNumero.get(numero) ?? null;
  }

  deUsuario(usuarioId: number): PersonaPrisma | null {
    return this.porId.get(usuarioId) ?? null;
  }

  /** Números de quienes llevan ese texto en su nombre de PRISMA. */
  numerosPorNombre(texto: string): number[] {
    const buscado = texto.toLowerCase();
    return [...this.porId.values()].filter((p) => p.nombre.toLowerCase().includes(buscado)).map((p) => numeroDePrisma(p.id));
  }

  /** Números de quienes viven solo en PRISMA (o antes de vincularse) y cumplen la condición. */
  numerosDePrismaDonde(cumple: (nombre: string) => boolean): number[] {
    return [...this.porId.values()].filter((p) => cumple(p.nombre)).map((p) => numeroDePrisma(p.id));
  }

  /** Todos los números de quienes pertenecen a una oficina, según PRISMA. */
  numerosDeOficina(oficinaId: number): number[] {
    return [...this.porId.values()].filter((p) => p.oficina?.id === oficinaId).flatMap((p) => p.numeros);
  }

  /** Todos los números de quienes tienen oficina en PRISMA: para ellos no cuenta la de SID. */
  numerosConOficina(): number[] {
    return [...this.porId.values()].filter((p) => p.oficina !== null).flatMap((p) => p.numeros);
  }
}

/** Incluye a los inactivos: sus registros anteriores siguen mostrando su nombre. */
export async function cargarDirectorio(): Promise<DirectorioPrisma> {
  const filas: FilaPersona[] = await db('usuarios as u')
    .leftJoin('catalogo_unidades as cu', 'cu.id', 'u.unidad_id')
    .leftJoin('usuarios_sid as us', 'us.usuario_id', 'u.id')
    .select('u.id', 'u.nombre', 'u.email', 'cu.nombre as unidad', 'cu.clave', 'cu.tipo', 'us.sid_usuario_id');
  return new DirectorioPrisma(filas.map(armarPersona));
}
