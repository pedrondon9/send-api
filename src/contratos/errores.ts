import { z } from 'zod';
import { registrar } from './registro.js';

/** Código de error de la API y su estado HTTP. Tabla en docs/05-api.md. */
/* eslint-disable propias/importes-sin-number -- son estados HTTP, aunque el código nombre un importe */
export const ESTADO_HTTP_DE_ERROR = {
  NO_AUTENTICADO: 401,
  SEGUNDO_FACTOR: 403,
  SEGUNDO_FACTOR_PENDIENTE: 403,
  SIN_PERMISO: 403,
  NO_ENCONTRADO: 404,
  VALIDACION: 422,
  ARCHIVO_NO_VALIDO: 422,
  ESTADO_NO_VALIDO: 409,
  IDEMPOTENCIA_DISTINTA: 409,
  OPERACION_EN_CURSO: 409,
  SALDO_INSUFICIENTE: 409,
  SIN_CUENTA_BANCARIA: 409,
  RECLAMACION_ABIERTA: 409,
  CAJA_CERRADA: 409,
  EFECTIVO_INSUFICIENTE: 409,
  CODIGO_O_IMPORTE: 404,
  CIUDAD_NO_VALIDA: 409,
  MISMA_AGENCIA: 409,
  PIN_INCORRECTO: 403,
  PIN_BLOQUEADO: 423,
  LIMITE_SUPERADO: 409,
  PRODUCTO_INACTIVO: 409,
  CUENTA_BLOQUEADA: 403,
  CUENTA_SIN_VERIFICAR: 403,
  TELEFONO_EN_USO: 409,
  TELEFONO_NO_VALIDO: 422,
  CODIGO_SMS: 422,
  PRUEBA_NO_VALIDA: 422,
  SALIDA_EN_ESPERA: 409,
  DEMASIADOS_INTENTOS: 429,
  ERROR_INTERNO: 500,
  // La fase 03 los añade al contrato publicado (decisión 60)
  CUERPO_DEMASIADO_GRANDE: 413,
  NO_DISPONIBLE: 503,
} as const;
/* eslint-enable propias/importes-sin-number */

export type CodigoError = keyof typeof ESTADO_HTTP_DE_ERROR;

export const esquemaCodigoError = z.enum(
  Object.keys(ESTADO_HTTP_DE_ERROR) as [CodigoError, ...CodigoError[]],
);
registrar(esquemaCodigoError, 'CodigoError');

export const esquemaError = z.strictObject({
  codigo: esquemaCodigoError,
  mensaje: z.string(),
  detalle: z.record(z.string(), z.unknown()),
  peticion: z.string(),
});
registrar(esquemaError, 'Error');

export type RespuestaDeError = z.infer<typeof esquemaError>;
