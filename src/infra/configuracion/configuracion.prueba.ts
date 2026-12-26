import { describe, expect, it } from 'vitest';
import { leerConfiguracion, type Configuracion, type Proceso } from './configuracion.js';
import { CLAVES_DE_PRUEBA } from '../../../pruebas/apoyo/claves.js';
import { ErrorDeConfiguracion } from './error-de-configuracion.js';

const URL_LOCAL = 'postgresql://usuario:contrasena-secreta@servidor.ejemplo:5433/base';
const PROCESOS: Proceso[] = ['api', 'trabajador', 'migracion'];

function variables(proceso: Proceso, cambios: Record<string, string | undefined> = {}) {
  const url = proceso === 'migracion' ? 'BD_URL_MIGRACION' : 'BD_URL_APLICACION';
  const claves = proceso === 'migracion' ? {} : CLAVES_DE_PRUEBA;
  return { APP_NAME: 'Prueba', ENTORNO: 'local', [url]: URL_LOCAL, ...claves, ...cambios };
}

function conUrl(proceso: Proceso, entorno: string, url: string) {
  const variable = proceso === 'migracion' ? 'BD_URL_MIGRACION' : 'BD_URL_APLICACION';
  return variables(proceso, { ENTORNO: entorno, [variable]: url });
}

function problemas(leer: () => Configuracion): readonly string[] {
  try {
    leer();
  } catch (error) {
    if (error instanceof ErrorDeConfiguracion) return error.problemas;
    throw error;
  }
  return [];
}

describe('variables', () => {
  it('lee los valores y aplica los de por defecto', () => {
    const c = leerConfiguracion(
      'api',
      variables('api', { PROXIES_DE_CONFIANZA: '10.0.0.1, 10.1.0.0/16' }),
    );
    expect(c).toMatchObject({
      nombreApp: 'Prueba',
      entorno: 'local',
      zonaHoraria: 'Africa/Malabo',
      proxiesDeConfianza: ['10.0.0.1', '10.1.0.0/16'],
      base: {
        conexion: {
          host: 'servidor.ejemplo',
          puerto: 5433,
          usuario: 'usuario',
          contrasena: 'contrasena-secreta',
          baseDeDatos: 'base',
          tls: false,
        },
        poolMaximo: 10,
        esperaTransaccionMs: 30_000,
        esperaCerrojoMigracionMs: 300_000,
      },
    });
  });

  it.each(['APP_NAME', 'ENTORNO', 'BD_URL_APLICACION'])(
    'sin %s no arranca y la nombra',
    (nombre) => {
      for (const valor of [undefined, '', '  ']) {
        const p = problemas(() => leerConfiguracion('api', variables('api', { [nombre]: valor })));
        expect(p).toContain(`${nombre} es obligatoria`);
      }
    },
  );

  it('nombra todos los problemas a la vez', () => {
    const p = problemas(() => leerConfiguracion('migracion', { ENTORNO: 'otro', PUERTO: '-1' }));
    expect(p.map((texto) => texto.split(' ')[0])).toEqual([
      'APP_NAME',
      'ENTORNO',
      'PUERTO',
      'BD_URL_MIGRACION',
    ]);
  });

  it.each([
    ['BD_ESPERA_TRANSACCION_MS', '60000'],
    ['BD_ESPERA_CONSULTA_MS', '0'],
    ['BD_POOL_MAXIMO', '1.5'],
    ['ZONA_HORARIA', 'Africa/Inventada'],
    ['PROXIES_DE_CONFIANZA', '0.0.0.0/0'],
    ['PROXIES_DE_CONFIANZA', 'todos'],
    ['SMS_SIMULADO_IPS', '0.0.0.0/0'],
    ['SMS_SIMULADO_CLAVE', 'corta'],
    ['SMS_SIMULADO_CLAVE', CLAVES_DE_PRUEBA['CLAVE_SESION'] ?? ''],
  ])('rechaza %s=%s', (nombre, valor) => {
    const p = problemas(() => leerConfiguracion('api', variables('api', { [nombre]: valor })));
    expect(p).toHaveLength(1);
    expect(p[0]).toContain(valor.length === 44 ? 'debe ser distinta' : nombre);
  });

  it('una transacción, con la espera de conexión, termina antes del plazo de una clave', () => {
    const c = leerConfiguracion('api', variables('api', { BD_ESPERA_TRANSACCION_MS: '54999' }));
    expect(c.base.esperaTransaccionMs).toBe(54_999);
    expect(c.plazoClaveAbandonadaMs).toBe(60_000);
    const p = problemas(() =>
      leerConfiguracion('api', variables('api', { BD_ESPERA_TRANSACCION_MS: '55000' })),
    );
    expect(p).toEqual([
      'BD_ESPERA_TRANSACCION_MS más BD_ESPERA_CONEXION_MS debe ser menor que ' +
        'IDEMPOTENCIA_PLAZO_ABANDONO_MS (60000)',
    ]);
  });

  it('el plazo de una clave abandonada es configurable y manda sobre la suma', () => {
    const v = variables('api', {
      IDEMPOTENCIA_PLAZO_ABANDONO_MS: '120000',
      BD_ESPERA_TRANSACCION_MS: '100000',
      BD_ESPERA_CONEXION_MS: '19999',
    });
    expect(leerConfiguracion('api', v).plazoClaveAbandonadaMs).toBe(120_000);
    const corto = variables('api', { IDEMPOTENCIA_PLAZO_ABANDONO_MS: '35000' });
    expect(problemas(() => leerConfiguracion('api', corto))).toHaveLength(1);
  });
});

