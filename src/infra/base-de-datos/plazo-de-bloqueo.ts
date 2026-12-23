import type { ConfiguracionDeBase } from '../configuracion/configuracion.js';
import { ErrorDeConfiguracion } from '../configuracion/error-de-configuracion.js';
import type { Registro } from '../registros/registro.js';
import type { BaseDeDatos } from './base-de-datos.js';
import { esFalloDeDisponibilidad } from './fallos.js';

/**
 * PostgreSQL solo busca interbloqueos pasado `deadlock_timeout`. Si `lock_timeout`
 * (BD_ESPERA_BLOQUEO_MS) salta antes, un interbloqueo llega como 55P03, que no se reintenta, y
 * no como 40P01 (docs/03). Al arrancar se lee el valor del servidor y, si el plazo de bloqueo
 * no es mayor, el proceso no arranca.
 *
 * Si la base no contesta, el proceso arranca igualmente (decisión 61) y solo lo avisa: la
 * comprobación se repite en el siguiente arranque.
 */
export async function comprobarPlazoDeBloqueo(
  base: BaseDeDatos,
  configuracion: Pick<ConfiguracionDeBase, 'esperaBloqueoMs'>,
  registro: Registro,
): Promise<void> {
  let interbloqueoMs: number;
  try {
    interbloqueoMs = await base.plazoDeInterbloqueoMs();
  } catch (error) {
    if (!esFalloDeDisponibilidad(error)) throw error;
    registro.warn(
      { error },
      'La base no contesta: BD_ESPERA_BLOQUEO_MS no se ha comparado con deadlock_timeout',
    );
    return;
  }
  if (configuracion.esperaBloqueoMs <= interbloqueoMs) {
    throw new ErrorDeConfiguracion([
      `BD_ESPERA_BLOQUEO_MS debe ser mayor que deadlock_timeout de PostgreSQL (${String(interbloqueoMs)} ms): si no, un interbloqueo no se detecta ni se reintenta`,
    ]);
  }
}
