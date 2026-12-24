import { Global, Module, type DynamicModule, type FactoryProvider } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { BaseDeDatos } from '../../infra/base-de-datos/base-de-datos.js';
import type { Configuracion } from '../../infra/configuracion/configuracion.js';
import { InterceptorDeRutas } from '../../infra/http/interceptor-de-rutas.js';
import { Idempotencia } from '../../infra/idempotencia/servicio.js';
import { BandejaDeSms } from '../mensajes/index.js';
import { AccesoController } from './acceso.controller.js';
import { Acceso } from './acceso.js';
import { GuardaDeAcceso } from './guarda.js';
import { Perfil } from './perfil.js';
import { Pines } from './pin.js';
import { montarAcceso, type ServiciosMontados } from './servicios.js';
import { Sesiones } from './sesiones.js';
import { YoController } from './yo.controller.js';

const SERVICIOS = Symbol('SERVICIOS');

function uno<T>(
  provide: FactoryProvider['provide'],
  elegir: (servicios: ServiciosMontados) => T,
): FactoryProvider<T> {
  return { provide, inject: [SERVICIOS], useFactory: elegir };
}

export const CONTROLADORES_DE_ACCESO = [AccesoController, YoController] as const;

/** Entrada, sesiones, PIN y la guarda y el interceptor de todas las rutas. */
@Global()
@Module({})
export class AccesoModule {
  static con(configuracion: Configuracion): DynamicModule {
    return {
      module: AccesoModule,
      controllers: [...CONTROLADORES_DE_ACCESO],
      providers: [
        {
          provide: SERVICIOS,
          inject: [BaseDeDatos],
          useFactory: (base: BaseDeDatos) => montarAcceso(configuracion, base),
        },
        uno(Acceso, (s) => s.acceso),
        uno(Sesiones, (s) => s.sesiones),
        uno(Perfil, (s) => s.perfil),
        uno(Pines, (s) => s.pines),
        uno(BandejaDeSms, (s) => s.bandeja),
        uno(
          Idempotencia,
          (s) => new Idempotencia(s.base, s.cifrador, configuracion.plazoClaveAbandonadaMs),
        ),
        uno(APP_GUARD, (s) => new GuardaDeAcceso(s.configuracion, s.sesiones)),
        {
          provide: APP_INTERCEPTOR,
          inject: [SERVICIOS, Idempotencia],
          useFactory: (s: ServiciosMontados, idempotencia: Idempotencia) =>
            new InterceptorDeRutas(idempotencia, s.configuracion.claves.sesion),
        },
      ],
      exports: [Pines, BandejaDeSms, Idempotencia],
    };
  }
}
