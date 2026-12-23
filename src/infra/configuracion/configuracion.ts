import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { getCACertificates } from 'node:tls';
import { z } from 'zod';
import { ErrorDeConfiguracion } from './error-de-configuracion.js';
import { analizarUrlDeBaseDeDatos, type DatosDeConexion } from './url-base-de-datos.js';

/** `verificador` es `pnpm libro:verificar`: solo lee, con el usuario de la aplicación. */
export type Proceso = 'api' | 'trabajador' | 'migracion' | 'verificador';

export interface ConfiguracionDeBase {
  readonly conexion: DatosDeConexion;
  /** Certificados de confianza. Solo cuando la conexión usa TLS. */
  readonly ca: readonly string[] | undefined;
  readonly poolMaximo: number;
  readonly esperaConexionMs: number;
  readonly esperaConsultaMs: number;
  readonly esperaBloqueoMs: number;
  readonly esperaInactivaMs: number;
  readonly esperaTransaccionMs: number;
  readonly esperaListoMs: number;
  /** Lo que una migración espera a que termine otra. Sus sentencias usan `esperaBloqueoMs`. */
  readonly esperaCerrojoMigracionMs: number;
}

export interface Configuracion {
  readonly nombreApp: string;
  readonly entorno: 'local' | 'ensayo' | 'produccion';
  readonly zonaHoraria: string;
  readonly puerto: number;
  readonly proxiesDeConfianza: readonly string[];
  readonly base: ConfiguracionDeBase;
  /**
   * Plazo tras el que otra petición puede recuperar una clave de idempotencia abandonada. Una
   * transacción de dinero, contando la espera para obtener la conexión, termina siempre antes.
   */
  readonly plazoClaveAbandonadaMs: number;
  /** Solo la API: cifra las respuestas guardadas de idempotencia. */
  readonly cifrado: ConfiguracionDeCifrado | undefined;
}

export interface ClaveDeCifrado {
  readonly id: number;
  readonly clave: Buffer;
}

export interface ConfiguracionDeCifrado {
  /** Con la que se cifra lo nuevo. */
  readonly actual: ClaveDeCifrado;
  /** Las retiradas, que solo descifran lo que se guardó con ellas. */
  readonly anteriores: readonly ClaveDeCifrado[];
}

const obligatoria = z.string({ error: 'es obligatoria' });

function entero(porDefecto: number, minimo: number, maximo: number) {
  const error = `debe ser un entero entre ${String(minimo)} y ${String(maximo)}`;
  return z
    .string()
    .regex(/^\d{1,9}$/, { error })
    .transform(Number)
    .refine((n) => n >= minimo && n <= maximo, { error })
    .default(porDefecto);
}

