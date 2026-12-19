import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { contenedorDePostgres, ejecutar, levantarApi, variablesDe } from '../apoyo/postgres.js';

const PROGRAMAS = [
  ['api', 'BD_URL_APLICACION'],
  ['trabajador', 'BD_URL_APLICACION'],
  ['migrar', 'BD_URL_MIGRACION'],
] as const;

/** Hace de «base externa»: anota si alguien intenta conectarse. */
let externa: Server;
let conexiones = 0;
let urlExterna: string;

beforeAll(async () => {
  externa = createServer((socket) => {
    conexiones++;
    socket.destroy();
  }).listen(0, '127.0.0.1');
  await new Promise((resolver) => externa.once('listening', resolver));
  const { port } = externa.address() as AddressInfo;
  urlExterna = `postgresql://usuario:contrasena-secreta@127.0.0.1:${String(port)}/api`;
});

afterAll(() => externa.close());
afterEach(() => vi.unstubAllEnvs());

describe.each(PROGRAMAS)('%s', (programa, variable) => {
  it.each(['ensayo', 'produccion'])('no arranca en %s sin sslmode=verify-full', async (entorno) => {
    conexiones = 0;
    for (const modo of ['', 'disable', 'prefer', 'require', 'verify-ca']) {
      const { codigo, salida } = await ejecutar(programa, {
        APP_NAME: 'Prueba',
        ENTORNO: entorno,
        [variable]: modo === '' ? urlExterna : `${urlExterna}?sslmode=${modo}`,
      });
      expect(codigo).toBe(1);
      expect(salida).toContain(`${variable} debe llevar sslmode=verify-full`);
      expect(salida).not.toMatch(/contrasena-secreta|postgresql:|127\.0\.0\.1/);
    }
    expect(conexiones).toBe(0);
  });

  it('sin una variable obligatoria no arranca y la nombra', async () => {
    const completas = { APP_NAME: 'Prueba', ENTORNO: 'local', [variable]: urlExterna };
    for (const falta of Object.keys(completas)) {
      const { codigo, salida } = await ejecutar(programa, { ...completas, [falta]: '' });
      expect(codigo).toBe(1);
      expect(salida).toContain(`${falta} es obligatoria`);
    }
  });
});

it('las pruebas usan su propio contenedor aunque las variables apunten a otro servidor', async () => {
  vi.stubEnv('BD_URL_APLICACION', urlExterna);
  vi.stubEnv('BD_URL_MIGRACION', urlExterna);
  conexiones = 0;

  const contenedor = await contenedorDePostgres().start();
  try {
    expect((await ejecutar('migrar', variablesDe(contenedor))).codigo).toBe(0);
    const { api, url } = await levantarApi(variablesDe(contenedor));
    expect((await fetch(`${url}/listo`)).status).toBe(200);
    await api.close();
  } finally {
    await contenedor.stop();
  }
  expect(conexiones).toBe(0);
});
