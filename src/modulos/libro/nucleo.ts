import { sql } from 'drizzle-orm';
import type { Xaf } from '../../dominio/dinero/xaf.js';
import { exito, fallo, type Resultado } from '../../dominio/resultado.js';
import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { bloquear } from '../../infra/base-de-datos/bloqueos.js';
import {
  CLASE_DE_ASIENTO,
  CUENTAS_CON_NEGATIVO,
  INVERTIBLES,
  type ClaseDeAsiento,
  type TipoCuentaDeAgencia,
  type TipoCuentaDeMaster,
  type TipoCuentaUnica,
  type TipoDeAsiento,
  type TipoDeCuenta,
} from './tablas.js';

/** Un dato que el código que llama debió comprobar. Nunca es culpa de la petición. */
export class ErrorDelLibro extends Error {
  override readonly name = 'ErrorDelLibro';
}

/**
 * Lo que un asiento puede devolver sin que sea un error del código: no hay saldo, o el paso ya
 * se dio (un inverso repetido, una reserva ya cerrada).
 */
export type MotivoDelLibro = 'saldo_insuficiente' | 'estado_no_valido';

export type ResultadoDelLibro<T> = Resultado<T, MotivoDelLibro>;

export interface Movimiento {
  readonly cuentaId: string;
  readonly importe: bigint;
}

export interface CuentaBloqueada {
  readonly id: string;
  readonly tipo: TipoDeCuenta;
  readonly saldo: Xaf;
  readonly masterId: string | null;
  readonly agenciaId: string | null;
}

export interface Asiento {
  readonly operacionId: string;
  readonly tipo: Exclude<TipoDeAsiento, 'inverso'>;
  readonly movimientos: readonly Movimiento[];
  readonly devolucionId?: string;
  readonly incidenciaId?: string;
}

interface AsientoInverso {
  readonly operacionId: string;
  readonly tipo: 'inverso';
  readonly clase: ClaseDeAsiento;
  readonly inversoDe: string;
  readonly movimientos: readonly Movimiento[];
}

const CON_NEGATIVO: ReadonlySet<TipoDeCuenta> = new Set(CUENTAS_CON_NEGATIVO);

// ─── Cuentas ──────────────────────────────────────────────────────────────────────────────

/** Ids de las cuentas pedidas, sin bloquearlas. Falla si falta alguna: sería un error de datos. */
export async function idsDeCuentas(
  tx: Consultas,
  pedidas: {
    readonly unicas?: readonly TipoCuentaUnica[];
    readonly deMaster?: readonly (readonly [string, TipoCuentaDeMaster])[];
    readonly deAgencia?: readonly (readonly [string, TipoCuentaDeAgencia])[];
    readonly deCliente?: readonly string[];
  },
): Promise<Map<string, string>> {
  const claves: string[] = [];
  const tipos: string[] = [];
  const titulares: (string | null)[] = [];
  const pedir = (tipo: string, titular: string | null): void => {
    claves.push(titular === null ? tipo : `${tipo}:${titular}`);
    tipos.push(tipo);
    titulares.push(titular);
  };
  for (const tipo of pedidas.unicas ?? []) pedir(tipo, null);
  for (const [id, tipo] of pedidas.deMaster ?? []) pedir(tipo, id);
  for (const [id, tipo] of pedidas.deAgencia ?? []) pedir(tipo, id);
  for (const id of pedidas.deCliente ?? []) pedir('cliente', id);

  const { rows } = await tx.execute<{ id: string; tipo: string; titular: string | null }>(sql`
    SELECT c.id, c.tipo, coalesce(c.master_id, c.agencia_id, c.cliente_id)::text AS titular
    FROM unnest(${sql.param(tipos)}::text[], ${sql.param(titulares)}::uuid[]) AS p(tipo, titular)
    JOIN cuenta c ON c.tipo = p.tipo
      AND coalesce(c.master_id, c.agencia_id, c.cliente_id) IS NOT DISTINCT FROM p.titular`);
  const porClave = new Map(
    rows.map((r) => [r.titular === null ? r.tipo : `${r.tipo}:${r.titular}`, r.id]),
  );
  for (const clave of claves) {
    if (!porClave.has(clave)) throw new ErrorDelLibro(`No existe la cuenta ${clave}`);
  }
  return porClave;
}

/** Una sola cuenta: atajo de `idsDeCuentas`. */
export function cuentaDe(ids: ReadonlyMap<string, string>, clave: string): string {
  const id = ids.get(clave);
  if (id === undefined) throw new ErrorDelLibro(`No se pidió la cuenta ${clave}`);
  return id;
}

/**
 * Bloquea las cuentas en orden de id y lee su saldo después del bloqueo. Lo que dependa del
 * saldo se calcula con lo que devuelve, nunca con una lectura anterior.
 */
