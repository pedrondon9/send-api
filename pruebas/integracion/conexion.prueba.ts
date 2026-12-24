import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { setTimeout as esperar } from 'node:timers/promises';
import { Controller, Get, Inject, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BaseDeDatos, type Consultas } from '../../src/infra/base-de-datos/base-de-datos.js';
import { Publica } from '../../src/infra/http/rutas-servidas.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';
import {
  conCliente,
  contenedorDePostgres,
  ejecutar,
  levantarApi,
  urlDe,
  variablesDe,
} from '../apoyo/postgres.js';

@Publica()
@Controller('prueba')
class ControladorDePrueba {
  constructor(@Inject(BaseDeDatos) private readonly base: BaseDeDatos) {}

  @Get('consulta')
  async consulta(): Promise<unknown> {
    const { rows } = await this.base.consultas.execute(sql`SELECT 1 AS uno`);
    return rows[0];
  }

  @Get('transaccion')
  async transaccion(): Promise<unknown> {
    return this.base.transaccion(async (tx) => (await tx.execute(sql`SELECT 1 AS uno`)).rows[0]);
  }
}

@Module({ controllers: [ControladorDePrueba] })
class ModuloDePrueba {}

let contenedor: StartedPostgreSqlContainer;
let api: NestExpressApplication;
let base: BaseDeDatos;
let url: string;
let lineas: string[];

beforeAll(async () => {
  contenedor = await contenedorDePostgres().start();
  await ejecutar('migrar', variablesDe(contenedor));
  await conCliente(contenedor, 'api_migracion', async (c) => {
    await c.query('CREATE TABLE apunte (valor int PRIMARY KEY)');
    await c.query('GRANT SELECT, INSERT ON apunte TO api_aplicacion');
  });
});

afterAll(() => contenedor.stop());

beforeEach(async () => {
  ({ api, url, lineas } = await levantarApi(
    variablesDe(contenedor, {
      BD_POOL_MAXIMO: '2',
      BD_ESPERA_CONEXION_MS: '500',
      BD_ESPERA_CONSULTA_MS: '1000',
      BD_ESPERA_BLOQUEO_MS: '300',
      BD_ESPERA_INACTIVA_MS: '1000',
      BD_ESPERA_TRANSACCION_MS: '1500',
    }),
    [ModuloDePrueba],
  ));
  base = api.get(BaseDeDatos);
});

afterEach(() => api.close());

async function guardados(): Promise<number[]> {
  const { rows } = await conCliente(contenedor, 'postgres', (c) =>
    c.query<{ valor: number }>('SELECT valor FROM apunte ORDER BY valor'),
  );
  return rows.map((f) => f.valor);
}

describe('pool agotado', () => {
  it.each(['consulta', 'transaccion'])(
    'una petición (%s) falla en su plazo, /listo sigue bien y después se recupera',
    async (ruta) => {
      const soltar = Promise.withResolvers<undefined>();
      const ocupadas = [1, 2].map(() =>
        base.transaccion(async (tx) => {
          await tx.execute(sql`SELECT 1`);
          await soltar.promise;
        }),
      );
      await esperar(100);

      const inicio = performance.now();
      const respuesta = await fetch(`${url}/prueba/${ruta}`);
      const duracion = performance.now() - inicio;
      expect(respuesta.status).toBe(503);
      expect(await respuesta.json()).toMatchObject({ codigo: 'NO_DISPONIBLE', detalle: {} });
      expect(duracion).toBeGreaterThan(400);
      expect(duracion).toBeLessThan(900);
      expect((await fetch(`${url}/listo`)).status).toBe(200);

      soltar.resolve(undefined);
      await Promise.all(ocupadas);
      expect((await fetch(`${url}/prueba/${ruta}`)).status).toBe(200);
    },
  );
});

