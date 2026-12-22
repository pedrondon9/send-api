import { createServer, type AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { getContainerRuntimeClient } from 'testcontainers';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { contenedorDePostgres, ejecutar, levantarApi, variablesDe } from '../apoyo/postgres.js';

const ESPERA_LISTO_MS = 1000;

let contenedor: StartedPostgreSqlContainer;
let api: NestExpressApplication;
let url: string;

async function puertoLibre(): Promise<number> {
  const servidor = createServer().listen(0, '127.0.0.1');
  await new Promise((resolver) => servidor.once('listening', resolver));
  const { port } = servidor.address() as AddressInfo;
  await new Promise((resolver) => servidor.close(resolver));
  return port;
}

async function controlar() {
  return (await getContainerRuntimeClient()).container.getById(contenedor.getId());
}

async function medir(ruta: string): Promise<{ estado: number; ms: number }> {
  const inicio = performance.now();
  const { status } = await fetch(url + ruta);
  return { estado: status, ms: performance.now() - inicio };
}

beforeAll(async () => {
  // Puerto fijo: uno asignado por Docker cambiaría al volver a arrancar el contenedor
  contenedor = await contenedorDePostgres()
    .withExposedPorts({ container: 5432, host: await puertoLibre() })
    .start();
  const variables = variablesDe(contenedor, { BD_ESPERA_LISTO_MS: String(ESPERA_LISTO_MS) });
  await ejecutar('migrar', variables);
  ({ api, url } = await levantarApi(variables));
});

afterAll(async () => {
  await api.close();
  await contenedor.stop();
});

async function comprobarCaida(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const listo = await medir('/listo');
    expect(listo.estado).toBe(503);
    expect(listo.ms).toBeLessThan(ESPERA_LISTO_MS + 500);
    const salud = await medir('/salud');
    expect(salud.estado).toBe(200);
    expect(salud.ms).toBeLessThan(500);
  }
}

async function comprobarVuelta(): Promise<void> {
  await expect
    .poll(async () => (await medir('/listo')).estado, { timeout: 30_000, interval: 250 })
    .toBe(200);
}

it('con la base parada, /listo falla en su plazo y /salud responde; al volver, se recupera', async () => {
  expect((await medir('/listo')).estado).toBe(200);
  const control = await controlar();
  await control.stop();
  await comprobarCaida();
  await control.start();
  await comprobarVuelta();
});

it('lo mismo si la base no contesta, sin cerrar la conexión', async () => {
  const control = await controlar();
  await control.pause();
  try {
    await comprobarCaida();
  } finally {
    await control.unpause();
  }
  await comprobarVuelta();
});

it('la API arranca aunque la base esté parada', async () => {
  const control = await controlar();
  await control.stop();
  const otra = await levantarApi(variablesDe(contenedor, { BD_ESPERA_LISTO_MS: '500' }));
  try {
    expect((await fetch(`${otra.url}/salud`)).status).toBe(200);
    expect((await fetch(`${otra.url}/listo`)).status).toBe(503);
    await control.start();
    await expect
      .poll(async () => (await fetch(`${otra.url}/listo`)).status, { timeout: 30_000 })
      .toBe(200);
  } finally {
    await otra.api.close();
  }
});
