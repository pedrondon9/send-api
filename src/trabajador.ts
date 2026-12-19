import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { arrancar } from './infra/arrancar.js';
import { registroParaNest } from './infra/registros/registro.js';
import { TrabajadorModule } from './trabajador.module.js';

// Todavía no hay trabajos: los primeros llegan con la bandeja de salida de SMS, en la fase 05
await arrancar('trabajador', async (configuracion, registro) => {
  const trabajador = await NestFactory.createApplicationContext(
    TrabajadorModule.con({ proceso: 'trabajador', base: configuracion.base, registro }),
    { logger: registroParaNest(registro), abortOnError: false },
  );
  trabajador.enableShutdownHooks();
  // Sin trabajos no hay nada que mantenga vivo el proceso. Al recibir la señal, NestJS lo cierra.
  setInterval(() => undefined, 60_000);
  registro.info({ entorno: configuracion.entorno }, 'Trabajador en marcha');
});