describe('claves de cifrado', () => {
  const otra = Buffer.alloc(32, 9).toString('base64');

  it('la API y el trabajador leen la actual y las anteriores; los demás no las piden', () => {
    const c = leerConfiguracion(
      'api',
      variables('api', { CLAVE_CIFRADO_ID: '3', CLAVE_CIFRADO_ANTERIORES: `1:${otra}, 2:${otra}` }),
    );
    expect(c.cifrado?.actual.id).toBe(3);
    expect(c.cifrado?.actual.clave).toHaveLength(32);
    expect(c.cifrado?.anteriores.map((a) => a.id)).toEqual([1, 2]);
    expect(leerConfiguracion('trabajador', variables('trabajador')).cifrado?.actual.id).toBe(1);
    expect(leerConfiguracion('verificador', variables('verificador')).cifrado).toBeUndefined();
    expect(leerConfiguracion('migracion', variables('migracion')).cifrado).toBeUndefined();
  });

  it.each([
    [{ CLAVE_CIFRADO_DATOS: undefined }, 'CLAVE_CIFRADO_DATOS es obligatoria'],
    [{ CLAVE_CIFRADO_ID: undefined }, 'CLAVE_CIFRADO_ID es obligatoria'],
    [{ CLAVE_CIFRADO_DATOS: 'corta' }, 'CLAVE_CIFRADO_DATOS debe ser una clave de 32 bytes'],
    [{ CLAVE_CIFRADO_ID: '0' }, 'CLAVE_CIFRADO_ID debe ser un entero'],
    [{ CLAVE_CIFRADO_ID: '40000' }, 'CLAVE_CIFRADO_ID debe ser un entero'],
    [{ CLAVE_CIFRADO_ANTERIORES: 'sin-id' }, 'la entrada 1 debe ser id:clave'],
    [{ CLAVE_CIFRADO_ANTERIORES: `1:${otra}` }, 'repite un id de clave'],
  ])('rechaza %o', (cambios, mensaje) => {
    const p = problemas(() => leerConfiguracion('api', variables('api', cambios)));
    expect(p).toHaveLength(1);
    expect(p[0]).toContain(mensaje);
    expect(p[0]).not.toContain(otra);
  });
});

describe('acceso', () => {
  const leer = (cambios: Record<string, string | undefined>, proceso: Proceso = 'api') =>
    leerConfiguracion(proceso, variables(proceso, cambios));

  it('la API y el servidor leen claves, orígenes y límites; el trabajador no los pide', () => {
    const c = leer({ ACCESO_FALLOS_BLOQUEO: '4' });
    expect(c.acceso?.claves.pin).toHaveLength(32);
    expect(c.acceso?.origenes.admin).toBe('https://admin.ejemplo');
    expect(c.acceso?.politica).toMatchObject({
      fallosPorIp: 30,
      fallosParaBloquear: 4,
      dispositivoDias: 90,
      codigosPorHora: 5,
      codigosPorDia: 10,
      recuperacionesPorHora: 5,
      recuperacionesPorDia: 10,
      codigosPorIpHora: 20,
      maximoDiarioEntrada: 500,
      maximoDiarioRecuperacion: 200,
    });
    expect(leer({}, 'servidor').acceso).toBeDefined();
    expect(leer({ CLAVE_PIN: undefined }, 'trabajador').acceso).toBeUndefined();
  });

  it.each([
    [{ CLAVE_SESION: undefined }, 'CLAVE_SESION es obligatoria'],
    [{ CLAVE_PIN: 'corta' }, 'CLAVE_PIN debe ser una clave de 32 bytes'],
    [{ CLAVE_PIN: CLAVES_DE_PRUEBA['CLAVE_SESION'] }, 'Cada clave debe ser distinta'],
    [{ ORIGEN_AGENTE: undefined }, 'ORIGEN_AGENTE es obligatoria'],
    [{ ORIGEN_AGENTE: 'https://agente.ejemplo/' }, 'ORIGEN_AGENTE debe ser un origen'],
    [{ ORIGEN_AGENTE: 'agente.ejemplo' }, 'ORIGEN_AGENTE debe ser un origen'],
    [{ ORIGEN_AGENTE: 'https://admin.ejemplo' }, 'su propio origen'],
  ])('rechaza %o', (cambios, mensaje) => {
    const p = problemas(() => leer(cambios));
    expect(p).toHaveLength(1);
    expect(p[0]).toContain(mensaje);
  });

  it('fuera de local los orígenes usan https', () => {
    const url = `${URL_LOCAL}?sslmode=verify-full`;
    const v = { ...conUrl('api', 'ensayo', url), ORIGEN_ADMIN: 'http://admin.ejemplo' };
    expect(problemas(() => leerConfiguracion('api', v))).toEqual([
      'ORIGEN_ADMIN debe usar https fuera de local',
    ]);
    expect(leer({ ORIGEN_ADMIN: 'http://localhost:5175' }).acceso?.origenes.admin).toBe(
      'http://localhost:5175',
    );
  });
});

