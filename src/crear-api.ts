import 'reflect-metadata';
import type { ModuleMetadata } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiModule } from './api.module.js';
import type { Configuracion } from './infra/configuracion/configuracion.js';
import { FiltroDeErrores } from './infra/errores/filtro-de-errores.js';
import { alRecibirPeticion } from './infra/http/peticion.js';
import { limitarProfundidad } from './infra/http/profundidad.js';
import { comprobarRutasDeclaradas } from './infra/http/rutas-servidas.js';
import { registroParaNest, type Registro } from './infra/registros/registro.js';

/** Monta la API sin ponerla a escuchar. La usan `api.ts` y las pruebas. */
export async function crearApi(
  configuracion: Configuracion,
  registro: Registro,
  extra: NonNullable<ModuleMetadata['imports']> = [],
): Promise<NestExpressApplication> {
  const api = await NestFactory.create<NestExpressApplication>(
    ApiModule.con(configuracion, registro, extra),
    {
      bodyParser: false,
      logger: registroParaNest(registro),
      abortOnError: false,
    },
  );
  try {
    comprobarRutasDeclaradas(api);
  } catch (error) {
    await api.close();
    throw error;
  }
  api.disable('x-powered-by');
  api.disable('etag');
  api.set('trust proxy', configuracion.proxiesDeConfianza);
  // Sin `enableCors`: las aplicaciones llaman desde su propio dominio
  api.use(alRecibirPeticion(registro));
  api.useBodyParser('json', { limit: '100kb' });
  api.use(limitarProfundidad);
  api.useGlobalFilters(new FiltroDeErrores(registro));
  api.enableShutdownHooks();
  return api;
}
