import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import type { ConfiguracionDeBase } from '../configuracion/configuracion.js';
import type { Registro } from '../registros/registro.js';
import { opcionesDeConexion } from './conexion.js';
import { migracionesPendientes } from './migraciones.js';

/**
 * Sin `transaction`: dentro de `BaseDeDatos.transaccion`, la de Drizzle confirmaría a medias la
 * transacción de fuera. Se quita del tipo y, por si alguien lo esquiva, también falla al ejecutarse.
 */
export type Consultas = Omit<NodePgDatabase, 'transaction'>;

const SIN_TRANSACCION_DE_DRIZZLE =
  'No se usa la transacción de Drizzle: todo va en una sola BaseDeDatos.transaccion';

const TRANSACCION_TERMINADA =
  'La transacción ya ha terminado: esta consulta llega tarde y no se ejecuta';

/**
 * La conexión tal como la ve `trabajo`: deja de aceptar consultas en cuanto la transacción
 * termina. Si no, una consulta rezagada se ejecutaría fuera de ella, ya confirmada o revertida,
 * o en la conexión devuelta al pool y en manos de otra petición.
 */
function vigilada(cliente: PoolClient, abierta: () => boolean): PoolClient {
  return new Proxy(cliente, {
    get(objetivo, nombre): unknown {
      if (nombre !== 'query') return Reflect.get(objetivo, nombre, objetivo);
      // Drizzle solo usa la forma con promesa
      return (...argumentos: unknown[]): unknown => {
        if (!abierta()) return Promise.reject(new Error(TRANSACCION_TERMINADA));
        const query: unknown = Reflect.get(objetivo, 'query', objetivo);
        return Reflect.apply(query as (...a: unknown[]) => unknown, objetivo, argumentos);
      };
    },
  });
}

function sinTransaccion(db: NodePgDatabase): Consultas {
  Object.defineProperty(db, 'transaction', {
    value: () => Promise.reject(new Error(SIN_TRANSACCION_DE_DRIZZLE)),
  });
  return db;
}

// Errores que llegaron al confirmar: no se sabe si la transacción se guardó
const fallosAlConfirmar = new WeakSet<object>();

/**
 * El error ocurrió en el COMMIT o después de enviarlo: la transacción pudo guardarse o no. Nunca
 * se reintenta, y la clave de idempotencia no se libera (docs/03).
 */
export function falloAlConfirmar(error: unknown): boolean {
  return typeof error === 'object' && error !== null && fallosAlConfirmar.has(error);
}

function marcarAlConfirmar(error: unknown): void {
  if (typeof error === 'object' && error !== null) fallosAlConfirmar.add(error);
}

function revertidaSeguro(error: unknown): boolean {
  const codigo = (error as { code?: unknown } | null)?.code;
  return typeof codigo === 'string' && /^[0-9A-Z]{5}$/.test(codigo) && !/^(08|57)/.test(codigo);
}

export const OPCIONES_DE_BASE = Symbol('OPCIONES_DE_BASE');

export interface OpcionesDeBase {
  readonly proceso: string;
  readonly base: ConfiguracionDeBase;
  readonly registro: Registro;
}

@Injectable()
export class BaseDeDatos implements OnApplicationShutdown {
  /** Para consultas sueltas. Lo que mueva dinero va siempre en `transaccion`. */
  readonly consultas: Consultas;
  private readonly pool: Pool;
  /** Conexión aparte para /listo: un pool lleno no debe parecer una base caída. */
  private readonly poolDeListo: Pool;

  constructor(@Inject(OPCIONES_DE_BASE) private readonly opciones: OpcionesDeBase) {
    const { base, proceso, registro } = opciones;
    const comunes = opcionesDeConexion(base);
    this.pool = new Pool({
      ...comunes,
      application_name: proceso,
      max: base.poolMaximo,
      statement_timeout: base.esperaConsultaMs,
      idle_in_transaction_session_timeout: base.esperaInactivaMs,
      options: `-c transaction_timeout=${String(base.esperaTransaccionMs)}`,
      // Si la red se corta, el servidor no puede avisar: el cliente deja de esperar por su cuenta
      query_timeout: base.esperaConsultaMs + 1000,
    });
    this.poolDeListo = new Pool({
      ...comunes,
      application_name: `${proceso}-listo`,
      max: 1,
      connectionTimeoutMillis: base.esperaListoMs,
      statement_timeout: base.esperaListoMs,
      query_timeout: base.esperaListoMs,
    });
    for (const pool of [this.pool, this.poolDeListo]) {
      // Sin esto, una conexión inactiva que se corta tiraría el proceso
      pool.on('error', (error) => {
        registro.warn({ error }, 'Conexión inactiva perdida');
      });
    }
    this.consultas = sinTransaccion(drizzle(this.pool));
  }

