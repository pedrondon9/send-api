import { sql } from 'drizzle-orm';
import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { ErrorDelLibro } from './nucleo.js';

/**
 * Crea la cuenta del libro de un cliente, a cero. La fase 06 la llama al completar el registro
 * y añade la clave foránea a `cliente`. Masters y agencias no la necesitan: sus cuentas nacen
 * con ellos, por un disparador.
 */
export async function crearCuentaDeCliente(tx: Consultas, clienteId: string): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(
    sql`INSERT INTO cuenta (tipo, cliente_id) VALUES ('cliente', ${clienteId}) RETURNING id`,
  );
  const id = rows[0]?.id;
  if (id === undefined) throw new ErrorDelLibro('No se ha creado la cuenta del cliente');
  return id;
}
