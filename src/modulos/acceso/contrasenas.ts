import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import type { TipoDeUsuario } from '../../infra/http/contexto.js';

/** Lo que queda de una contraseña común al quitarle cifras, signos y mayúsculas. */
const COMUNES = new Set(
  `abc abcd abcde abcdef abcdefg abcdefgh abcdefghi abcdefghij abcdefghijkl abcabc abcabcabc
  admin administrador administrator acceso agencia agente amor amorcito asdf asdfasdf asdfgh asdfghjk
  asdfghjkl asdfghjklñ banco barcelona bata bienvenido bienvenida cajera cambiame cambiar central
  changeme clave clavesegura contrasena contrasenasegura contrasenia contraseña dinero dios
  diosesamor dragon ecuador ecuatoguineano envio envios enviodinero estrella familia football futbol
  guinea guineaecuatorial guineaecuatorialguineaecuatorial hola holahola holamundo iloveyou jesus
  jesuscristo jesusteamo letmein madrid malabo master micontrasena miclave monkey mongomo password
  passwordpassword pass passw princesa princess qazwsx qazwsxedc qwer qwerty qwertyqwerty
  qwertyuiop qwertyuiopasdf realmadrid secret secreto seguridad send sendsend superadmin superman
  sunshine teamo teamomucho teamoteamo test usuario welcome zxcvbn zxcvbnm`.split(/\s+/),
);

const PARECIDOS: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

const SECUENCIAS = ['01234567890123456789', '98765432109876543210', '09876543210987654321'];

function esComun(contrasena: string, datosPropios: readonly string[]): boolean {
  const texto = contrasena.normalize('NFKC').toLowerCase();
  if (new Set(texto).size < 5) return true;
  if (
    /^\d+$/.test(texto) &&
    SECUENCIAS.some((s) => s.includes(texto) || texto.includes(s.slice(0, 10)))
  ) {
    return true;
  }
  const soloLetras = (t: string): string => t.replace(/[^\p{L}]/gu, '');
  // Los adornos del final no son letras disfrazadas: `P@ssw0rd1234` es `password`
  const traducido = Array.from(texto.replace(/[^\p{L}]+$/u, ''))
    .map((c) => PARECIDOS[c] ?? c)
    .join('');
  if (COMUNES.has(soloLetras(texto)) || COMUNES.has(soloLetras(traducido))) return true;
  // Su teléfono o su nombre de usuario, tal cual o con adornos
  return datosPropios.some((dato) => {
    const propio = dato.replace(/^\+240/, '').toLowerCase();
    return propio.length >= 5 && texto.includes(propio) && texto.length - propio.length < 8;
  });
}

const minimo = (tipo: TipoDeUsuario): number => (tipo === 'cliente' ? 10 : 12);

/** Una contraseña nueva: longitud según la cuenta y ninguna común (docs/06). Si no, VALIDACION. */
export function exigirContrasenaValida(
  contrasena: string,
  tipo: TipoDeUsuario,
  campo: string,
  datosPropios: readonly string[] = [],
): void {
  if (Array.from(contrasena).length < minimo(tipo)) {
    throw new ErrorDeAplicacion('VALIDACION', { campos: [campo], minimo: minimo(tipo) });
  }
  if (esComun(contrasena, datosPropios)) {
    throw new ErrorDeAplicacion('VALIDACION', { campos: [campo], motivo: 'contrasena_comun' });
  }
}
