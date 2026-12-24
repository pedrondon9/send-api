import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { auditoria } from './tablas.js';

export interface Hecho {
  /** `null`: el sistema, el comando del servidor o alguien sin identificar. */
  readonly autorId: string | null;
  readonly segundaPersonaId?: string;
  readonly accion: string;
  readonly objeto?: { readonly tipo: string; readonly id: string };
  readonly motivo?: string;
  readonly antes?: Readonly<Record<string, unknown>>;
  readonly despues?: Readonly<Record<string, unknown>>;
  readonly ip?: string;
}

/**
 * Añade una entrada, en la transacción del hecho. Nunca con contraseñas, PIN, códigos, enlaces ni
 * números de cuenta completos (docs/06): quien llama solo pasa lo que se puede leer después.
 */
export async function auditar(tx: Consultas, hecho: Hecho): Promise<void> {
  await tx.insert(auditoria).values({
    autorId: hecho.autorId,
    segundaPersonaId: hecho.segundaPersonaId ?? null,
    accion: hecho.accion,
    objetoTipo: hecho.objeto?.tipo ?? null,
    objetoId: hecho.objeto?.id ?? null,
    motivo: hecho.motivo ?? null,
    antes: hecho.antes ?? null,
    despues: hecho.despues ?? null,
    ip: hecho.ip ?? null,
  });
}
