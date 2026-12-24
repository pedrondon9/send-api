import { Controller, Get, Inject, Module, Query, type Type } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { BaseDeDatos } from '../../infra/base-de-datos/base-de-datos.js';
import type { Configuracion } from '../../infra/configuracion/configuracion.js';
import { Publica } from '../../infra/http/rutas-servidas.js';

/**
 * Los SMS del proveedor simulado, para probar las aplicaciones. Fuera de `/api` y del contrato, y
 * solo en local y ensayo, que no tienen datos reales.
 */
@Publica()
@Controller()
class SmsSimuladosController {
  constructor(@Inject(BaseDeDatos) private readonly base: BaseDeDatos) {}

  @Get('simulado/sms')
  async listar(@Query('telefono') telefono: unknown) {
    const { rows } = await this.base.consultas.execute<{
      telefono: string;
      texto: string;
      enviado: string;
    }>(sql`
      SELECT telefono, texto, enviado_en AS enviado FROM sms_simulado
      WHERE ${typeof telefono === 'string' ? sql`telefono = ${telefono}` : sql`true`}
      ORDER BY enviado_en DESC LIMIT 50`);
    return rows.map((r) => ({
      telefono: r.telefono,
      texto: r.texto,
      enviado: new Date(r.enviado).toISOString(),
    }));
  }
}

@Module({ controllers: [SmsSimuladosController] })
class SmsSimuladosModule {}

/** El módulo, o ninguno: en producción la ruta no existe. */
export function modulosDeSmsSimulados(
  configuracion: Pick<Configuracion, 'entorno' | 'sms'>,
): Type[] {
  const simulado = configuracion.sms.proveedor === 'simulado';
  return simulado && configuracion.entorno !== 'produccion' ? [SmsSimuladosModule] : [];
}
