import 'reflect-metadata';
import type { ModuleMetadata } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiModule } from './api.module.js';
import type { Configuracion } from './infra/configuracion/configuracion.js';
import { FiltroDeErrores } from './infra/errores/filtro-de-errores.js';
import { alRecibirPeticion } from './infra/http/peticion.js';
import { registroParaNest, type Registro } from './infra/registros/registro.js';

/** Monta la API sin ponerla a escuchar. La usan `api.ts` y las pruebas. */
export async function crearApi(
  configuracion: Configuracion,
  registro: Registro,
  imports: NonNullable<ModuleMetadata['imports']> = [],
): Promise<NestExpressApplication> {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- NestJS declara sus opciones como clase, pero se le pasan como objeto
  const api = await NestFactory.create<NestExpressApplication>(ApiModule.con(imports), {
    bodyParser: false,
    logger: registroParaNest(registro),
    abortOnError: false,
  });
  api.disable('x-powered-by');
  api.disable('etag');
  api.set('trust proxy', configuracion.proxiesDeConfianza);
  // Sin `enableCors`: las aplicaciones llaman desde su propio dominio
  api.use(alRecibirPeticion(registro));
  api.useBodyParser('json', { limit: '100kb' });
  api.useGlobalFilters(new FiltroDeErrores(registro));
  api.enableShutdownHooks();
  return api;
}