function esZonaHoraria(zona: string): boolean {
  try {
    new Intl.DateTimeFormat('es', { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

function esIpORed(texto: string): boolean {
  const [ip = '', prefijo, ...resto] = texto.split('/');
  const familia = isIP(ip);
  if (familia === 0 || resto.length > 0) return false;
  if (prefijo === undefined) return true;
  // Un prefijo 0 confiaría en cualquiera
  return (
    /^\d{1,3}$/.test(prefijo) &&
    Number(prefijo) >= 1 &&
    Number(prefijo) <= (familia === 4 ? 32 : 128)
  );
}

const ESPERA_MAXIMA_MS = 600_000;

const esquema = z.object({
  APP_NAME: obligatoria,
  ENTORNO: z.enum(['local', 'ensayo', 'produccion'], {
    error: (e) =>
      e.input === undefined ? 'es obligatoria' : 'debe ser local, ensayo o produccion',
  }),
  ZONA_HORARIA: z
    .string()
    .refine(esZonaHoraria, { error: 'no es una zona horaria conocida' })
    .default('Africa/Malabo'),
  PUERTO: entero(3000, 0, 65_535),
  PROXIES_DE_CONFIANZA: z
    .string()
    .transform((texto) => texto.split(',').map((p) => p.trim()))
    .refine((lista) => lista.every(esIpORed), {
      error: 'debe ser una lista de IP o redes separadas por comas',
    })
    .default([]),
  BD_CA_ARCHIVO: z.string().optional(),
  BD_POOL_MAXIMO: entero(10, 1, 1000),
  BD_ESPERA_CONEXION_MS: entero(5000, 1, ESPERA_MAXIMA_MS),
  BD_ESPERA_CONSULTA_MS: entero(15_000, 1, ESPERA_MAXIMA_MS),
  BD_ESPERA_BLOQUEO_MS: entero(5000, 1, ESPERA_MAXIMA_MS),
  BD_ESPERA_INACTIVA_MS: entero(15_000, 1, ESPERA_MAXIMA_MS),
  BD_ESPERA_TRANSACCION_MS: entero(30_000, 1, ESPERA_MAXIMA_MS),
  BD_ESPERA_LISTO_MS: entero(2000, 1, ESPERA_MAXIMA_MS),
  BD_ESPERA_CERROJO_MIGRACION_MS: entero(300_000, 1, ESPERA_MAXIMA_MS),
  IDEMPOTENCIA_PLAZO_ABANDONO_MS: entero(60_000, 1, ESPERA_MAXIMA_MS),
  CLAVE_CIFRADO_DATOS: z.string().optional(),
  CLAVE_CIFRADO_ID: z.string().optional(),
  CLAVE_CIFRADO_ANTERIORES: z.string().optional(),
});

const ID_DE_CLAVE = /^[1-9]\d{0,4}$/;
const ID_DE_CLAVE_MAXIMO = 32_767;

function leerId(texto: string): number | undefined {
  if (!ID_DE_CLAVE.test(texto)) return undefined;
  const id = Number(texto);
  return id <= ID_DE_CLAVE_MAXIMO ? id : undefined;
}

function leerClave(base64: string): Buffer | undefined {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(base64)) return undefined;
  const clave = Buffer.from(base64, 'base64');
  return clave.length === 32 ? clave : undefined;
}

/**
 * CLAVE_CIFRADO_DATOS y CLAVE_CIFRADO_ID son la clave actual. CLAVE_CIFRADO_ANTERIORES, las
 * retiradas, como `id:clave,id:clave`. Nunca se muestra una clave en un problema.
 */
function leerCifrado(
  v: Readonly<Record<string, string | undefined>>,
  problemas: string[],
): ConfiguracionDeCifrado | undefined {
  const base64 = v['CLAVE_CIFRADO_DATOS'];
  const textoId = v['CLAVE_CIFRADO_ID'];
  if (base64 === undefined) problemas.push('CLAVE_CIFRADO_DATOS es obligatoria');
  if (textoId === undefined) problemas.push('CLAVE_CIFRADO_ID es obligatoria');
  if (base64 === undefined || textoId === undefined) return undefined;

  const clave = leerClave(base64);
  if (clave === undefined) {
    problemas.push('CLAVE_CIFRADO_DATOS debe ser una clave de 32 bytes en base64');
  }
  const id = leerId(textoId);
  if (id === undefined) {
    problemas.push(`CLAVE_CIFRADO_ID debe ser un entero entre 1 y ${String(ID_DE_CLAVE_MAXIMO)}`);
  }

  const anteriores: ClaveDeCifrado[] = [];
  const lista = v['CLAVE_CIFRADO_ANTERIORES'];
  if (lista !== undefined) {
    for (const [posicion, entrada] of lista.split(',').entries()) {
      const [textoAnterior = '', claveAnterior = '', ...resto] = entrada.trim().split(':');
      const idAnterior = leerId(textoAnterior);
      const leida = leerClave(claveAnterior);
      if (idAnterior === undefined || leida === undefined || resto.length > 0) {
        problemas.push(
          `CLAVE_CIFRADO_ANTERIORES: la entrada ${String(posicion + 1)} debe ser id:clave`,
        );
        continue;
      }
      anteriores.push({ id: idAnterior, clave: leida });
    }
  }
  const ids = [id, ...anteriores.map((a) => a.id)].filter((n) => n !== undefined);
  if (new Set(ids).size !== ids.length) {
    problemas.push('CLAVE_CIFRADO_ANTERIORES repite un id de clave');
  }
  if (clave === undefined || id === undefined) return undefined;
  return { actual: { id, clave }, anteriores };
}

function leerCa(archivo: string | undefined, problemas: string[]): readonly string[] | undefined {
  if (archivo === undefined) {
    // Las del sistema, no las que Node lleva incluidas: es lo que dice docs/03
    const sistema = getCACertificates('system');
    if (sistema.length === 0) {
      problemas.push('BD_CA_ARCHIVO está vacía y el sistema no tiene certificados de CA');
    }
    return sistema;
  }
  try {
    const pem = readFileSync(archivo, 'utf8');
    new X509Certificate(pem);
    return [pem];
  } catch {
    problemas.push('BD_CA_ARCHIVO no es un archivo de certificado que se pueda leer');
    return undefined;
  }
}

/** Lee y valida las variables que usa un proceso. Lanza todos los problemas a la vez. */
export function leerConfiguracion(
  proceso: Proceso,
  variables: Readonly<Record<string, string | undefined>>,
): Configuracion {
  // Una variable vacía, como en .env.example, es lo mismo que no tenerla
  const presentes = Object.fromEntries(
    Object.entries(variables).filter(([, valor]) => valor !== undefined && valor.trim() !== ''),
  );
  const problemas: string[] = [];

  const leido = esquema.safeParse(presentes);
  if (!leido.success) {
    problemas.push(...leido.error.issues.map((i) => `${i.path.join('.')} ${i.message}`));
  }

  const entorno = presentes['ENTORNO'];
  // Ante un entorno desconocido, lo estricto
  const estricto = entorno !== 'local';
  if (proceso !== 'migracion' && estricto && presentes['BD_URL_MIGRACION'] !== undefined) {
    problemas.push('BD_URL_MIGRACION es solo para las migraciones: este proceso no debe recibirla');
  }

  const variable = proceso === 'migracion' ? 'BD_URL_MIGRACION' : 'BD_URL_APLICACION';
  const url = presentes[variable];
  let conexion: DatosDeConexion | undefined;
  let ca: readonly string[] | undefined;
  if (url === undefined) {
    problemas.push(`${variable} es obligatoria`);
  } else {
    const resultado = analizarUrlDeBaseDeDatos(variable, url, estricto);
    if ('problemas' in resultado) problemas.push(...resultado.problemas);
    else conexion = resultado.datos;
  }
  if (conexion?.tls === true) ca = leerCa(presentes['BD_CA_ARCHIVO'], problemas);
  const cifrado = proceso === 'api' ? leerCifrado(presentes, problemas) : undefined;

  if (leido.success) {
    const { BD_ESPERA_TRANSACCION_MS: transaccion, BD_ESPERA_CONEXION_MS: conectar } = leido.data;
    const plazo = leido.data.IDEMPOTENCIA_PLAZO_ABANDONO_MS;
    if (transaccion + conectar >= plazo) {
      problemas.push(
        'BD_ESPERA_TRANSACCION_MS más BD_ESPERA_CONEXION_MS debe ser menor que ' +
          `IDEMPOTENCIA_PLAZO_ABANDONO_MS (${String(plazo)})`,
      );
    }
  }

  if (!leido.success || conexion === undefined || problemas.length > 0) {
    throw new ErrorDeConfiguracion(problemas);
  }

  const v = leido.data;
  return {
    nombreApp: v.APP_NAME,
    entorno: v.ENTORNO,
    zonaHoraria: v.ZONA_HORARIA,
    puerto: v.PUERTO,
    proxiesDeConfianza: v.PROXIES_DE_CONFIANZA,
    base: {
      conexion,
      ca,
      poolMaximo: v.BD_POOL_MAXIMO,
      esperaConexionMs: v.BD_ESPERA_CONEXION_MS,
      esperaConsultaMs: v.BD_ESPERA_CONSULTA_MS,
      esperaBloqueoMs: v.BD_ESPERA_BLOQUEO_MS,
      esperaInactivaMs: v.BD_ESPERA_INACTIVA_MS,
      esperaTransaccionMs: v.BD_ESPERA_TRANSACCION_MS,
      esperaListoMs: v.BD_ESPERA_LISTO_MS,
      esperaCerrojoMigracionMs: v.BD_ESPERA_CERROJO_MIGRACION_MS,
    },
    plazoClaveAbandonadaMs: v.IDEMPOTENCIA_PLAZO_ABANDONO_MS,
    cifrado,
  };
}