export async function bloquearCuentas(
  tx: Consultas,
  ids: Iterable<string>,
): Promise<Map<string, CuentaBloqueada>> {
  const todas = [...new Set(ids)];
  const existen = await bloquear(tx, 'cuenta', todas);
  if (existen.size !== todas.length) throw new ErrorDelLibro('Se bloquea una cuenta que no existe');
  const { rows } = await tx.execute<{
    id: string;
    tipo: TipoDeCuenta;
    saldo: string;
    master_id: string | null;
    agencia_id: string | null;
  }>(
    sql`SELECT id, tipo, saldo::text, master_id, agencia_id FROM cuenta WHERE id = ANY(${sql.param(todas)}::uuid[])`,
  );
  return new Map(
    rows.map((r) => [
      r.id,
      {
        id: r.id,
        tipo: r.tipo,
        saldo: BigInt(r.saldo) as Xaf,
        masterId: r.master_id,
        agenciaId: r.agencia_id,
      },
    ]),
  );
}

// ─── Registrar ────────────────────────────────────────────────────────────────────────────

function agrupar(movimientos: readonly Movimiento[]): Movimiento[] {
  const porCuenta = new Map<string, bigint>();
  for (const { cuentaId, importe } of movimientos) {
    porCuenta.set(cuentaId, (porCuenta.get(cuentaId) ?? 0n) + importe);
  }
  return [...porCuenta]
    .filter(([, importe]) => importe !== 0n)
    .map(([cuentaId, importe]) => ({ cuentaId, importe }))
    .sort((a, b) => (a.cuentaId < b.cuentaId ? -1 : 1));
}

/**
 * El único sitio que escribe en `asiento` y `movimiento`. Exige una transacción abierta
 * (BaseDeDatos.transaccion), bloquea las cuentas en orden de id, comprueba que ninguna queda en
 * negativo, y escribe. El saldo lo actualiza la base con cada movimiento.
 *
 * Los movimientos de importe 0 no se escriben, y los de una misma cuenta se suman. Si no queda
 * ninguno, no hay asiento: devuelve `null`. Si falta saldo, no escribe nada.
 */
export async function registrar(
  tx: Consultas,
  asiento: Asiento | AsientoInverso,
): Promise<ResultadoDelLibro<string | null>> {
  const movimientos = agrupar(asiento.movimientos);
  if (movimientos.length === 0) return exito(null);
  const suma = movimientos.reduce((s, m) => s + m.importe, 0n);
  if (suma !== 0n) throw new ErrorDelLibro(`El asiento ${asiento.tipo} no suma cero`);
  if (movimientos.length < 2) throw new ErrorDelLibro('Un asiento tiene al menos dos movimientos');

  const cuentas = await bloquearCuentas(
    tx,
    movimientos.map((m) => m.cuentaId),
  );
  for (const { cuentaId, importe } of movimientos) {
    const cuenta = cuentas.get(cuentaId);
    if (cuenta === undefined) throw new ErrorDelLibro('Cuenta no bloqueada');
    if (!CON_NEGATIVO.has(cuenta.tipo) && cuenta.saldo + importe < 0n) {
      return fallo('saldo_insuficiente');
    }
  }

  const clase = asiento.tipo === 'inverso' ? asiento.clase : CLASE_DE_ASIENTO[asiento.tipo];
  const inversoDe = asiento.tipo === 'inverso' ? asiento.inversoDe : null;
  const devolucionId = asiento.tipo === 'inverso' ? null : (asiento.devolucionId ?? null);
  const incidenciaId = asiento.tipo === 'inverso' ? null : (asiento.incidenciaId ?? null);
  const { rows } = await tx.execute<{ id: string }>(sql`
    INSERT INTO asiento (operacion_id, tipo, clase, devolucion_id, incidencia_id, asiento_inverso_de)
    VALUES (${asiento.operacionId}, ${asiento.tipo}, ${clase}, ${devolucionId}, ${incidenciaId}, ${inversoDe})
    RETURNING id`);
  const id = rows[0]?.id;
  if (id === undefined) throw new ErrorDelLibro('No se ha creado el asiento');
  await tx.execute(sql`
    INSERT INTO movimiento (asiento_id, cuenta_id, importe)
    SELECT ${id}, cuenta, importe
    FROM unnest(${sql.param(movimientos.map((m) => m.cuentaId))}::uuid[], ${sql.param(movimientos.map((m) => m.importe.toString()))}::bigint[])
      WITH ORDINALITY AS m(cuenta, importe, orden)
    ORDER BY orden`);
  return exito(id);
}

// ─── Leer asientos ya escritos ────────────────────────────────────────────────────────────