describe('transacciones', () => {
  it('confirma lo que se escribe y revierte si algo falla', async () => {
    await base.transaccion((tx) => tx.execute(sql`INSERT INTO apunte VALUES (1)`));
    const fallo = new Error('fallo de negocio');
    await expect(
      base.transaccion(async (tx) => {
        await tx.execute(sql`INSERT INTO apunte VALUES (2)`);
        throw fallo;
      }),
    ).rejects.toBe(fallo);
    expect(await guardados()).toEqual([1]);
  });

  it('falla si el trabajo se traga el error de una consulta', async () => {
    await expect(
      base.transaccion(async (tx) => {
        await tx.execute(sql`INSERT INTO apunte VALUES (3)`);
        await tx.execute(sql`SELECT 1 / 0`).catch(() => undefined);
      }),
    ).rejects.toThrow('se ha revertido');
    expect(await guardados()).not.toContain(3);
  });

  it('una transacción de Drizzle dentro falla y no confirma nada a medias', async () => {
    const fallo = new Error('fallo de negocio');
    let anidada: unknown;
    await expect(
      base.transaccion(async (tx) => {
        await tx.execute(sql`INSERT INTO apunte VALUES (21)`);
        // Se esquiva el tipo a propósito, como haría quien no lo conoce
        const conTransaccion = tx as unknown as NodePgDatabase;
        await conTransaccion
          .transaction((otra) => otra.execute(sql`INSERT INTO apunte VALUES (22)`))
          .catch((error: unknown) => {
            anidada = error;
          });
        await tx.execute(sql`INSERT INTO apunte VALUES (23)`);
        throw fallo;
      }),
    ).rejects.toBe(fallo);
    expect((await guardados()).filter((v) => v >= 21 && v <= 23)).toEqual([]);
    expect(anidada).toBeInstanceOf(Error);

    const suelta = base.consultas as unknown as NodePgDatabase;
    await expect(
      suelta.transaction((otra) => otra.execute(sql`INSERT INTO apunte VALUES (24)`)),
    ).rejects.toThrow('BaseDeDatos.transaccion');
    expect(await guardados()).not.toContain(24);
  });

  it('una consulta rezagada tras revertir falla y no guarda nada', async () => {
    const fallo = new Error('fallo de negocio');
    const rezagada = Promise.withResolvers<unknown>();
    await expect(
      base.transaccion((tx) =>
        Promise.all([
          (async () => {
            await tx.execute(sql`INSERT INTO apunte VALUES (31)`);
            throw fallo;
          })(),
          (async () => {
            await esperar(300);
            await tx
              .execute(sql`INSERT INTO apunte VALUES (32)`)
              .then(rezagada.resolve, rezagada.resolve);
          })(),
        ]),
      ),
    ).rejects.toBe(fallo);
    const resultado = await rezagada.promise;
    expect((await guardados()).filter((v) => v === 31 || v === 32)).toEqual([]);
    expect(resultado).toBeInstanceOf(Error);
  });

  it('tx no sirve después de confirmar', async () => {
    let guardada: Consultas | undefined;
    await base.transaccion(async (tx) => {
      guardada = tx;
      await tx.execute(sql`INSERT INTO apunte VALUES (33)`);
    });
    await expect(guardada?.execute(sql`INSERT INTO apunte VALUES (34)`)).rejects.toThrow();
    expect(await guardados()).toContain(33);
    expect(await guardados()).not.toContain(34);
  });

  it('corta en su plazo una transacción larga aunque cada consulta sea corta', async () => {
    const inicio = performance.now();
    const larga = base.transaccion(async (tx) => {
      await tx.execute(sql`INSERT INTO apunte VALUES (4)`);
      for (let i = 0; i < 20; i++) await tx.execute(sql`SELECT pg_sleep(0.3)`);
    });
    await expect(larga).rejects.toThrow();
    expect(performance.now() - inicio).toBeLessThan(2500);
    expect(await guardados()).not.toContain(4);
    // El proceso sigue vivo y el pool no guarda la conexión rota
    for (let i = 0; i < 4; i++) {
      expect((await fetch(`${url}/prueba/transaccion`)).status).toBe(200);
    }
  });

  it('una conexión cortada entre dos consultas no tira el proceso', async () => {
    await expect(
      base.transaccion(async (tx) => {
        await tx.execute(sql`INSERT INTO apunte VALUES (5)`);
        await conCliente(contenedor, 'postgres', (c) =>
          c.query(
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'api_aplicacion'",
          ),
        );
        await esperar(200);
      }),
    ).rejects.toThrow();
    expect(await guardados()).not.toContain(5);
    expect((await fetch(`${url}/prueba/consulta`)).status).toBe(200);
  });

  it('una consulta lenta y un bloqueo ajeno se cortan en su plazo', async () => {
    await expect(
      base.transaccion((tx) => tx.execute(sql`SELECT pg_sleep(5)`)),
    ).rejects.toMatchObject({ cause: { code: '57014' } });
    await conCliente(contenedor, 'postgres', async (c) => {
      await c.query('BEGIN');
      await c.query('LOCK TABLE apunte');
      await expect(
        base.transaccion((tx) => tx.execute(sql`SELECT * FROM apunte`)),
      ).rejects.toMatchObject({ cause: { code: '55P03' } });
      await c.query('ROLLBACK');
    });
  });
});

