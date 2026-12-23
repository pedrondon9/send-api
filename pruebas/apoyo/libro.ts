import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { Client } from 'pg';
import { BaseDeDatos } from '../../src/infra/base-de-datos/base-de-datos.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';
import { contenedorDePostgres, ejecutar, urlDe, variablesDe, type Usuario } from './postgres.js';

/** Un PostgreSQL nuevo con las migraciones aplicadas. */
export async function baseMigrada(): Promise<StartedPostgreSqlContainer> {
  const contenedor = await contenedorDePostgres().start();
  const { codigo, salida } = await ejecutar('migrar', variablesDe(contenedor));
  if (codigo !== 0) throw new Error(`Las migraciones fallan:\n${salida}`);
  return contenedor;
}

export function baseDeDatosDe(
  contenedor: StartedPostgreSqlContainer,
  cambios: Record<string, string> = {},
): BaseDeDatos {
  return new BaseDeDatos({
    proceso: 'prueba',
    base: leerConfiguracion('api', variablesDe(contenedor, cambios)).base,
    registro: crearRegistro('prueba', { write: () => undefined }),
  });
}

/** Un cliente de `pg` abierto; quien lo pide lo cierra. */
export async function clienteDe(
  contenedor: StartedPostgreSqlContainer,
  usuario: Usuario,
): Promise<Client> {
  const cliente = new Client({ connectionString: urlDe(contenedor, usuario) });
  await cliente.connect();
  return cliente;
}

/** El SQLSTATE con el que falla `promesa`, o `undefined` si no falla. */
export async function codigoDeFallo(promesa: Promise<unknown>): Promise<string | undefined> {
  try {
    await promesa;
    return undefined;
  } catch (error) {
    const codigo = (error as { code?: unknown }).code;
    return typeof codigo === 'string' ? codigo : String(error);
  }
}
