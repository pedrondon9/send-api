export interface DatosDeConexion {
  readonly host: string;
  readonly puerto: number;
  readonly usuario: string;
  readonly contrasena: string;
  readonly baseDeDatos: string;
  readonly tls: boolean;
}

export type ResultadoDeUrl =
  { readonly datos: DatosDeConexion } | { readonly problemas: readonly string[] };

/**
 * Analiza la URL aquí en vez de pasársela a `pg`, por dos motivos:
 * - En `pg`, lo que diga la URL sustituye a la configuración TLS del código, incluida la CA.
 * - Parámetros como `uselibpqcompat`, `ssl` o `host` pueden apagar la verificación o cambiar el
 *   servidor al que se conecta. Por eso solo se admite `sslmode`.
 *
 * Ningún mensaje incluye la URL ni partes de ella: lleva la contraseña.
 */
export function analizarUrlDeBaseDeDatos(
  variable: string,
  texto: string,
  tlsObligatorio: boolean,
): ResultadoDeUrl {
  let url: URL;
  let usuario: string;
  let contrasena: string;
  let baseDeDatos: string;
  try {
    url = new URL(texto);
    usuario = decodeURIComponent(url.username);
    contrasena = decodeURIComponent(url.password);
    baseDeDatos = decodeURIComponent(url.pathname.slice(1));
  } catch {
    return { problemas: [`${variable} no es una URL válida`] };
  }

  const problemas: string[] = [];
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    problemas.push(`${variable} debe empezar por postgresql://`);
  }
  // Un «%2F» en el servidor sería un socket local, donde no hay TLS
  if (url.hostname === '' || url.hostname.includes('%')) {
    problemas.push(`${variable} no indica un servidor válido`);
  }
  if (usuario === '') problemas.push(`${variable} no indica el usuario`);
  if (contrasena === '') problemas.push(`${variable} no indica la contraseña`);
  if (baseDeDatos === '' || baseDeDatos.includes('/')) {
    problemas.push(`${variable} no indica una base de datos válida`);
  }
  if (url.hash !== '') {
    problemas.push(`${variable} contiene «#»: si es parte de la contraseña, escríbelo como %23`);
  }
  if ([...url.searchParams.keys()].some((clave) => clave !== 'sslmode')) {
    problemas.push(`${variable} solo admite el parámetro sslmode`);
  }

  const modos = url.searchParams.getAll('sslmode');
  const modo = modos[0];
  if (modos.length > 1) {
    problemas.push(`${variable} repite sslmode`);
  } else if (tlsObligatorio && modo !== 'verify-full') {
    problemas.push(`${variable} debe llevar sslmode=verify-full en ensayo y producción`);
  } else if (modo !== undefined && modo !== 'disable' && modo !== 'verify-full') {
    problemas.push(`${variable} solo admite sslmode=disable o sslmode=verify-full`);
  }

  if (problemas.length > 0) return { problemas };
  return {
    datos: {
      host: url.hostname.replace(/^\[(.+)\]$/, '$1'),
      puerto: url.port === '' ? 5432 : Number(url.port),
      usuario,
      contrasena,
      baseDeDatos,
      tls: modo === 'verify-full',
    },
  };
}
