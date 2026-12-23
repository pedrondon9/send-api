import { spawn } from 'node:child_process';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { contenedorDePostgres, ejecutar, levantarApi, variablesDe } from '../apoyo/postgres.js';
import { CLAVES_DE_PRUEBA } from '../apoyo/claves.js';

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

describe('un error sin capturar en el programa compilado', () => {
  const lanzar = {
    uncaughtException: 'setTimeout(() => { throw error; });',
    unhandledRejection: 'void Promise.reject(error);',
  };

  it.each(Object.entries(lanzar))('%s sale con 1 sin teléfono ni hash', async (_, como) => {
    const programa = `
      import { DrizzleQueryError } from 'drizzle-orm';
      import { arrancar } from './dist/infra/arrancar.js';
      const dePostgres = Object.assign(new Error('Key (telefono)=(+240222123456) already exists.'),
        { severity: 'ERROR', code: '23505' });
      const error = new DrizzleQueryError('insert into "cliente" values ($1, $2)',
        ['+240222123456', '$argon2id$v=19$aGFzaA'], dePostgres);
      await arrancar('api', async () => { ${como} });
    `;
    const { codigo, salida } = await new Promise<{ codigo: number | null; salida: string }>(
      (resolver, rechazar) => {
        const proceso = spawn(process.execPath, ['--input-type=module', '-e', programa], {
          env: {
            SystemRoot: process.env['SystemRoot'],
            APP_NAME: 'Prueba',
            ENTORNO: 'local',
            BD_URL_APLICACION: urlExterna,
            ...CLAVES_DE_PRUEBA,
          },
        });
        let texto = '';
        proceso.stdout.on('data', (t: Buffer) => (texto += t.toString()));
        proceso.stderr.on('data', (t: Buffer) => (texto += t.toString()));
        proceso.once('error', rechazar);
        proceso.once('close', (c) => {
          resolver({ codigo: c, salida: texto });
        });
      },
    );
    expect(codigo).toBe(1);
    expect(salida).toContain('sin capturar: se para el proceso');
    expect(salida).not.toContain('222123456');
    expect(salida).not.toContain('argon2');
  });
});
