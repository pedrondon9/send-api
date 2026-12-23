import { randomInt } from 'node:crypto';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { BaseDeDatos, Consultas } from '../../../src/infra/base-de-datos/base-de-datos.js';
import { bloquear, ErrorDeOrdenDeBloqueo } from '../../../src/infra/base-de-datos/bloqueos.js';
import { reintentarSiInterbloqueo } from '../../../src/infra/base-de-datos/reintento.js';
import * as libro from '../../../src/modulos/libro/index.js';
import {
  baseDeDatosDe,
  baseMigrada,
  clienteDe,
  Escenario,
  exigir,
  primera,
  x,
} from '../../apoyo/libro.js';

let contenedor: StartedPostgreSqlContainer;
let base: BaseDeDatos;
let e: Escenario;

// Cientos de operaciones hacen cola por 40 conexiones y por la misma fila. Con los plazos normales,
// en una máquina cargada fallaría la espera y no el libro, que es lo que se prueba
const CON_COLA = {
  BD_POOL_MAXIMO: '40',
  BD_ESPERA_CONEXION_MS: '25000',
  BD_ESPERA_BLOQUEO_MS: '20000',
  BD_ESPERA_CONSULTA_MS: '25000',
};

beforeAll(async () => {
  contenedor = await baseMigrada();
  // Pool grande: las 200 operaciones compiten de verdad por las mismas filas
  base = baseDeDatosDe(contenedor, CON_COLA);
  e = new Escenario(base);
});

afterEach(() => e.comprobarLibro());

afterAll(async () => {
  await base.onApplicationShutdown();
  await contenedor.stop();
});

describe('concurrencia', () => {
  it('200 transferencias simultáneas entre pocas cuentas: sin negativos, sin interbloqueos y cuadra', async () => {
    const m = await e.master('MC');
    const agencias = [await e.agencia('C1', m), await e.agencia('C2', m), await e.agencia('C3', m)];
    await e.ingresoBancario(m, 30_000n);
    for (const a of agencias) await e.recargarAgencia(a, 10_000n);

    // PostgreSQL cuenta todos los interbloqueos, también los que el reintento resolvió. Cada
    // conexión vuelca su cuenta con retraso, pero siempre al cerrarse: las 200 van en un pool
    // propio, que se cierra antes de leerla
    const interbloqueos = async (): Promise<string> =>
      primera(
        (
          await base.consultas.execute<{ n: string }>(
            sql`SELECT deadlocks::text AS n FROM pg_stat_database WHERE datname = current_database()`,
          )
        ).rows,
      ).n;
    const antes = await interbloqueos();
    const propia = baseDeDatosDe(contenedor, CON_COLA, 'prueba-200');
    let resultados;
    try {
      resultados = await Promise.allSettled(
        Array.from({ length: 200 }, (_, i) => {
          const agenciaId = agencias[i % agencias.length] ?? '';
          const importe = x(BigInt(randomInt(1, 4_000)));
          const haciaAgencia = randomInt(0, 2) === 0;
          return reintentarSiInterbloqueo(
            () =>
              propia.transaccion(async (tx) => {
                const op = await e.operacion(
                  haciaAgencia ? 'recarga_agente' : 'retirada_agente',
                  tx,
                );
                const datos = { operacionId: op, agenciaId, importe };
                return haciaAgencia
                  ? libro.recargaAgente(tx, datos)
                  : libro.retiradaAgente(tx, datos);
              }),
            5,
          );
        }),
      );
    } finally {
      await propia.onApplicationShutdown();
    }
    await expect
      .poll(async () => {
        const { rows } = await base.consultas.execute(
          sql`SELECT 1 FROM pg_stat_activity WHERE application_name = 'prueba-200'`,
        );
        return rows.length;
      })
      .toBe(0);
    // Antes que los fallos: un interbloqueo es la causa, no la consecuencia
    expect(await interbloqueos()).toBe(antes);
    const fallidas = resultados.filter((r) => r.status === 'rejected');
    expect(fallidas).toEqual([]);
    const hechas = resultados.filter((r) => r.status === 'fulfilled' && r.value.ok).length;
    const rechazadas = resultados.filter(
      (r) => r.status === 'fulfilled' && !r.value.ok && r.value.motivo === 'saldo_insuficiente',
    ).length;
    expect(hechas + rechazadas).toBe(200);
    expect(hechas).toBeGreaterThan(0);

    const saldos = await e.saldos();
    const red = ['master:MC', 'agente:C1', 'agente:C2', 'agente:C3'].map(
      (n) => saldos.get(n) ?? 0n,
    );
    expect(red.every((s) => s >= 0n)).toBe(true);
    // El dinero de la red no cambia: solo se mueve dentro de ella
    expect(red.reduce((a, b) => a + b, 0n)).toBe(30_000n);
  });

  it('dos movimientos simultáneos sobre la misma cuenta dejan el saldo exacto, aun sin el libro', async () => {
    // Con SQL directo, sin los bloqueos de libro: el disparador del saldo actualiza la fila con
    // su propio bloqueo, así que ninguna suma se pierde
    const m = await e.master('MS');
    const cuentaMaster = primera(
      (
        await base.consultas.execute<{ id: string }>(
          sql`SELECT id FROM cuenta WHERE tipo = 'master' AND master_id = ${m}`,
        )
      ).rows,
    ).id;
    const banco = primera(
      (
        await base.consultas.execute<{ id: string }>(
          sql`SELECT id FROM cuenta WHERE tipo = 'banco_respaldo'`,
        )
      ).rows,
    ).id;
    const [uno, dos] = await Promise.all([
      clienteDe(contenedor, 'api_aplicacion'),
      clienteDe(contenedor, 'api_aplicacion'),
    ]);
    try {
      const asiento = async (c: Client, importe: bigint): Promise<void> => {
        const op = await e.operacion('recarga_master');
        await c.query('BEGIN');
        const { rows } = await c.query<{ id: string }>(
          "INSERT INTO asiento (operacion_id, tipo, clase) VALUES ($1, 'recarga_master_banco', 'apertura') RETURNING id",
          [op],
        );
        await c.query(
          'INSERT INTO movimiento (asiento_id, cuenta_id, importe) VALUES ($1, $2, $3), ($1, $4, $5)',
          [primera(rows).id, banco, (-importe).toString(), cuentaMaster, importe.toString()],
        );
      };
      await asiento(uno, 1_000n);
      // El segundo espera al primero en la fila de la cuenta
      const segundo = asiento(dos, 2_500n).then(() => dos.query('COMMIT'));
      await new Promise((r) => setTimeout(r, 200));
      await uno.query('COMMIT');
      await segundo;
    } finally {
      await Promise.all([uno.end(), dos.end()]);
    }
    expect(await e.saldo('master:MS')).toBe(3_500n);

    // Y cien a la vez con el libro
    await Promise.all(Array.from({ length: 100 }, () => e.ingresoBancario(m, 10n)));
    expect(await e.saldo('master:MS')).toBe(4_500n);
  });
});

