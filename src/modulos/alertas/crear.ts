import type { z } from 'zod';
import type { Alerta } from '../../contratos/esquemas/comunes.js';
import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { alerta } from './tablas.js';

export interface NuevaAlerta {
  readonly tipo: z.output<typeof Alerta>['tipo'];
  readonly gravedad: 'alta' | 'media' | 'baja';
  readonly texto: string;
  readonly objeto?: { readonly tipo: string; readonly id: string };
  /** De quién habla: esa persona no podrá cerrarla. */
  readonly autorId?: string;
  /** Mientras siga abierta una con el mismo valor, no se crea otra. */
  readonly unica?: string;
}

/** Crea una alerta en la transacción del hecho. Devuelve si es nueva. */
export async function crearAlerta(tx: Consultas, nueva: NuevaAlerta): Promise<boolean> {
  const { rowCount } = await tx
    .insert(alerta)
    .values({
      tipo: nueva.tipo,
      gravedad: nueva.gravedad,
      texto: nueva.texto,
      objetoTipo: nueva.objeto?.tipo ?? null,
      objetoId: nueva.objeto?.id ?? null,
      autorId: nueva.autorId ?? null,
      unica: nueva.unica ?? null,
    })
    .onConflictDoNothing();
  return (rowCount ?? 0) > 0;
}
