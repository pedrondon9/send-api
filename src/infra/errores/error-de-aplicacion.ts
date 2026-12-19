import type { CodigoError } from '../../contratos/errores.js';

/** Error que la API responde tal cual. `detalle` llega al cliente: nunca datos internos. */
export class ErrorDeAplicacion extends Error {
  override readonly name = 'ErrorDeAplicacion';

  constructor(
    readonly codigo: CodigoError,
    readonly detalle: Readonly<Record<string, unknown>> = {},
    opciones?: ErrorOptions,
  ) {
    super(codigo, opciones);
  }
}
