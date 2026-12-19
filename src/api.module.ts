import { Module, type DynamicModule, type ModuleMetadata } from '@nestjs/common';

@Module({})
export class ApiModule {
  /** `imports` permite a las pruebas añadir rutas propias. */
  static con(imports: NonNullable<ModuleMetadata['imports']> = []): DynamicModule {
    return { module: ApiModule, imports };
  }
}
