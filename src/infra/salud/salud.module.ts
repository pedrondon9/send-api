import { Controller, Get, Inject, Module } from '@nestjs/common';
import { BaseDeDatos } from '../base-de-datos/base-de-datos.js';
import { ErrorDeAplicacion } from '../errores/error-de-aplicacion.js';
import { Publica } from '../http/rutas-servidas.js';

/** Para la supervisión del servidor. Van fuera de /api/v1 y no forman parte del contrato. */
@Publica()
@Controller()
class SaludController {
  constructor(@Inject(BaseDeDatos) private readonly base: BaseDeDatos) {}

  @Get('salud')
  salud(): { estado: string } {
    return { estado: 'bien' };
  }

  @Get('listo')
  async listo(): Promise<{ estado: string }> {
    try {
      await this.base.comprobar();
    } catch (error) {
      // El motivo queda en los registros; quien pregunta solo sabe que no está listo
      throw new ErrorDeAplicacion('NO_DISPONIBLE', {}, { cause: error });
    }
    return { estado: 'listo' };
  }
}

@Module({ controllers: [SaludController] })
export class SaludModule {}
