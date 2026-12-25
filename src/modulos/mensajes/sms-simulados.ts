import { BlockList, isIPv6 } from 'node:net';
import {
  Controller,
  Get,
  Inject,
  Module,
  Query,
  Req,
  type DynamicModule,
  type ModuleMetadata,
} from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Request } from 'express';
import { BaseDeDatos } from '../../infra/base-de-datos/base-de-datos.js';
import { iguales, resumir } from '../../infra/cifrado/resumen.js';
import type { Configuracion } from '../../infra/configuracion/configuracion.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import { ipDe } from '../../infra/http/ip.js';
import { Publica } from '../../infra/http/rutas-servidas.js';

type ConfiguracionDeLectura = Pick<Configuracion, 'entorno' | 'sms'>;

const CABECERA = 'x-sms-simulado-clave';

/**
 * Quién lee los SMS simulados. En local, cualquiera. En lo demás, quien traiga la clave en su
 * cabecera o llame desde una IP de la lista: sin ninguna de las dos configurada, nadie.
 */
export class LectoresDeSms {
  private readonly ips = new BlockList();

  constructor(private readonly configuracion: ConfiguracionDeLectura) {
    for (const entrada of configuracion.sms.simulado.ips) {
      const [ip = '', prefijo] = entrada.split('/');
      const familia = isIPv6(ip) ? 'ipv6' : 'ipv4';
      if (prefijo === undefined) this.ips.addAddress(ip, familia);
      else this.ips.addSubnet(ip, Number(prefijo), familia);
    }
  }

  admite(clave: string | undefined, ip: string): boolean {
    if (this.configuracion.entorno === 'local') return true;
    return this.esLaClave(clave) || this.ips.check(ip, isIPv6(ip) ? 'ipv6' : 'ipv4');
  }

  private esLaClave(recibida: string | undefined): boolean {
    const { clave } = this.configuracion.sms.simulado;
    if (clave === undefined || recibida === undefined) return false;
    const resumen = (texto: string) => resumir(clave, 'sms_simulado', texto);
    return iguales(resumen(recibida), resumen(clave.toString('base64')));
  }
}

/**
 * Los SMS del proveedor simulado, para probar las aplicaciones. Fuera de `/api` y del contrato, y
 * solo en local y ensayo, que no tienen datos reales.
 */
@Publica()
@Controller()
class SmsSimuladosController {
  constructor(
    @Inject(BaseDeDatos) private readonly base: BaseDeDatos,
    @Inject(LectoresDeSms) private readonly lectores: LectoresDeSms,
  ) {}

  @Get('simulado/sms')
  async listar(@Req() peticion: Request, @Query('telefono') telefono: unknown) {
    // Lo mismo que una ruta que no existe
    if (!this.lectores.admite(peticion.get(CABECERA), ipDe(peticion))) {
      throw new ErrorDeAplicacion('NO_ENCONTRADO');
    }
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

@Module({})
class SmsSimuladosModule {
  static con(configuracion: ConfiguracionDeLectura): DynamicModule {
    return {
      module: SmsSimuladosModule,
      controllers: [SmsSimuladosController],
      providers: [{ provide: LectoresDeSms, useValue: new LectoresDeSms(configuracion) }],
    };
  }
}

/** El módulo, o ninguno: en producción la ruta no existe. */
export function modulosDeSmsSimulados(
  configuracion: ConfiguracionDeLectura,
): NonNullable<ModuleMetadata['imports']> {
  const simulado = configuracion.sms.proveedor === 'simulado';
  return simulado && configuracion.entorno !== 'produccion'
    ? [SmsSimuladosModule.con(configuracion)]
    : [];
}
