import { falloAlConfirmar } from './base-de-datos.js';

// 40P01 interbloqueo · 40001 serialización
const REINTENTABLES = new Set(['40P01', '40001']);

/** Un interbloqueo o un conflicto de serialización antes del COMMIT: no se guardó nada. */
export function esReintentable(error: unknown): boolean {
  if (falloAlConfirmar(error)) return false;
  // Drizzle envuelve el error de PostgreSQL: el código está en la causa
  for (let e = error, n = 0; e instanceof Error && n < 8; e = e.cause, n++) {
    const codigo = (e as { code?: unknown }).code;
    if (typeof codigo === 'string' && REINTENTABLES.has(codigo)) return true;
  }
  return false;
}

/**
 * Repite `trabajo` entero, incluida la reserva de la clave de idempotencia, si PostgreSQL lo
 * revirtió por un interbloqueo o un conflicto de serialización. Nunca tras un COMMIT dudoso:
 * ese error se devuelve tal cual (docs/03).
 */
export async function reintentarSiInterbloqueo<T>(
  trabajo: () => Promise<T>,
  intentos = 3,
): Promise<T> {
  for (let intento = 1; ; intento++) {
    try {
      return await trabajo();
    } catch (error) {
      if (intento >= intentos || !esReintentable(error)) throw error;
    }
  }
}