  /**
   * Ejecuta `trabajo` en una transacción. Se usa esta y no la de Drizzle porque:
   * - Si la conexión queda en mal estado, se cierra en vez de volver al pool.
   * - Si PostgreSQL corta la conexión entre dos consultas, el proceso no cae.
   * - Si `trabajo` se traga el error de una consulta, PostgreSQL responde al COMMIT con un
   *   ROLLBACK y sin error. Aquí falla, para no dar por hecho algo que no se guardó.
   *
   * Nunca reintenta: si el fallo ocurre al confirmar, no se sabe si se guardó (docs/03).
   */
  async transaccion<T>(trabajo: (tx: Consultas) => Promise<T>): Promise<T> {
    const cliente = await this.pool.connect();
    let perdida: Error | undefined;
    const alPerder = (error: Error): void => {
      // El primero es la causa; después pg avisa además de que la conexión se ha cerrado
      perdida ??= error;
    };
    cliente.on('error', alPerder);
    let inservible = true;
    let abierta = true;
    const tx = sinTransaccion(drizzle(vigilada(cliente, () => abierta)));
    try {
      await cliente.query('BEGIN');
      const resultado = await trabajo(tx).finally(() => {
        abierta = false;
      });
      let fin;
      try {
        fin = await cliente.query('COMMIT');
      } catch (error) {
        // Si el servidor respondió con un error, la transacción se revirtió (por ejemplo, una
        // restricción diferida). Si la conexión se cortó o el servidor se paraba, no se sabe.
        if (perdida !== undefined || !revertidaSeguro(error)) marcarAlConfirmar(perdida ?? error);
        throw perdida ?? error;
      }
      inservible = false;
      if (fin.command !== 'COMMIT') {
        throw new Error('La transacción se ha revertido: una de sus consultas falló');
      }
      return resultado;
    } catch (error) {
      if (inservible && perdida === undefined) {
        inservible = await cliente.query('ROLLBACK').then(
          () => false,
          () => true,
        );
      }
      // Si la conexión se cortó, esa es la causa; el error recibido suele ser su consecuencia
      throw perdida ?? error;
    } finally {
      abierta = false;
      cliente.off('error', alPerder);
      cliente.release(inservible);
    }
  }

  /** SQL ya escrito por otra biblioteca (`pg-boss`), con sus valores aparte. */
  async ejecutarTexto(texto: string, valores: unknown[] = []): Promise<{ rows: unknown[] }> {
    // Sin valores puede traer varias sentencias: `pg` devuelve entonces una lista
    return (await (valores.length > 0
      ? this.pool.query(texto, valores)
      : this.pool.query(texto)));
  }

  /** `deadlock_timeout` en milisegundos, tal como lo ve una conexión de la aplicación. */
  async plazoDeInterbloqueoMs(): Promise<number> {
    const { rows } = await this.pool.query<{ deadlock_timeout: string }>('SHOW deadlock_timeout');
    const valor = rows[0]?.deadlock_timeout ?? '';
    const partes = /^(\d+)(us|ms|s|min|h|d)?$/.exec(valor);
    if (partes === null) throw new Error(`deadlock_timeout con un formato desconocido: ${valor}`);
    const [, numero = '', unidad = 'ms'] = partes;
    const factor = { us: 0.001, ms: 1, s: 1000, min: 60_000, h: 3_600_000, d: 86_400_000 }[
      unidad as 'us' | 'ms' | 's' | 'min' | 'h' | 'd'
    ];
    return Number(numero) * factor;
  }

  /** Falla si la base no responde dentro del plazo o le faltan migraciones. */
  async comprobar(): Promise<void> {
    const plazo = this.opciones.base.esperaListoMs;
    const { promise: agotado, reject } = Promise.withResolvers<never>();
    const reloj = setTimeout(() => {
      reject(new Error(`La base no ha respondido en ${String(plazo)} ms`));
    }, plazo);
    try {
      const pendientes = await Promise.race([migracionesPendientes(this.poolDeListo), agotado]);
      if (pendientes.length > 0) {
        throw new Error(`Faltan migraciones: ${pendientes.join(', ')}`);
      }
    } finally {
      clearTimeout(reloj);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all([this.pool.end(), this.poolDeListo.end()]);
  }
}
