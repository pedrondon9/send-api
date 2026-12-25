import type { AddressInfo } from 'node:net';
import { Body, Controller, ForbiddenException, Get, Module, Param, Post } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { esquemaError } from '../../src/contratos/errores.js';
import { crearApi } from '../../src/crear-api.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { ErrorDeAplicacion } from '../../src/infra/errores/error-de-aplicacion.js';
import { Publica } from '../../src/infra/http/rutas-servidas.js';
import { CLAVES_DE_PRUEBA } from '../apoyo/claves.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';

@Publica()
@Controller('prueba')
class ControladorDePrueba {
  @Get('interno')
  interno(): never {
    throw new Error('dato interno en /srv/secreto.ts');
  }

  @Get('ajeno/:estado')
  ajeno(@Param('estado') estado: string): never {
    // Como el de una biblioteca o un proveedor externo: trae su propio estado HTTP
    const numero = Number(estado);
    throw Object.assign(new Error('fallo del proveedor'), {
      status: numero,
      statusCode: numero,
      expose: true,
    });
  }

  @Get('prohibido')
  prohibido(): never {
    throw new ForbiddenException('texto de Nest');
  }

  @Get('saldo/:referencia')
  saldo(): never {
    throw new ErrorDeAplicacion('SALDO_INSUFICIENTE', { disponible: '100' });
  }

  @Post('eco')
  eco(@Body() cuerpo: unknown): unknown {
    return cuerpo;
  }
}

@Module({ controllers: [ControladorDePrueba] })
class ModuloDePrueba {}

let api: NestExpressApplication;
let base: string;
const lineas: string[] = [];

beforeAll(async () => {
  const configuracion = leerConfiguracion('api', {
    APP_NAME: 'Prueba',
    ENTORNO: 'local',
    BD_URL_APLICACION: 'postgresql://a:b@127.0.0.1:1/c',
    ...CLAVES_DE_PRUEBA,
  });
  const registro = crearRegistro('prueba', { write: (l) => void lineas.push(l) });
  api = await crearApi(configuracion, registro, [ModuloDePrueba]);
  await api.listen(0);
  const { port } = api.getHttpServer().address() as AddressInfo;
  base = `http://127.0.0.1:${String(port)}`;
});

afterAll(() => api.close());

function enviar(cuerpo: string, cabeceras: Record<string, string> = {}) {
  return fetch(`${base}/prueba/eco`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...cabeceras },
    body: cuerpo,
  });
}

const anidado = (niveles: number) => '['.repeat(niveles) + '1' + ']'.repeat(niveles);

describe('F24: un fallo responde con su código HTTP y sin traza interna', () => {
  it.each([
    ['/prueba/interno', 500, 'ERROR_INTERNO', {}],
    ['/prueba/prohibido', 403, 'SIN_PERMISO', {}],
    ['/prueba/ajeno/401', 500, 'ERROR_INTERNO', {}],
    ['/prueba/ajeno/404', 500, 'ERROR_INTERNO', {}],
    ['/prueba/ajeno/413', 500, 'ERROR_INTERNO', {}],
    ['/prueba/ajeno/503', 500, 'ERROR_INTERNO', {}],
    ['/prueba/saldo/REF123', 409, 'SALDO_INSUFICIENTE', { disponible: '100' }],
    ['/no/existe', 404, 'NO_ENCONTRADO', {}],
    ['/%E0%A4%A', 404, 'NO_ENCONTRADO', {}],
    ['/prueba/saldo/%E0%A4%A', 422, 'VALIDACION', {}],
  ])('GET %s', async (ruta, estado, codigo, detalle) => {
    const respuesta = await fetch(base + ruta);
    const texto = await respuesta.text();
    expect(respuesta.status).toBe(estado);
    expect(esquemaError.parse(JSON.parse(texto))).toMatchObject({ codigo, detalle });
    expect(texto).not.toMatch(/secreto|stack|\.ts|texto de Nest/);
  });

  it.each([
    ['JSON mal formado', '{"pin":12x4}', {}, 422, 'VALIDACION'],
    ['más de 100 KB', JSON.stringify('x'.repeat(102_400)), {}, 413, 'CUERPO_DEMASIADO_GRANDE'],
    ['20.000 listas anidadas', anidado(20_000), {}, 422, 'VALIDACION'],
    ['21 niveles', anidado(21), {}, 422, 'VALIDACION'],
    ['10.000 objetos', '{"a":'.repeat(10_000) + '1' + '}'.repeat(10_000), {}, 422, 'VALIDACION'],
    ['codificación desconocida', '{}', { 'content-encoding': 'rara' }, 422, 'VALIDACION'],
  ])('cuerpo: %s', async (_, cuerpo, cabeceras, estado, codigo) => {
    const respuesta = await enviar(cuerpo, cabeceras);
    expect(respuesta.status).toBe(estado);
    expect(esquemaError.parse(await respuesta.json())).toMatchObject({ codigo });
  });

  it('un cuerpo de 20 niveles se acepta', async () => {
    expect((await enviar(anidado(20))).status).toBe(201);
  });

  it('un cuerpo de casi 100 KB se acepta', async () => {
    const respuesta = await enviar(JSON.stringify({ a: 'x'.repeat(102_000) }));
    expect(respuesta.status).toBe(201);
  });
});

it('toda respuesta lleva las cabeceras comunes y ninguna de CORS ni de Express', async () => {
  for (const ruta of ['/no/existe', '/prueba/interno']) {
    const { headers } = await fetch(base + ruta, { headers: { origin: 'https://otro.ejemplo' } });
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('x-powered-by')).toBeNull();
    expect(headers.get('access-control-allow-origin')).toBeNull();
  }
});

it('el error se registra con el id que recibe el cliente, sin la URL ni el cuerpo', async () => {
  lineas.length = 0;
  const { peticion } = esquemaError.parse(await (await fetch(`${base}/prueba/interno`)).json());
  await fetch(`${base}/prueba/saldo/REF123?codigo=SECRETO`);
  await enviar('{"pin":12x4}');
  await expect.poll(() => lineas.filter((l) => l.includes('"Petición"')).length).toBe(3);

  const registros = lineas.map((l) => JSON.parse(l) as Record<string, unknown>);
  expect(registros.filter((r) => r['peticion'] === peticion)).toHaveLength(2);
  expect(registros.every((r) => typeof r['peticion'] === 'string')).toBe(true);
  expect(registros).toContainEqual(
    expect.objectContaining({
      ruta: '/prueba/saldo/:referencia',
      codigoError: 'SALDO_INSUFICIENTE',
    }),
  );
  expect(lineas.join('')).not.toMatch(/REF123|SECRETO|12x4/);
});
