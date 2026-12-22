import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import {
  ESTADO_HTTP_DE_ERROR,
  type CodigoError,
  type RespuestaDeError,
} from '../../contratos/errores.js';
import { errores } from '../../idiomas/es.js';
import { esFalloDeDisponibilidad } from '../base-de-datos/fallos.js';
import type { DatosLocales } from '../http/peticion.js';
import type { Registro } from '../registros/registro.js';
import { ErrorDeAplicacion } from './error-de-aplicacion.js';

const CODIGO_POR_ESTADO: Readonly<Record<number, CodigoError>> = {
  401: 'NO_AUTENTICADO',
  403: 'SIN_PERMISO',
  404: 'NO_ENCONTRADO',
  413: 'CUERPO_DEMASIADO_GRANDE',
  429: 'DEMASIADOS_INTENTOS',
  503: 'NO_DISPONIBLE',
};

/** Los que body-parser y raw-body dan por un cuerpo que no se puede leer. */
const TIPOS_DE_BODY_PARSER = new Set([
  'entity.parse.failed',
  'entity.too.large',
  'encoding.unsupported',
  'charset.unsupported',
  'parameters.too.many',
  'request.aborted',
  'request.size.invalid',
]);

/**
 * Estado HTTP de un error de NestJS, de body-parser o del router de Express. De cualquier otro no
 * se usa: un error de una biblioteca o de un proveedor externo puede traer su propio `status`
 * (un 401 del proveedor de SMS, por ejemplo), y para la API es un fallo interno.
 */
function estadoDeMarco(error: unknown): number | undefined {
  if (error instanceof HttpException) return error.getStatus();
  if (!(error instanceof Error)) return undefined;
  const { status, type } = error as { status?: unknown; type?: unknown };
  if (typeof status !== 'number') return undefined;
  if (typeof type === 'string' && TIPOS_DE_BODY_PARSER.has(type)) return status;
  // Un parámetro de la ruta mal codificado
  if (error instanceof URIError && status === 400) return status;
  return undefined;
}

/** Errores de NestJS y de Express, que no conocen los códigos de la API. */
function codigoDe(error: unknown): CodigoError {
  if (esFalloDeDisponibilidad(error)) return 'NO_DISPONIBLE';
  const estado = estadoDeMarco(error);
  if (estado === undefined) return 'ERROR_INTERNO';
  const conocido = CODIGO_POR_ESTADO[estado];
  if (conocido) return conocido;
  return estado >= 400 && estado < 500 ? 'VALIDACION' : 'ERROR_INTERNO';
}

/** Única salida de los errores: código HTTP real, formato común y ningún dato interno (F24). */
@Catch()
export class FiltroDeErrores implements ExceptionFilter {
  constructor(private readonly registro: Registro) {}

  catch(error: unknown, host: ArgumentsHost): void {
    const respuesta = host.switchToHttp().getResponse<Response<unknown, DatosLocales>>();
    const codigo = error instanceof ErrorDeAplicacion ? error.codigo : codigoDe(error);
    const estado = ESTADO_HTTP_DE_ERROR[codigo];

    respuesta.locals.codigoError = codigo;
    if (estado >= 500) this.registro.error({ codigoError: codigo, error }, 'Error en una petición');

    if (respuesta.headersSent) {
      respuesta.destroy();
      return;
    }
    respuesta.status(estado).json({
      codigo,
      mensaje: errores[codigo],
      detalle: error instanceof ErrorDeAplicacion ? error.detalle : {},
      peticion: respuesta.locals.peticion,
    } satisfies RespuestaDeError);
  }
}
