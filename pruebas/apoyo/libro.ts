import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { Xaf } from '../../src/dominio/dinero/xaf.js';
import type { Resultado } from '../../src/dominio/resultado.js';
import type { Consultas } from '../../src/infra/base-de-datos/base-de-datos.js';
import * as libro from '../../src/modulos/libro/index.js';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { BaseDeDatos } from '../../src/infra/base-de-datos/base-de-datos.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';
import { contenedorDePostgres, ejecutar, urlDe, variablesDe, type Usuario } from './postgres.js';

/** Un PostgreSQL nuevo con las migraciones aplicadas. */
export async function baseMigrada(): Promise<StartedPostgreSqlContainer> {
  const contenedor = await contenedorDePostgres().start();
  const { codigo, salida } = await ejecutar('migrar', variablesDe(contenedor));
  if (codigo !== 0) throw new Error(`Las migraciones fallan:\n${salida}`);
  return contenedor;
}

/** `proceso` es el application_name de sus conexiones, para encontrarlas en pg_stat_activity. */
export function baseDeDatosDe(
  contenedor: StartedPostgreSqlContainer,
  cambios: Record<string, string> = {},
  proceso = 'prueba',
): BaseDeDatos {
  return new BaseDeDatos({
    proceso,
    base: leerConfiguracion('api', variablesDe(contenedor, cambios)).base,
    registro: crearRegistro('prueba', { write: () => undefined }),
  });
}

/** Un cliente de `pg` abierto; quien lo pide lo cierra. */
export async function clienteDe(
  contenedor: StartedPostgreSqlContainer,
  usuario: Usuario,
): Promise<Client> {
  const cliente = new Client({ connectionString: urlDe(contenedor, usuario) });
  await cliente.connect();
  return cliente;
}

/** El SQLSTATE con el que falla `promesa`, o `undefined` si no falla. */
export async function codigoDeFallo(promesa: Promise<unknown>): Promise<string | undefined> {
  try {
    await promesa;
    return undefined;
  } catch (error) {
    const codigo = (error as { code?: unknown }).code;
    return typeof codigo === 'string' ? codigo : String(error);
  }
}

/** La primera fila; falla si no hay ninguna. */
export function primera<T>(filas: readonly T[]): T {
  const fila = filas[0];
  if (fila === undefined) throw new Error('La consulta no ha devuelto filas');
  return fila;
}

// ─── Escenarios del libro ─────────────────────────────────────────────────────────────────

export const x = (n: bigint): Xaf => n as Xaf;

/** El valor de un resultado correcto; falla la prueba si no lo es. */
export function exigir<T>(resultado: Resultado<T, string>): T {
  if (!resultado.ok) throw new Error(`Se esperaba éxito y llegó ${resultado.motivo}`);
  return resultado.valor;
}

/** Masters, agencias y clientes con nombre, para leer los cambios de saldo por nombre. */
export class Escenario {
  private readonly nombres = new Map<string, string>();

  constructor(readonly base: BaseDeDatos) {}

  tx<T>(trabajo: (tx: Consultas) => Promise<T>): Promise<T> {
    return this.base.transaccion(trabajo);
  }

  async master(nombre: string, opciones: { readonly empresa?: boolean } = {}): Promise<string> {
    const { rows } = await this.base.consultas.execute<{ id: string }>(sql`
      INSERT INTO master (nombre, es_empresa, estado, limite_puntos)
      VALUES (${nombre}, ${opciones.empresa === true}, 'activa', 10) RETURNING id`);
    const id = primera(rows).id;
    this.nombres.set(id, nombre);
    return id;
  }

  /** El master de la empresa: lo crea la primera vez. */
  async empresa(): Promise<string> {
    const { rows } = await this.base.consultas.execute<{ id: string }>(
      sql`SELECT id FROM master WHERE es_empresa`,
    );
    const existente = rows[0]?.id;
    if (existente !== undefined) {
      this.nombres.set(existente, 'EMPRESA');
      return existente;
    }
    return this.master('EMPRESA', { empresa: true });
  }

  async agencia(nombre: string, masterId: string): Promise<string> {
    const { rows } = await this.base.consultas.execute<{ id: string }>(sql`
      INSERT INTO agencia (master_id, nombre, estado, ciudad_id)
      SELECT ${masterId}, ${nombre}, 'activa', id FROM ciudad WHERE nombre = 'Bata'
      RETURNING id`);
    const id = primera(rows).id;
    this.nombres.set(id, nombre);
    return id;
  }

  async cliente(nombre: string): Promise<string> {
    const id = randomUUID();
    await this.tx((tx) => libro.crearCuentaDeCliente(tx, id));
    this.nombres.set(id, nombre);
    return id;
  }

  /** Una persona cualquiera de la central, activa. Para lo que solo necesita que exista. */
  async usuario(): Promise<string> {
    const id = randomUUID();
    const telefono = `+240${String(Math.trunc(Number.parseInt(id.slice(0, 8), 16) % 1e9)).padStart(9, '0')}`;
    await this.base.consultas.execute(sql`
      INSERT INTO usuario (id, tipo, nombre, telefono_acceso, nombre_usuario, rol)
      VALUES (${id}, 'central', 'Persona', ${telefono}, ${`u${id.slice(0, 12)}`}, 'gestor')`);
    return id;
  }

  async operacion(tipo: string, tx?: Consultas): Promise<string> {
    const { rows } = await (tx ?? this.base.consultas).execute<{ id: string }>(
      sql`INSERT INTO operacion (tipo) VALUES (${tipo}) RETURNING id`,
    );
    return primera(rows).id;
  }