it('si faltan migraciones, /listo falla; si la base tiene otras más nuevas, no', async () => {
  const cambiar = (consulta: string) =>
    conCliente(contenedor, 'postgres', (c) => c.query(consulta));

  await cambiar("INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('x', 9e12)");
  expect((await fetch(`${url}/listo`)).status).toBe(200);

  await cambiar('UPDATE drizzle.__drizzle_migrations SET created_at = -created_at');
  const respuesta = await fetch(`${url}/listo`);
  expect(respuesta.status).toBe(503);
  expect(await respuesta.text()).not.toContain('migra');
  expect(lineas.join('')).toContain('Faltan migraciones: 0000_');

  await cambiar('UPDATE drizzle.__drizzle_migrations SET created_at = -created_at');
  expect((await fetch(`${url}/listo`)).status).toBe(200);
});

it('al cerrar la API no queda ninguna conexión abierta', async () => {
  await fetch(`${url}/prueba/consulta`);
  await fetch(`${url}/listo`);
  await api.close();
  await expect
    .poll(async () => {
      const { rows } = await conCliente(contenedor, 'postgres', (c) =>
        c.query("SELECT 1 FROM pg_stat_activity WHERE usename = 'api_aplicacion'"),
      );
      return rows.length;
    })
    .toBe(0);
});

it.each([
  ['api', 'API en marcha'],
  ['trabajador', 'Trabajador en marcha'],
] as const)('el programa compilado %s arranca', async (programa, mensaje) => {
  const { salida } = await ejecutar(programa, variablesDe(contenedor, { PUERTO: '0' }), mensaje);
  expect(salida).toContain(mensaje);
  expect(salida).not.toContain('"nivel":"error"');
});

describe('BD_ESPERA_BLOQUEO_MS frente a deadlock_timeout', () => {
  const PROGRAMAS = [
    ['api', 'API en marcha'],
    ['trabajador', 'Trabajador en marcha'],
  ] as const;

  it.each(PROGRAMAS)(
    '%s no arranca si no es mayor que deadlock_timeout',
    async (programa, mensaje) => {
      // El servidor de pruebas usa el valor por omisión: 1 s
      for (const espera of ['1000', '400']) {
        const { codigo, salida } = await ejecutar(
          programa,
          variablesDe(contenedor, { PUERTO: '0', BD_ESPERA_BLOQUEO_MS: espera }),
          mensaje,
        );
        expect(codigo).toBe(1);
        expect(salida).toContain('BD_ESPERA_BLOQUEO_MS debe ser mayor que deadlock_timeout');
        expect(salida).toContain('(1000 ms)');
        expect(salida).not.toContain(mensaje);
      }
    },
  );

  it.each(PROGRAMAS)(
    '%s lee el valor del servidor para su usuario, en otra unidad',
    async (programa, mensaje) => {
      const cambiar = (consulta: string) =>
        conCliente(contenedor, 'postgres', (c) => c.query(consulta));
      await cambiar("ALTER ROLE api_aplicacion SET deadlock_timeout = '250ms'");
      try {
        const arranca = await ejecutar(
          programa,
          variablesDe(contenedor, { PUERTO: '0', BD_ESPERA_BLOQUEO_MS: '300' }),
          mensaje,
        );
        expect(arranca.salida).toContain(mensaje);
        const noArranca = await ejecutar(
          programa,
          variablesDe(contenedor, { PUERTO: '0', BD_ESPERA_BLOQUEO_MS: '250' }),
          mensaje,
        );
        expect(noArranca.codigo).toBe(1);
        expect(noArranca.salida).toContain('(250 ms)');
      } finally {
        await cambiar('ALTER ROLE api_aplicacion RESET deadlock_timeout');
      }
    },
  );

  it.each(PROGRAMAS)(
    '%s arranca si la base no contesta, y lo avisa (decisión 61)',
    async (programa, mensaje) => {
      // Un puerto en el que nadie escucha
      const cerrado = createServer().listen(0, '127.0.0.1');
      await new Promise((r) => cerrado.once('listening', r));
      const puerto = (cerrado.address() as AddressInfo).port;
      await new Promise((r) => cerrado.close(r));
      const destino = new URL(urlDe(contenedor, 'api_aplicacion'));
      destino.host = `127.0.0.1:${String(puerto)}`;
      const variables = variablesDe(contenedor, { PUERTO: '0', BD_ESPERA_BLOQUEO_MS: '400' });
      variables['BD_URL_APLICACION'] = destino.toString();
      const { salida } = await ejecutar(programa, variables, mensaje);
      expect(salida).toContain('BD_ESPERA_BLOQUEO_MS no se ha comparado con deadlock_timeout');
      expect(salida).toContain(mensaje);
    },
  );
});

