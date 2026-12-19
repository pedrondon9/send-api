import { Module, type DynamicModule, type ModuleMetadata } from '@nestjs/common';
import type { OpcionesDeBase } from './infra/base-de-datos/base-de-datos.js';
import { BaseDeDatosModule } from './infra/base-de-datos/base-de-datos.module.js';
import { SaludModule } from './infra/salud/salud.module.js';

@Module({})
export class ApiModule {
  /** `extra` permite a las pruebas añadir rutas propias. */
  static con(
    opciones: OpcionesDeBase,
    extra: NonNullable<ModuleMetadata['imports']> = [],
  ): DynamicModule {
    return {
      module: ApiModule,
      imports: [BaseDeDatosModule.con(opciones), SaludModule, ...extra],
    };
  }
}
