import { Module, type DynamicModule, type ModuleMetadata } from '@nestjs/common';
import { RUTAS } from './contratos/rutas/index.js';
import { BaseDeDatosModule } from './infra/base-de-datos/base-de-datos.module.js';
import type { Configuracion } from './infra/configuracion/configuracion.js';
import { moduloDeRutasSinNegocio } from './infra/http/rutas-del-contrato.js';
import { rutasDe } from './infra/http/rutas-servidas.js';
import type { Registro } from './infra/registros/registro.js';
import { SaludModule } from './infra/salud/salud.module.js';
import { AccesoModule, CONTROLADORES_DE_ACCESO } from './modulos/acceso/index.js';
import { modulosDeSmsSimulados } from './modulos/mensajes/index.js';

/** Los que sirven rutas del contrato. Las que no están en ninguno responden 501. */
export const CONTROLADORES = [...CONTROLADORES_DE_ACCESO];

const servidas = new Set(CONTROLADORES.flatMap((c) => rutasDe(c)).map((r) => r.id));
export const RUTAS_SIN_NEGOCIO = RUTAS.filter((r) => !servidas.has(r.id));

@Module({})
export class ApiModule {
  /** `extra` permite a las pruebas añadir rutas propias. */
  static con(
    configuracion: Configuracion,
    registro: Registro,
    extra: NonNullable<ModuleMetadata['imports']> = [],
  ): DynamicModule {
    return {
      module: ApiModule,
      // Las de las pruebas van antes, para que sus rutas no las tape una del contrato
      imports: [
        BaseDeDatosModule.con({ proceso: 'api', base: configuracion.base, registro }),
        SaludModule,
        AccesoModule.con(configuracion),
        ...modulosDeSmsSimulados(configuracion),
        ...extra,
        moduloDeRutasSinNegocio(RUTAS_SIN_NEGOCIO),
      ],
    };
  }
}
