import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * HMAC-SHA256 de varias partes. `uso` separa los valores de cada fin: el de una cookie no sirve
 * como el de un enlace. Cada parte lleva su longitud, para que ('ab','c') y ('a','bc') difieran.
 */
export function resumir(clave: Buffer, uso: string, ...partes: readonly string[]): Buffer {
  const hmac = createHmac('sha256', clave);
  for (const parte of [uso, ...partes]) {
    const datos = Buffer.from(parte, 'utf8');
    hmac.update(`${String(datos.length)}:`).update(datos);
  }
  return hmac.digest();
}

/** 32 bytes aleatorios para una cookie o un enlace. Solo se guarda su resumen. */
export function nuevoToken(): string {
  return randomBytes(32).toString('base64url');
}

export function iguales(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}
