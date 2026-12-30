/**
 * Service: Folio de salida (Oficialía de Partes)
 * File: src/modules/oficialia_partes/folios_salida/folio-salida.service.ts
 *
 * El folio se genera y se guarda en la base de SID, con la misma función y el
 * mismo consecutivo que el módulo Folios de Oficios. En PRISMA solo se anota el
 * número en `oficios.folio_salida`. SID no permite reservar ni cancelar.
 */
import { db }       from '../../../db';
import { AppError } from '../../../utils/AppError';
import { logger }   from '../../../utils/logger';
import type { AuthUser } from '../oficios.types';
import { buscarFolio, contexto, generarFolio } from '../../folios_oficios/folios-oficios.service';
import type { DatosNuevoFolio, FolioOficioDTO } from '../../folios_oficios/folios-oficios.types';
import type { EstadoFolioSalidaDTO, FolioSalidaDTO } from './folio-salida.types';

const SID_NO_DISPONIBLE = 'La base de SID no está disponible por ahora. Intenta más tarde.';

const aDTO = (f: FolioOficioDTO): FolioSalidaDTO => ({
  folio_generado: f.folio_generado, fecha_hora: f.fecha_hora,
  destinatario: f.destinatario, dependencia: f.dependencia, generado_por: f.generado_por,
});

/** El número anotado en el oficio, con sus detalles de SID si se pueden leer. */
async function folioAnotado(folio: string): Promise<FolioSalidaDTO> {
  try {
    const enSid = await buscarFolio(folio);
    if (enSid) return aDTO(enSid);
  } catch (err) {
    logger.warn({ err }, 'No se pudo consultar en SID el folio de salida de un oficio');
  }
  return { folio_generado: folio, fecha_hora: null, destinatario: null, dependencia: null, generado_por: null };
}

/** Estado del folio de un oficio. Si SID falla, el oficio se sigue pudiendo consultar. */
export async function estadoFolioSalida(user: AuthUser, folio: string | null, autorizado: boolean): Promise<EstadoFolioSalidaDTO> {
  const base = { autorizado, puede_generar: false, motivo_bloqueo: null, ejemplo: null };
  if (folio) return { ...base, data: await folioAnotado(folio) };
  if (!autorizado) return { ...base, data: null };
  try {
    const { motivo_bloqueo, ejemplo } = await contexto(user);
    return { ...base, data: null, puede_generar: !motivo_bloqueo, motivo_bloqueo, ejemplo };
  } catch (err) {
    logger.warn({ err }, 'No se pudo consultar en SID la cuenta para generar folios');
    return { ...base, data: null, motivo_bloqueo: SID_NO_DISPONIBLE };
  }
}

/**
 * Genera el folio en SID y lo anota en el oficio.
 *
 * El oficio queda bloqueado mientras tanto, para que dos personas no generen dos
 * folios para el mismo. Son dos bases: si SID guarda el folio y la anotación
 * falla, el mensaje da el número para que nadie genere otro.
 */
export async function generarFolioSalida(
  user: AuthUser, oficioId: number, datos: DatosNuevoFolio,
  generar: typeof generarFolio = generarFolio,
): Promise<FolioSalidaDTO> {
  let folio: FolioOficioDTO | undefined;
  try {
    return await db.transaction(async (trx) => {
      const oficio = await trx('oficios').where({ id: oficioId }).forUpdate()
        .first<{ folio_salida: string | null } | undefined>('folio_salida');
      if (!oficio) throw new AppError('Oficio no encontrado', 404);
      if (oficio.folio_salida) throw new AppError(`Este oficio ya tiene el folio ${oficio.folio_salida}.`, 409);

      folio = await generar(user, datos);
      await trx('oficios').where({ id: oficioId }).update({ folio_salida: folio.folio_generado });
      return aDTO(folio);
    });
  } catch (err) {
    if (!folio) throw err;
    logger.error({ err, oficioId, folio: folio.folio_generado }, 'Folio generado en SID sin anotar en el oficio');
    throw new AppError(
      `El folio ${folio.folio_generado} sí se generó, pero no se pudo anotar en el oficio. No generes otro; avisa a un administrador.`, 500,
    );
  }
}