  async estadoDelMaster(masterId: string, ...estados: string[]): Promise<void> {
    for (const estado of estados) {
      await this.base.consultas.execute(
        sql`UPDATE master SET estado = ${estado} WHERE id = ${masterId}`,
      );
    }
  }

  /** Saldo de todas las cuentas, por nombre: `agente:A1`, `ingresos_send`. */
  async saldos(): Promise<Map<string, bigint>> {
    const { rows } = await this.base.consultas.execute<{
      tipo: string;
      titular: string | null;
      saldo: string;
    }>(
      sql`SELECT tipo, coalesce(master_id, agencia_id, cliente_id)::text AS titular, saldo::text FROM cuenta`,
    );
    return new Map(
      rows.map((r) => [
        r.titular === null ? r.tipo : `${r.tipo}:${this.nombres.get(r.titular) ?? r.titular}`,
        BigInt(r.saldo),
      ]),
    );
  }

  async saldo(nombre: string): Promise<bigint> {
    return (await this.saldos()).get(nombre) ?? 0n;
  }

  /** Lo que cambia cada saldo al ejecutar `trabajo`, sin los que no cambian. */
  async cambios<T>(
    trabajo: () => Promise<T>,
  ): Promise<{ readonly resultado: T; readonly cambios: Record<string, bigint> }> {
    const antes = await this.saldos();
    const resultado = await trabajo();
    const despues = await this.saldos();
    const cambios: Record<string, bigint> = {};
    for (const [nombre, saldo] of despues) {
      const diferencia = saldo - (antes.get(nombre) ?? 0n);
      if (diferencia !== 0n) cambios[nombre] = diferencia;
    }
    return { resultado, cambios };
  }

  async asientos(): Promise<number> {
    const { rows } = await this.base.consultas.execute<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM asiento`,
    );
    return Number(primera(rows).n);
  }

  // Dinero para preparar cada caso, siempre con asientos del libro

  async ingresoBancario(masterId: string, importe: bigint): Promise<void> {
    const op = await this.operacion('recarga_master');
    exigir(
      await this.tx((tx) =>
        libro.recargaMasterBanco(tx, { operacionId: op, masterId, importe: x(importe) }),
      ),
    );
  }

  async recargarAgencia(agenciaId: string, importe: bigint): Promise<void> {
    const op = await this.operacion('recarga_agente');
    exigir(
      await this.tx((tx) =>
        libro.recargaAgente(tx, { operacionId: op, agenciaId, importe: x(importe) }),
      ),
    );
  }

  async retirarDeAgencia(agenciaId: string, importe: bigint): Promise<void> {
    const op = await this.operacion('retirada_agente');
    exigir(
      await this.tx((tx) =>
        libro.retiradaAgente(tx, { operacionId: op, agenciaId, importe: x(importe) }),
      ),
    );
  }

  async recoger(agenciaId: string, importe: bigint): Promise<void> {
    const op = await this.operacion('recogida_comision');
    exigir(
      await this.tx((tx) =>
        libro.recogidaComision(tx, { operacionId: op, agenciaId, importe: x(importe) }),
      ),
    );
  }

  /** Un envío en agencia. Devuelve la operación. */
  async envio(
    agenciaId: string,
    importe: bigint,
    comision: bigint,
    parteEnvia: bigint,
  ): Promise<string> {
    const op = await this.operacion('envio_agencia');
    exigir(
      await this.tx((tx) =>
        libro.envioAgencia(tx, {
          operacionId: op,
          agenciaId,
          importe: x(importe),
          comision: x(comision),
          parteEnvia: x(parteEnvia),
        }),
      ),
    );
    return op;
  }

  /**
   * Deja la red de una agencia nueva con estos saldos exactos. La comisión llega con el pago de
   * un envío de 1 XAF hecho en otra red (`fuente`), con toda la comisión para quien paga.
   */
  async fijarRed(
    agenciaId: string,
    masterId: string,
    fuente: string,
    s: {
      readonly agente: bigint;
      readonly comisionAgencia: bigint;
      readonly comisionMaster: bigint;
      readonly master: bigint;
    },
  ): Promise<void> {
    const comision = s.comisionAgencia + s.comisionMaster;
    const op = await this.envio(fuente, 1n, comision, 0n);
    exigir(
      await this.tx((tx) =>
        libro.pagoEnvioAgencia(tx, {
          operacionId: op,
          agenciaPagoId: agenciaId,
          partePaga: x(comision),
          iva: x(0n),
        }),
      ),
    );
    if (s.comisionMaster > 0n) await this.recoger(agenciaId, s.comisionMaster);
    // El agente tiene 1 y el master 0
    const falta = s.agente + s.master - 1n;
    if (falta > 0n) await this.ingresoBancario(masterId, falta);
    if (s.agente > 1n) await this.recargarAgencia(agenciaId, s.agente - 1n);
    if (s.agente === 0n) await this.retirarDeAgencia(agenciaId, 1n);
    if (falta < 0n) {
      // Sobra 1 en el master: se aparta en reembolsos_reservados, que nada de esto toca
      const reembolso = await this.operacion('reembolso_master');
      exigir(
        await this.tx((tx) =>
          libro.reembolsoPeticion(tx, {
            operacionId: reembolso,
            masterId,
            origen: 'saldo',
            importe: x(1n),
          }),
        ),
      );
    }
  }

  async comprobarLibro(): Promise<void> {
    expect(await libro.verificarLibro(this.base.consultas)).toEqual([]);
  }
}
