import { exito, fallo, type Resultado } from '../resultado.js';

/** Operaciones con el ciclo de `docs/02`, «Operaciones». Las demás tienen el suyo. */
export type TipoOperacionConEstado =
  | 'envio_agencia'
  | 'envio_app'
  | 'recarga_monedero'
  | 'retiro_monedero'
  /** Recarga de un master a un punto de venta: `pagada` se muestra como `aceptada`. */
  | 'recarga_agente';

export type EstadoOperacion = 'pendiente' | 'pagada' | 'anulada' | 'caducada';

export const ESTADO_INICIAL: EstadoOperacion = 'pendiente';

const DESDE_PENDIENTE_SIN_CADUCAR = ['pagada', 'anulada'] as const;
// Solo caducan las que aún no han movido dinero
const DESDE_PENDIENTE_CON_CADUCAR = ['pagada', 'anulada', 'caducada'] as const;

/**
 * Estados a los que se puede pasar desde `pendiente`. Los demás son finales y no cambian
 * nunca. Un retiro no caduca mientras siga abierta la pregunta M1 (fase 08): para que caduque
 * basta con cambiar aquí su fila.
 */
const DESTINOS_DESDE_PENDIENTE: Readonly<
  Record<TipoOperacionConEstado, readonly EstadoOperacion[]>
> = {
  envio_agencia: DESDE_PENDIENTE_SIN_CADUCAR,
  envio_app: DESDE_PENDIENTE_SIN_CADUCAR,
  recarga_monedero: DESDE_PENDIENTE_CON_CADUCAR,
  retiro_monedero: DESDE_PENDIENTE_SIN_CADUCAR,
  recarga_agente: DESDE_PENDIENTE_CON_CADUCAR,
};

export function esEstadoFinal(estado: EstadoOperacion): boolean {
  return estado !== 'pendiente';
}

export function estadosSiguientes(
  tipo: TipoOperacionConEstado,
  estado: EstadoOperacion,
): readonly EstadoOperacion[] {
  return esEstadoFinal(estado) ? [] : DESTINOS_DESDE_PENDIENTE[tipo];
}

export type MotivoTransicionNoPermitida = 'estado_final' | 'transicion_no_permitida';

/**
 * Comprueba una transición. La base la aplica después con una condición sobre el estado actual
 * dentro de la transacción.
 */
export function cambiarEstado(
  tipo: TipoOperacionConEstado,
  desde: EstadoOperacion,
  hasta: EstadoOperacion,
): Resultado<EstadoOperacion, MotivoTransicionNoPermitida> {
  if (esEstadoFinal(desde)) return fallo('estado_final');
  if (!estadosSiguientes(tipo, desde).includes(hasta)) return fallo('transicion_no_permitida');
  return exito(hasta);
}
