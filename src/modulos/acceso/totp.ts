import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

/** TOTP de RFC 6238 con lo que esperan las aplicaciones: SHA-1, 6 cifras y 30 segundos. */
const PASO_S = 30;
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function enBase32(datos: Buffer): string {
  let bits = '';
  for (const byte of datos) bits += byte.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? [])
    .map((grupo) => BASE32[Number.parseInt(grupo.padEnd(5, '0'), 2)] ?? '')
    .join('');
}

export function codigoTotp(secreto: Buffer, paso: number): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(paso));
  const hmac = createHmac('sha1', secreto).update(contador).digest();
  const inicio = (hmac.at(-1) ?? 0) & 0x0f;
  const numero = hmac.readUInt32BE(inicio) & 0x7fffffff;
  return String(numero % 1_000_000).padStart(6, '0');
}

export const pasoDe = (fecha: Date): number => Math.floor(fecha.getTime() / 1000 / PASO_S);

/**
 * El paso al que corresponde el código, o `undefined`. Admite uno antes y uno después, por el
 * desfase del reloj del teléfono. Quien llama comprueba que ese paso no se haya usado ya.
 */
export function pasoDelCodigo(secreto: Buffer, codigo: string, ahora: Date): number | undefined {
  if (!/^\d{6}$/.test(codigo)) return undefined;
  const actual = pasoDe(ahora);
  let encontrado: number | undefined;
  for (const paso of [actual - 1, actual, actual + 1]) {
    if (timingSafeEqual(Buffer.from(codigoTotp(secreto, paso)), Buffer.from(codigo))) {
      encontrado = paso;
    }
  }
  return encontrado;
}

export function uriTotp(secreto: Buffer, app: string, usuario: string): string {
  const etiqueta = `${encodeURIComponent(app)}:${encodeURIComponent(usuario)}`;
  return `otpauth://totp/${etiqueta}?secret=${enBase32(secreto)}&issuer=${encodeURIComponent(app)}&algorithm=SHA1&digits=6&period=${String(PASO_S)}`;
}

// Sin I, O, 0 ni 1, que se confunden (docs/06)
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** `ABCDE-FGH23`: 10 caracteres de 32, 50 bits. */
export function nuevoCodigoDeRecuperacion(): string {
  const letras = Array.from({ length: 10 }, () => LETRAS[randomInt(LETRAS.length)] ?? '').join('');
  return `${letras.slice(0, 5)}-${letras.slice(5)}`;
}