describe('URL de la base', () => {
  const casos = PROCESOS.flatMap((proceso) =>
    ['ensayo', 'produccion'].flatMap((entorno) =>
      ['', 'disable', 'allow', 'prefer', 'require', 'verify-ca', 'no-verify', 'VERIFY-FULL'].map(
        (modo) => [proceso, entorno, modo] as const,
      ),
    ),
  );

  it.each(casos)('%s en %s no arranca con sslmode «%s»', (proceso, entorno, modo) => {
    const url = modo === '' ? URL_LOCAL : `${URL_LOCAL}?sslmode=${modo}`;
    const p = problemas(() => leerConfiguracion(proceso, conUrl(proceso, entorno, url)));
    expect(p).toHaveLength(1);
    expect(p[0]).toContain('sslmode=verify-full');
    expect(p[0]).not.toContain('contrasena-secreta');
    expect(p[0]).not.toContain('servidor.ejemplo');
  });

  it.each([
    'sslmode=verify-full&sslmode=disable',
    'sslmode=verify-full&uselibpqcompat=true',
    'sslmode=verify-full&ssl=0',
    'sslmode=verify-full&host=otro.ejemplo',
    'sslmode=verify-full&sslrootcert=otra.pem',
    'sslmode=verify-full&options=-c%20transaction_timeout=0',
  ])('rechaza parámetros que cambiarían la conexión: %s', (parametros) => {
    const url = `${URL_LOCAL}?${parametros}`;
    expect(
      problemas(() => leerConfiguracion('api', conUrl('api', 'produccion', url))),
    ).toHaveLength(1);
  });

  it.each([
    'no es una url con contrasena-secreta',
    'mysql://usuario:contrasena-secreta@servidor.ejemplo/base',
    'postgresql://usuario:contrasena-secreta@%2Fvar%2Frun/base',
    'postgresql://usuario:contrasena-secreta@servidor.ejemplo/',
    'postgresql://:contrasena-secreta@servidor.ejemplo/base',
    'postgresql://usuario@servidor.ejemplo/base',
    'postgresql://usuario:contrasena-secreta%@servidor.ejemplo/base',
    'postgresql://usuario:contrasena-secreta@servidor.ejemplo/base#x',
  ])('rechaza una URL mal formada sin mostrarla', (url) => {
    const p = problemas(() => leerConfiguracion('api', conUrl('api', 'local', url)));
    expect(p.length).toBeGreaterThan(0);
    expect(p.join()).not.toContain('contrasena-secreta');
  });

  it('con verify-full usa TLS y las CA del sistema', () => {
    const url = `${URL_LOCAL}?sslmode=verify-full`;
    const { base } = leerConfiguracion('api', conUrl('api', 'produccion', url));
    expect(base.conexion.tls).toBe(true);
    expect(base.ca?.length).toBeGreaterThan(0);
  });

  it('nombra BD_CA_ARCHIVO si no existe o no es un certificado', () => {
    const url = `${URL_LOCAL}?sslmode=verify-full`;
    for (const archivo of ['no-existe.pem', 'package.json']) {
      const v = { ...conUrl('api', 'ensayo', url), BD_CA_ARCHIVO: archivo };
      expect(problemas(() => leerConfiguracion('api', v)).join()).toContain('BD_CA_ARCHIVO');
    }
  });
});

describe('URL de migración', () => {
  it.each(['api', 'trabajador'] as const)(
    '%s no arranca si la recibe fuera de local',
    (proceso) => {
      const url = `${URL_LOCAL}?sslmode=verify-full`;
      const v = { ...conUrl(proceso, 'produccion', url), BD_URL_MIGRACION: url };
      expect(problemas(() => leerConfiguracion(proceso, v))).toEqual([
        'BD_URL_MIGRACION es solo para las migraciones: este proceso no debe recibirla',
      ]);
    },
  );

  it('en local se ignora', () => {
    const v = variables('api', { BD_URL_MIGRACION: 'cualquier cosa' });
    expect(problemas(() => leerConfiguracion('api', v))).toEqual([]);
  });
});
