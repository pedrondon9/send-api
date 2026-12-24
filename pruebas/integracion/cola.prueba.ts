import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { COLAS, crearCola } from '../../src/infra/base-de-datos/cola.js';
import { baseDeDatosDe, baseMigrada, codigoDeFallo, primera } from '../apoyo/libro.js';
import { conCliente } from '../apoyo/postgres.js';

let contenedor: StartedPostgreSqlContainer;

beforeAll(async () => {
  contenedor = await baseMigrada();
});

afterAll(() => contenedor.stop());

it('pg-boss funciona con el usuario de la aplicación, sin crear nada', async () => {
  const base = baseDeDatosDe(contenedor);
  const cola = crearCola((texto, valores) => base.ejecutarTexto(texto, valores), 'trabajador');
  const errores: unknown[] = [];
  cola.on('error', (error) => errores.push(error));
  const hecho = Promise.withResolvers<unknown>();
  try {
    await cola.start();
    await cola.work(COLAS.limpieza, { pollingIntervalSeconds: 0.5 }, (trabajos) => {
      hecho.resolve(trabajos[0]?.data);
      return Promise.resolve();
    });
    await cola.schedule(COLAS.limpieza, '7 * * * *');
    // Programarla otra vez, como hace cada arranque, no la duplica
    await cola.schedule(COLAS.limpieza, '7 * * * *');
    expect(await cola.getSchedules()).toHaveLength(1);
    await cola.send(COLAS.limpieza, { prueba: 1 });
    expect(await hecho.promise).toEqual({ prueba: 1 });
    // El mantenimiento tampoco necesita más permisos
    await cola.supervise();
    expect(errores).toEqual([]);
  } finally {
    await cola.stop({ graceful: false });
    await base.onApplicationShutdown();
  }
});

it('la aplicación no puede cambiar el esquema de la cola', async () => {
  for (const sentencia of [
    'CREATE TABLE pgboss.intrusa (id int)',
    'DROP TABLE pgboss.job',
    'UPDATE pgboss.version SET version = 1',
  ]) {
    expect(
      await codigoDeFallo(conCliente(contenedor, 'api_aplicacion', (c) => c.query(sentencia))),
    ).toBe('42501');
  }
});

it('la migración crea las ciudades iniciales con su región', async () => {
  const filas = await conCliente(contenedor, 'api_aplicacion', async (c) => {
    const { rows } = await c.query<{ region: string; n: string }>(
      'SELECT region, count(*)::text AS n FROM ciudad WHERE activa GROUP BY region ORDER BY region',
    );
    return rows;
  });
  expect(filas).toEqual([
    { region: 'continental', n: '12' },
    { region: 'insular', n: '5' },
  ]);
  expect(primera(filas).region).toBe('continental');
});
