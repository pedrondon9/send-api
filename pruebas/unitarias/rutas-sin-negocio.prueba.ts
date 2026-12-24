import type { AddressInfo } from 'node:net';
import { Controller, Get, Module } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { esquemaError } from '../../src/contratos/errores.js';
import type { DefinicionDeRuta } from '../../src/contratos/ruta.js';
import { RUTAS } from '../../src/contratos/rutas/index.js';
import { RUTAS_SIN_NEGOCIO } from '../../src/api.module.js';
import { crearApi } from '../../src/crear-api.js';
import {
  leerConfiguracion,
  type Configuracion,
} from '../../src/infra/configuracion/configuracion.js';
import {
  comprobarPermisos,
  moduloDeRutasSinNegocio,
} from '../../src/infra/http/rutas-del-contrato.js';
import { rutaDeExpress } from '../../src/infra/http/rutas-servidas.js';
import { CLAVES_DE_PRUEBA } from '../apoyo/claves.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';

let api: NestExpressApplication;
let base: string;
let configuracion: Configuracion;

beforeAll(async () => {
  configuracion = leerConfiguracion('api', {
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

const enviar = (ruta: DefinicionDeRuta, origen?: string) =>
  fetch(`${base}/api/v1${rutaConValores(ruta.ruta)}`, {
    method: ruta.metodo.toUpperCase(),
    headers: { 'content-type': 'application/json', ...(origen ? { origin: origen } : {}) },
    ...(ruta.metodo === 'get' || ruta.metodo === 'delete' ? {} : { body: '{}' }),
  });
const origenDe = (ruta: DefinicionDeRuta) => `https://${ruta.apps[0] ?? ''}.ejemplo`;

describe('sin sesión', () => {
  it('ninguna ruta que la pide pasa de 401, y una escritura sin Origin de una app da 403', async () => {
    for (const ruta of RUTAS) {
      if (ruta.metodo !== 'get') {
        for (const origen of [
          undefined,
          'null',
          'https://cliente.ejemplo.malo',
          'https://otro.ejemplo',
        ]) {
          const ajena = await enviar(ruta, origen);
          expect([ruta.id, ajena.status]).toEqual([ruta.id, 403]);
          expect(esquemaError.parse(await ajena.json())).toMatchObject({
            codigo: 'SIN_PERMISO',
            detalle: { motivo: 'origen' },
          });
        }
      }
      if (ruta.permiso === 'publica') continue;
      const respuesta = await enviar(ruta, origenDe(ruta));
      expect([ruta.id, respuesta.status]).toEqual([ruta.id, 401]);
      expect(esquemaError.parse(await respuesta.json()).codigo).toBe('NO_AUTENTICADO');
    }
  });

  it('una ruta pública no admite el Origin de una app que no es suya', async () => {
    const ruta = RUTAS.find((r) => r.id === 'pedirCodigoInvitacion');
    if (ruta === undefined) throw new Error('sin ruta');
    const respuesta = await enviar(ruta, 'https://cliente.ejemplo');
    expect(respuesta.status).toBe(403);
  });
});

describe('las rutas públicas sin negocio responden 501 con el formato común', () => {
  it.each(
    RUTAS_SIN_NEGOCIO.filter((r) => r.permiso === 'publica').map(
      (r) => [`${r.metodo.toUpperCase()} ${r.ruta}`, r] as const,
    ),
  )('%s', async (_nombre, ruta) => {
    const respuesta = await enviar(ruta, origenDe(ruta));
    expect(respuesta.status).toBe(501);
    // Esquema estricto: un campo de más o de menos falla
    const cuerpo = esquemaError.parse(await respuesta.json());
    expect(cuerpo.codigo).toBe('NO_IMPLEMENTADO');
    expect(cuerpo.detalle).toEqual({});
    expect(cuerpo.peticion).toMatch(/^[0-9a-f-]{36}$/);
  });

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
  it('un controlador sin permiso declarado no deja arrancar, y se nombra', async () => {
    @Controller('olvidado')
    class ControladorOlvidado {
      @Get()
      ver(): string {
        return 'abierto';
      }
    }
    @Module({ controllers: [ControladorOlvidado] })
    class ModuloOlvidado {}
    await expect(
      crearApi(configuracion, crearRegistro('prueba', { write: () => undefined }), [
        ModuloOlvidado,
      ]),
    ).rejects.toThrow('ControladorOlvidado.ver');
  });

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
