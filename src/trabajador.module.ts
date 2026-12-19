import { Module, type DynamicModule } from '@nestjs/common';
import type { OpcionesDeBase } from './infra/base-de-datos/base-de-datos.js';
import { BaseDeDatosModule } from './infra/base-de-datos/base-de-datos.module.js';

@Module({})
export class TrabajadorModule {
  static con(opciones: OpcionesDeBase): DynamicModule {
    return { module: TrabajadorModule, imports: [BaseDeDatosModule.con(opciones)] };
  }
}