export interface MovimientoLeido {
  readonly cuentaId: string;
  readonly tipoCuenta: TipoDeCuenta;
  /** Titular de la cuenta: uno de los tres, o ninguno si es única. */
  readonly masterId: string | null;
  readonly agenciaId: string | null;
  readonly clienteId: string | null;
  readonly importe: bigint;
}

export interface AsientoLeido {
  readonly id: string;
  readonly operacionId: string;
  readonly tipo: TipoDeAsiento;
  readonly devolucionId: string | null;
  readonly incidenciaId: string | null;
  readonly movimientos: readonly MovimientoLeido[];
}

/** Los asientos de una operación, con sus movimientos, en orden de creación. */
export async function asientosDe(
  tx: Consultas,
  filtro: { readonly operacionId: string } | { readonly incidenciaId: string },
): Promise<AsientoLeido[]> {
  const condicion =
    'operacionId' in filtro
      ? sql`a.operacion_id = ${filtro.operacionId}`
      : sql`a.incidencia_id = ${filtro.incidenciaId}`;
  const { rows } = await tx.execute<{
    id: string;
    operacion_id: string;
    tipo: TipoDeAsiento;
    devolucion_id: string | null;
    incidencia_id: string | null;
    cuenta_id: string;
    tipo_cuenta: TipoDeCuenta;
    master_id: string | null;
    agencia_id: string | null;
    cliente_id: string | null;
    importe: string;
  }>(sql`
    SELECT a.id, a.operacion_id, a.tipo, a.devolucion_id, a.incidencia_id, m.cuenta_id,
           c.tipo AS tipo_cuenta, c.master_id, c.agencia_id, c.cliente_id, m.importe::text AS importe
    FROM asiento a JOIN movimiento m ON m.asiento_id = a.id JOIN cuenta c ON c.id = m.cuenta_id
    WHERE ${condicion}
    ORDER BY a.creado_en, a.id, m.cuenta_id`);
  const asientos = new Map<string, AsientoLeido & { movimientos: MovimientoLeido[] }>();
  for (const r of rows) {
    let a = asientos.get(r.id);
    if (a === undefined) {
      a = {
        id: r.id,
        operacionId: r.operacion_id,
        tipo: r.tipo,
        devolucionId: r.devolucion_id,
        incidenciaId: r.incidencia_id,
        movimientos: [],
      };
      asientos.set(r.id, a);
    }
    a.movimientos.push({
      cuentaId: r.cuenta_id,
      tipoCuenta: r.tipo_cuenta,
      masterId: r.master_id,
      agenciaId: r.agencia_id,
      clienteId: r.cliente_id,
      importe: BigInt(r.importe),
    });
  }
  return [...asientos.values()];
}

// ─── Invertir ─────────────────────────────────────────────────────────────────────────────

/**
 * Crea el inverso exacto de un asiento, una sola vez. Solo de los tipos con «inverso exacto» en
 * docs/04: anular un envío no es un inverso, tiene su propio asiento. Si una cuenta ya no tiene
 * el saldo, no escribe nada y responde `saldo_insuficiente`.
 */
export async function invertir(
  tx: Consultas,
  asientoId: string,
): Promise<ResultadoDelLibro<string>> {
  const { rows } = await tx.execute<{ operacion_id: string; tipo: TipoDeAsiento }>(
    sql`SELECT operacion_id, tipo FROM asiento WHERE id = ${asientoId}`,
  );
  const original = rows[0];
  if (original === undefined) throw new ErrorDelLibro('No existe el asiento que se invierte');
  if (!(original.tipo in INVERTIBLES)) {
    throw new ErrorDelLibro(`Un asiento de tipo ${original.tipo} no tiene inverso`);
  }
  const clase = INVERTIBLES[original.tipo as keyof typeof INVERTIBLES];
  const asientos = await asientosDe(tx, { operacionId: original.operacion_id });
  const leido = asientos.find((a) => a.id === asientoId);
  if (leido === undefined) throw new ErrorDelLibro('El asiento no tiene movimientos');
  // Ya invertido, o la reserva ya se cerró de otra forma (un retiro pagado, un reembolso aprobado)
  const { rows: otros } = await tx.execute<{ id: string }>(sql`
    SELECT id FROM asiento WHERE operacion_id = ${original.operacion_id}
      AND (asiento_inverso_de = ${asientoId} OR clase = ${clase})
      AND devolucion_id IS NULL AND incidencia_id IS NULL`);
  if (otros.length > 0) return fallo('estado_no_valido');

  const resultado = await registrar(tx, {
    operacionId: original.operacion_id,
    tipo: 'inverso',
    clase,
    inversoDe: asientoId,
    movimientos: leido.movimientos.map((m) => ({ cuentaId: m.cuentaId, importe: -m.importe })),
  });
  if (!resultado.ok) return resultado;
  if (resultado.valor === null) throw new ErrorDelLibro('El inverso no tiene movimientos');
  return exito(resultado.valor);
}
