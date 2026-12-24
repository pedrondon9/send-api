import { sql } from 'drizzle-orm';
import type { Consultas } from './base-de-datos.js';

/**
 * Orden de bloqueo de docs/03, único para toda la API. Cada tabla tiene su puesto; dentro de una
 * tabla, por id. Las de fases posteriores ya tienen el suyo, aunque aún no existan.
 */
const ORDEN = [
  'usuario',
  'master',
  'agencia',
  'cliente',
  'operacion',
  'devolucion_efectivo',
  'incidencia',
  'reclamacion_master',
  'peticion',
  'caja_sesion',
  'operacion_bancaria',
  'numero_bancario',
  'cuenta',
] as const;

export type TablaBloqueable = (typeof ORDEN)[number];

/** Un bloqueo fuera de orden: es un error del código que llama, nunca de la petición. */
export class ErrorDeOrdenDeBloqueo extends Error {
  override readonly name = 'ErrorDeOrdenDeBloqueo';
}

interface Bloqueados {
  /** Puesto en ORDEN de la última tabla bloqueada. */
  puesto: number;
  /** Ids bloqueados de esa última tabla, y de las anteriores para reconocer una repetición. */
  readonly porTabla: Map<TablaBloqueable, { ids: Set<string>; mayor: string }>;
}

// Cada `tx` de BaseDeDatos.transaccion es un objeto nuevo: su registro muere con ella
const registros = new WeakMap<Consultas, Bloqueados>();

/**
 * Bloquea las filas `ids` de `tabla`, en orden de id, y devuelve las que existen.
 * Es el único sitio de la API que bloquea filas al leer (lo vigila una prueba).
 *
 * `usuario` va con FOR NO KEY UPDATE: casi toda tabla lo cita con una clave foránea, y FOR UPDATE
 * detendría a quien solo escribe una de esas filas. Las demás, con FOR UPDATE.
 *
 * - Una fila que esta transacción ya bloqueó no se vuelve a pedir: no hace nada.
 * - Pedir una tabla anterior a otra ya bloqueada, o en la misma tabla un id menor que uno ya
 *   bloqueado, lanza ErrorDeOrdenDeBloqueo sin bloquear nada. Así un orden equivocado falla en
 *   las pruebas, siempre, en vez de interbloquearse de vez en cuando en producción.
 */
export async function bloquear(
  tx: Consultas,
  tabla: TablaBloqueable,
  ids: Iterable<string>,
): Promise<ReadonlySet<string>> {
  let registro = registros.get(tx);
  if (registro === undefined) {
    registro = { puesto: -1, porTabla: new Map() };
    registros.set(tx, registro);
  }
  const deLaTabla = registro.porTabla.get(tabla);
  const pedidos = [...new Set([...ids].map((id) => id.toLowerCase()))].sort();
  const nuevos = pedidos.filter((id) => deLaTabla?.ids.has(id) !== true);
  if (nuevos.length === 0) return new Set(pedidos);

  const puesto = ORDEN.indexOf(tabla);
  const primero = nuevos[0] ?? '';
  if (puesto < registro.puesto) {
    throw new ErrorDeOrdenDeBloqueo(
      `Se bloquea ${tabla} después de ${ORDEN[registro.puesto] ?? ''}: va antes en docs/03`,
    );
  }
  if (deLaTabla !== undefined && primero < deLaTabla.mayor) {
    throw new ErrorDeOrdenDeBloqueo(`Se bloquea en ${tabla} un id menor que otro ya bloqueado`);
  }

  const modo = tabla === 'usuario' ? sql`FOR NO KEY UPDATE` : sql`FOR UPDATE`;
  // El nombre de la tabla sale de ORDEN, nunca de fuera
  const { rows } = await tx.execute<{ id: string }>(
    sql`SELECT id FROM ${sql.identifier(tabla)} WHERE id = ANY(${sql.param(nuevos)}::uuid[]) ORDER BY id ${modo}`,
  );
  const tablaBloqueada = deLaTabla ?? { ids: new Set<string>(), mayor: '' };
  for (const id of nuevos) tablaBloqueada.ids.add(id);
  tablaBloqueada.mayor = nuevos.at(-1) ?? tablaBloqueada.mayor;
  registro.porTabla.set(tabla, tablaBloqueada);
  registro.puesto = puesto;

  const existen = new Set(rows.map((r) => r.id));
  for (const id of pedidos) if (deLaTabla?.ids.has(id) === true) existen.add(id);
  return existen;
}
