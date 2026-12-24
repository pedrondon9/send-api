import { spawn } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import type { ModuleMetadata } from '@nestjs/common';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { crearApi } from '../../src/crear-api.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';
import { CLAVES_DE_PRUEBA } from './claves.js';

const IMAGEN = 'postgres:18.7-alpine';
const CLAVE = 'solo-pruebas';

/** Un PostgreSQL nuevo con los mismos roles que en local. No lee ninguna variable BD_URL_*. */
export function contenedorDePostgres(imagen = IMAGEN): PostgreSqlContainer {
  return new PostgreSqlContainer(imagen)
    .withDatabase('api')
    .withUsername('postgres')
    .withPassword(CLAVE)
    .withEnvironment({ CLAVE_MIGRACION: CLAVE, CLAVE_APLICACION: CLAVE })
    .withCopyFilesToContainer([
      { source: 'config/base-de-datos/roles.sql', target: '/roles.sql' },
      {
        source: 'config/base-de-datos/crear-roles.sh',
        target: '/docker-entrypoint-initdb.d/10-roles.sh',
      },
    ]);
}

export type Usuario = 'postgres' | 'api_migracion' | 'api_aplicacion';

export function urlDe(base: StartedPostgreSqlContainer, usuario: Usuario): string {
  return `postgresql://${usuario}:${CLAVE}@${base.getHost()}:${String(base.getPort())}/api`;
}

export function variablesDe(
  base: StartedPostgreSqlContainer,
  cambios: Record<string, string> = {},
): Record<string, string> {
  return {
    APP_NAME: 'Prueba',
    ENTORNO: 'local',
    BD_URL_APLICACION: urlDe(base, 'api_aplicacion'),
    BD_URL_MIGRACION: urlDe(base, 'api_migracion'),
    ...CLAVES_DE_PRUEBA,
    ...cambios,
  };
}

export async function conCliente<T>(
  base: StartedPostgreSqlContainer,
  usuario: Usuario,
  trabajo: (cliente: Client) => Promise<T>,
): Promise<T> {
  const cliente = new Client({ connectionString: urlDe(base, usuario) });
  await cliente.connect();
  try {
    return await trabajo(cliente);
  } finally {
    await cliente.end();
  }
}

export interface ResultadoDeProceso {
  readonly codigo: number | null;
  readonly salida: string;
}

/**
 * Ejecuta un programa compilado hasta que termina o escribe `hasta`, y entonces lo para.
 * Solo recibe las variables indicadas, no las de quien lanza las pruebas.
 */
export function ejecutar(
  programa: 'api' | 'trabajador' | 'migrar' | 'verificar-libro' | 'servidor',
  variables: Record<string, string>,
  hasta?: string,
  argumentos: readonly string[] = [],
): Promise<ResultadoDeProceso> {
  return new Promise((resolver, rechazar) => {
    const proceso = spawn(process.execPath, [`dist/${programa}.js`, ...argumentos], {
      // Windows necesita SystemRoot para abrir conexiones
      env: { SystemRoot: process.env['SystemRoot'], ...variables },
    });
    let salida = '';
    const leer = (trozo: Buffer): void => {
      salida += trozo.toString();
      if (hasta !== undefined && salida.includes(hasta)) proceso.kill('SIGTERM');
    };
    proceso.stdout.on('data', leer);
    proceso.stderr.on('data', leer);
    proceso.once('error', rechazar);
    proceso.once('close', (codigo) => {
      resolver({ codigo, salida });
    });
  });
}

export async function levantarApi(
  variables: Record<string, string>,
  extra: NonNullable<ModuleMetadata['imports']> = [],
) {
  const lineas: string[] = [];
  const registro = crearRegistro('prueba', { write: (l) => void lineas.push(l) });
  const api = await crearApi(leerConfiguracion('api', variables), registro, extra);
  await api.listen(0);
  const { port } = api.getHttpServer().address() as AddressInfo;
  return { api, url: `http://127.0.0.1:${String(port)}`, lineas };
}
