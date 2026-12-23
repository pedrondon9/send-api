import type { AvisoDeTarifa, MotivoErrorDeTarifa } from '../dominio/comisiones/validacion.js';

/** Los motivos de `validarTarifa`, como los publica el contrato. */
export const MOTIVOS_DE_ERROR_DE_TARIFA = [
  'negativo',
  'no_positivo',
  'fuera_de_rango',
  'porcentaje_no_valido',
  'sin_tramos',
  'tramos_no_crecientes',
  'primer_tramo_bajo_minimo',
  'porcentajes_superan_100',
  'suma_fuera_de_rango',
] as const satisfies readonly MotivoErrorDeTarifa[];

export const MOTIVOS_DE_AVISO_DE_TARIFA = [
  'send_no_cubre_sms',
] as const satisfies readonly AvisoDeTarifa['motivo'][];

// Si el dominio añade un motivo, esto deja de compilar hasta publicarlo
type ErroresSinPublicar = Exclude<MotivoErrorDeTarifa, (typeof MOTIVOS_DE_ERROR_DE_TARIFA)[number]>;
type AvisosSinPublicar = Exclude<
  AvisoDeTarifa['motivo'],
  (typeof MOTIVOS_DE_AVISO_DE_TARIFA)[number]
>;
export const TODOS_LOS_MOTIVOS_PUBLICADOS: [ErroresSinPublicar, AvisosSinPublicar] extends [
  never,
  never,
]
  ? true
  : never = true;
