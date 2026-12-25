import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';
import { ErrorDeAplicacion } from '../errores/error-de-aplicacion.js';

/** OWASP, argon2id con 46 MiB: unos 70 ms por cálculo. Lo guardado conserva los suyos. */
const PARAMETROS = { memory: 47_104, passes: 1, parallelism: 1 } as const;
const LONGITUD_SAL = 16;
const LONGITUD_HASH = 32;

/** Cada cálculo ocupa 46 MiB: sin límite, muchas entradas a la vez agotarían la memoria. */
const SIMULTANEOS = 4;
const EN_ESPERA_MAXIMO = 200;

const FORMATO =
  /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,3}),p=(\d{1,2})\$([A-Za-z0-9+/]{22,})\$([A-Za-z0-9+/]{43,})$/;

const sinRelleno = (datos: Buffer): string => datos.toString('base64').replace(/=+$/, '');

let activos = 0;
const cola: (() => void)[] = [];

async function conTurno<T>(calculo: () => Promise<T>): Promise<T> {
  if (activos >= SIMULTANEOS) {
    if (cola.length >= EN_ESPERA_MAXIMO) throw new ErrorDeAplicacion('NO_DISPONIBLE');
    // Quien termina cede su turno: `activos` no baja mientras haya alguien esperando
    await new Promise<void>((resolver) => cola.push(resolver));
  } else {
    activos++;
  }
  try {
    return await calculo();
  } finally {
    const siguiente = cola.shift();
    if (siguiente === undefined) activos--;
    else siguiente();
  }
}

function calcular(
  texto: string,
  sal: Buffer,
  parametros: { readonly memory: number; readonly passes: number; readonly parallelism: number },
  longitud: number,
  secreto: Buffer | undefined,
): Promise<Buffer> {
  return conTurno(
    () =>
      new Promise((resolver, rechazar) => {
        argon2(
          'argon2id',
          {
            // La misma contraseña escrita con otro teclado puede llegar con otros caracteres
            message: Buffer.from(texto.normalize('NFKC'), 'utf8'),
            nonce: sal,
            tagLength: longitud,
            ...parametros,
            ...(secreto ? { secret: secreto } : {}),
          },
          (error, hash) => {
            if (error) rechazar(error);
            else resolver(hash);
          },
        );
      }),
  );
}

/** Hash en formato PHC, con sus parámetros. `secreto`, para el PIN: no se guarda en él. */
export async function hashear(texto: string, secreto?: Buffer): Promise<string> {
  const sal = randomBytes(LONGITUD_SAL);
  const hash = await calcular(texto, sal, PARAMETROS, LONGITUD_HASH, secreto);
  const { memory, passes, parallelism } = PARAMETROS;
  return `$argon2id$v=19$m=${String(memory)},t=${String(passes)},p=${String(parallelism)}$${sinRelleno(sal)}$${sinRelleno(hash)}`;
}

let deNadie: string | undefined;

/**
 * Comprueba un texto. Sin `guardado` (no hay cuenta, o no tiene contraseña) hace el mismo trabajo
 * y devuelve `false`: el tiempo no dice si la cuenta existe.
 */
export async function comprobarHash(
  texto: string,
  guardado: string | null | undefined,
  secreto?: Buffer,
): Promise<boolean> {
  // Si la cola está llena, falla este intento y el siguiente lo vuelve a calcular
  const hashGuardado = guardado ?? (deNadie ??= await hashear(randomBytes(16).toString('hex')));
  const partes = FORMATO.exec(hashGuardado);
  if (partes === null) throw new Error('Hash con un formato desconocido');
  const [, m = '', t = '', p = '', sal = '', esperado = ''] = partes;
  const bytes = Buffer.from(esperado, 'base64');
  const hash = await calcular(
    texto,
    Buffer.from(sal, 'base64'),
    { memory: Number(m), passes: Number(t), parallelism: Number(p) },
    bytes.length,
    secreto,
  );
  return timingSafeEqual(hash, bytes) && guardado != null;
}
