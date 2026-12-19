const CODIGOS_DE_SISTEMA = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

// `pg` da estos fallos sin código. Las pruebas de integración avisan si cambian.
const MENSAJES_DE_PG = new Set([
  'timeout exceeded when trying to connect',
  'Connection terminated due to connection timeout',
  'Connection terminated unexpectedly',
  'Connection terminated',
  'Query read timeout',
  'Client has encountered a connection error and is not queryable',
]);

// 08 conexión · 53 sin recursos · 57 cancelada o servidor parándose · 25P03 y 25P04 transacción
// inactiva o demasiado larga · 55P03 bloqueo no obtenido a tiempo
const CODIGOS_DE_POSTGRES = /^(08|53|57)|^(25P03|25P04|55P03)$/;

/** La base no responde o no a tiempo. La operación puede volver a intentarse con la misma clave. */
export function esFalloDeDisponibilidad(error: unknown): boolean {
  for (let e = error, n = 0; e instanceof Error && n < 8; e = e.cause, n++) {
    if (MENSAJES_DE_PG.has(e.message)) return true;
    const codigo = (e as { code?: unknown }).code;
    if (typeof codigo !== 'string') continue;
    if (CODIGOS_DE_SISTEMA.has(codigo)) return true;
    if (codigo.length === 5 && CODIGOS_DE_POSTGRES.test(codigo)) return true;
  }
  return false;
}
