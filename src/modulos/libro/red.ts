import { sql } from 'drizzle-orm';
import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { bloquear } from '../../infra/base-de-datos/bloqueos.js';
import { ErrorDelLibro } from './nucleo.js';

export interface RedDeAgencia {
  readonly agenciaId: string;
  readonly masterId: string;
  /** El master de la empresa es `interno`: su red nunca recibe comisión. */
  readonly esEmpresa: boolean;
}

/** Master de una agencia. Sin bloqueo: `master_id` y `es_empresa` no cambian nunca. */
export async function redDeAgencia(tx: Consultas, agenciaId: string): Promise<RedDeAgencia> {
  const { rows } = await tx.execute<{ master_id: string; es_empresa: boolean }>(sql`
    SELECT a.master_id, m.es_empresa FROM agencia a JOIN master m ON m.id = a.master_id
    WHERE a.id = ${agenciaId}`);
  const fila = rows[0];
  if (fila === undefined) throw new ErrorDelLibro('No existe la agencia');
  return { agenciaId, masterId: fila.master_id, esEmpresa: fila.es_empresa };
}

export interface MasterBloqueado {
  readonly id: string;
  readonly estado: string;
  readonly esEmpresa: boolean;
}

/**
 * Bloquea la fila del master y lee su estado después. Si quien llama ya la bloqueó, no cambia
 * nada; si ya bloqueó algo posterior en el orden de docs/03, falla sin bloquear (bloqueos.ts).
 */
export async function bloquearMaster(tx: Consultas, masterId: string): Promise<MasterBloqueado> {
  const existe = await bloquear(tx, 'master', [masterId]);
  if (existe.size === 0) throw new ErrorDelLibro('No existe el master');
  const { rows } = await tx.execute<{ estado: string; es_empresa: boolean }>(
    sql`SELECT estado, es_empresa FROM master WHERE id = ${masterId}`,
  );
  const fila = rows[0];
  if (fila === undefined) throw new ErrorDelLibro('No existe el master');
  return { id: masterId, estado: fila.estado, esEmpresa: fila.es_empresa };
}

export async function masterDeLaEmpresa(tx: Consultas): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`SELECT id FROM master WHERE es_empresa`);
  const fila = rows[0];
  if (fila === undefined) throw new ErrorDelLibro('No existe el master de la empresa');
  return fila.id;
}
