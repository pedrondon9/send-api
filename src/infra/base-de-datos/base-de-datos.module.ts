import { Global, Module, type DynamicModule } from '@nestjs/common';
import { BaseDeDatos, OPCIONES_DE_BASE, type OpcionesDeBase } from './base-de-datos.js';

@Global()
@Module({})
export class BaseDeDatosModule {
  static con(opciones: OpcionesDeBase): DynamicModule {
    return {
      module: BaseDeDatosModule,
      providers: [{ provide: OPCIONES_DE_BASE, useValue: opciones }, BaseDeDatos],
      exports: [BaseDeDatos],
    };
  }
}
