import type { AddressInfo } from 'node:net';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { esquemaError } from '../../src/contratos/errores.js';
import type { DefinicionDeRuta } from '../../src/contratos/ruta.js';
import { RUTAS } from '../../src/contratos/rutas/index.js';
import { crearApi } from '../../src/crear-api.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import {
  comprobarPermisos,
  moduloDeRutasSinNegocio,
  rutaDeExpress,
} from '../../src/infra/http/rutas-del-contrato.js';
import { CLAVES_DE_PRUEBA } from '../apoyo/claves.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';

let api: NestExpressApplication;
let base: string;

beforeAll(async () => {
  const configuracion = leerConfiguracion('api', {
    APP_NAME: 'Prueba',
    ENTORNO: 'local',
    BD_URL_APLICACION: 'postgresql://a:b@127.0.0.1:1/c',
    ...CLAVES_DE_PRUEBA,
  });
  api = await crearApi(configuracion, crearRegistro('prueba', { write: () => undefined }));
  await api.listen(0);
  const { port } = api.getHttpServer().address() as AddressInfo;
  base = `http://127.0.0.1:${String(port)}`;
});

afterAll(() => api.close());

/** La ruta con valores de ejemplo en sus parámetros. */
function rutaConValores(ruta: string): string {
  return ruta.replace(/\{(\w+)\}/g, (_, nombre: string) =>
    nombre === 'ref' ? 'ENV-ABCD1234' : '0193b3a4-2f6e-7c3d-9a1b-4c5d6e7f8a9b',
  );
}

describe('las rutas sin negocio responden 501 con el formato común', () => {
  it.each(RUTAS.map((r) => [`${r.metodo.toUpperCase()} ${r.ruta}`, r] as const))(
    '%s',
    async (_nombre, ruta) => {
      const respuesta = await fetch(`${base}/api/v1${rutaConValores(ruta.ruta)}`, {
        method: ruta.metodo.toUpperCase(),
        headers: { 'content-type': 'application/json' },
        ...(ruta.metodo === 'get' || ruta.metodo === 'delete' ? {} : { body: '{}' }),
      });
      expect(respuesta.status).toBe(501);
      // Esquema estricto: un campo de más o de menos falla
      const cuerpo = esquemaError.parse(await respuesta.json());
      expect(cuerpo.codigo).toBe('NO_IMPLEMENTADO');
      expect(cuerpo.detalle).toEqual({});
      expect(cuerpo.peticion).toMatch(/^[0-9a-f-]{36}$/);
    },
  );

  it('el esquema de error es estricto: un campo de más no pasa', async () => {
    const respuesta = await fetch(`${base}/api/v1/yo`);
    const cuerpo = (await respuesta.json()) as Record<string, unknown>;
    expect(esquemaError.safeParse(cuerpo).success).toBe(true);
    expect(esquemaError.safeParse({ ...cuerpo, traza: 'x' }).success).toBe(false);
  });

  it('una ruta que no está en el contrato responde 404, no 501', async () => {
    const respuesta = await fetch(`${base}/api/v1/no-existe`);
    expect(respuesta.status).toBe(404);
    expect(esquemaError.parse(await respuesta.json()).codigo).toBe('NO_ENCONTRADO');
  });

  it('un método que la ruta no tiene no responde 501', async () => {
    const respuesta = await fetch(`${base}/api/v1/yo`, { method: 'PUT' });
    expect(respuesta.status).toBe(404);
  });

  it('/salud sigue fuera del contrato y con su respuesta', async () => {
    const respuesta = await fetch(`${base}/salud`);
    expect(respuesta.status).toBe(200);
    expect(z.strictObject({ estado: z.literal('bien') }).parse(await respuesta.json())).toEqual({
      estado: 'bien',
    });
  });
});

describe('denegado por defecto', () => {
  const ruta = RUTAS[0];
  if (ruta === undefined) throw new Error('sin rutas');

  it.each([
    ['sin permiso', { ...ruta, permiso: undefined }],
    ['con un permiso que no existe', { ...ruta, permiso: 'todo.hacer' }],
  ])('una ruta %s impide arrancar y se nombra', (_nombre, mala) => {
    const rutas = [mala as unknown as DefinicionDeRuta];
    expect(() => {
      comprobarPermisos(rutas);
    }).toThrow(`${ruta.metodo.toUpperCase()} ${ruta.ruta}`);
    expect(() => moduloDeRutasSinNegocio(rutas)).toThrow('Rutas sin permiso declarado');
  });

  it('todas las rutas del contrato declaran un permiso conocido', () => {
    expect(() => {
      comprobarPermisos(RUTAS);
    }).not.toThrow();
  });
});

it('convierte los parámetros a la forma de Express', () => {
  expect(rutaDeExpress('/agencia/envios/{ref}/pagar')).toBe('/agencia/envios/:ref/pagar');
  expect(rutaDeExpress('/admin/a/{id}/b/{otroId}')).toBe('/admin/a/:id/b/:otroId');
});