/**
 * La misma `tx`, pero la consulta número `n` falla. El libro solo usa `execute`, así que se
 * puede provocar un fallo en cada paso sin tocar el código de producción.
 */
function fallaEn(tx: Consultas, n: number, contador: { consultas: number }): Consultas {
  return new Proxy(tx, {
    get(objetivo, nombre): unknown {
      const valor: unknown = Reflect.get(objetivo, nombre, objetivo);
      if (nombre !== 'execute' || typeof valor !== 'function') return valor;
      return (...argumentos: unknown[]): unknown => {
        contador.consultas++;
        if (contador.consultas === n) return Promise.reject(new Error('fallo provocado'));
        return Reflect.apply(valor, objetivo, argumentos);
      };
    },
  });
}

describe('fallos', () => {
  it('un fallo provocado en cada paso no deja rastro', async () => {
    const r = { m: await e.master('MF'), a: '' };
    r.a = await e.agencia('AF', r.m);
    await e.ingresoBancario(r.m, 500_000n);
    await e.recargarAgencia(r.a, 300_000n);
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);

    // Anular con devolver comisión es la operación con más pasos del libro
    const anular = (tx: Consultas) =>
      libro.anularEnvioAgencia(tx, {
        operacionId: op,
        iva: x(300n),
        quien: 'central',
        devolverComision: true,
      });
    const sinFallo = { consultas: 0 };
    let pasos = 0;
    // Cuenta los pasos sin confirmar nada
    await base
      .transaccion(async (tx) => {
        await anular(fallaEn(tx, Number.MAX_SAFE_INTEGER, sinFallo));
        pasos = sinFallo.consultas;
        throw new Error('deshacer');
      })
      .catch(() => undefined);
    expect(pasos).toBeGreaterThan(5);

    for (let n = 1; n <= pasos; n++) {
      const antes = await e.saldos();
      const asientos = await e.asientos();
      await expect(
        base.transaccion((tx) => anular(fallaEn(tx, n, { consultas: 0 }))),
      ).rejects.toThrow('fallo provocado');
      expect(await e.saldos()).toEqual(antes);
      expect(await e.asientos()).toBe(asientos);
    }
    // Y sin fallo, se hace una vez
    exigir(await base.transaccion((tx) => anular(tx)));
  });
});

describe('orden de bloqueo', () => {
  it('el libro bloquea él mismo al master, y si quien llama ya lo bloqueó no cambia nada', async () => {
    const m = await e.master('MB');
    const a = await e.agencia('AB', m);
    await e.ingresoBancario(m, 1_000n);
    const op = await e.operacion('recarga_agente');
    exigir(
      await base.transaccion(async (tx) => {
        await bloquear(tx, 'master', [m]);
        return libro.recargaAgente(tx, { operacionId: op, agenciaId: a, importe: x(400n) });
      }),
    );
    expect(await e.saldo('agente:AB')).toBe(400n);
  });

  it('si quien llama bloqueó antes algo posterior al master, falla sin escribir nada', async () => {
    const m = await e.master('MO');
    const a = await e.agencia('AO', m);
    await e.ingresoBancario(m, 1_000n);
    const op = await e.operacion('recarga_agente');
    const asientos = await e.asientos();
    await expect(
      base.transaccion(async (tx) => {
        // La agencia va después del master en docs/03
        await bloquear(tx, 'agencia', [a]);
        return libro.recargaAgente(tx, { operacionId: op, agenciaId: a, importe: x(400n) });
      }),
    ).rejects.toThrow(ErrorDeOrdenDeBloqueo);
    expect(await e.asientos()).toBe(asientos);
  });

  it('dentro de una tabla, por id: un id menor después de uno mayor falla', async () => {
    const [m1, m2] = [await e.master('MX'), await e.master('MY')];
    const [menor, mayor] = [m1, m2].sort();
    await expect(
      base.transaccion(async (tx) => {
        await bloquear(tx, 'master', [mayor ?? '']);
        await bloquear(tx, 'master', [menor ?? '']);
      }),
    ).rejects.toThrow(ErrorDeOrdenDeBloqueo);
    // Juntos, o en orden, sí
    await base.transaccion(async (tx) => {
      await bloquear(tx, 'master', [mayor ?? '', menor ?? '']);
      await bloquear(tx, 'master', [menor ?? '']);
      await bloquear(tx, 'agencia', []);
    });
  });
});