describe('plazos que solo cubre una opción', () => {
  /** Una BaseDeDatos aparte, con plazos propios, que se cierra al terminar. */
  async function conBase(
    cambios: Record<string, string>,
    trabajo: (otra: BaseDeDatos) => Promise<void>,
    urlAplicacion?: string,
  ): Promise<void> {
    const variables = variablesDe(contenedor, cambios);
    if (urlAplicacion !== undefined) variables['BD_URL_APLICACION'] = urlAplicacion;
    const otra = new BaseDeDatos({
      proceso: 'prueba',
      base: leerConfiguracion('api', variables).base,
      registro: crearRegistro('prueba', { write: () => undefined }),
    });
    try {
      await trabajo(otra);
    } finally {
      await otra.onApplicationShutdown();
    }
  }

  it('una transacción quieta se corta por idle_in_transaction_session_timeout', async () => {
    await conBase(
      { BD_ESPERA_INACTIVA_MS: '500', BD_ESPERA_TRANSACCION_MS: '50000' },
      async (otra) => {
        await expect(
          otra.transaccion(async (tx) => {
            await tx.execute(sql`INSERT INTO apunte VALUES (41)`);
            await esperar(1500);
            await tx.execute(sql`SELECT 1`);
          }),
        ).rejects.toMatchObject({ code: '25P03' });
      },
    );
    expect(await guardados()).not.toContain(41);
  });

  it('si el servidor deja de responder, query_timeout corta la consulta', async () => {
    // Reenvía los datos hasta que se congela; entonces calla sin cerrar, como una red cortada
    let congelado = false;
    const sockets = new Set<Socket>();
    const proxy = createServer((cliente) => {
      const servidor = connect(contenedor.getPort(), contenedor.getHost());
      for (const [de, a] of [
        [cliente, servidor],
        [servidor, cliente],
      ] as const) {
        sockets.add(de);
        de.on('data', (datos) => {
          if (!congelado) a.write(datos);
        });
        de.on('error', () => undefined);
        de.on('close', () => a.destroy());
      }
    }).listen(0, '127.0.0.1');
    await new Promise((resolver) => proxy.once('listening', resolver));
    const destino = new URL(urlDe(contenedor, 'api_aplicacion'));
    destino.host = `127.0.0.1:${String((proxy.address() as AddressInfo).port)}`;

    try {
      await conBase(
        { BD_ESPERA_CONSULTA_MS: '500' },
        async (otra) => {
          await otra.consultas.execute(sql`SELECT 1`);
          congelado = true;
          const inicio = performance.now();
          const plazo = esperar(6000).then(() => 'sin respuesta');
          try {
            await expect(
              Promise.race([otra.consultas.execute(sql`SELECT 1`), plazo]),
            ).rejects.toMatchObject({ cause: { message: 'Query read timeout' } });
            expect(performance.now() - inicio).toBeLessThan(3000);
          } finally {
            // Antes de cerrar la base: si no, el cierre espera a la consulta colgada
            for (const s of sockets) s.destroy();
          }
        },
        destino.toString(),
      );
    } finally {
      for (const s of sockets) s.destroy();
      proxy.close();
    }
  });
});
