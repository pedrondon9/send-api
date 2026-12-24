import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Client, type ClientBase, type Pool } from 'pg';
import { z } from 'zod';
import type { ConfiguracionDeBase } from '../configuracion/configuracion.js';
import type { Registro } from '../registros/registro.js';
import { migrarCola } from './cola.js';
import { opcionesDeConexion } from './conexion.js';

// Vale igual desde src/ y desde dist/
const CARPETA = fileURLToPath(new URL('../../../migraciones', import.meta.url));

/**
 * Número fijo y arbitrario. Con dos migraciones a la vez, la segunda espera a la primera hasta
 * `BD_ESPERA_CERROJO_MIGRACION_MS`, y entonces falla sin migrar. Las sentencias de la migración
 * esperan un bloqueo solo `BD_ESPERA_BLOQUEO_MS`, para no dejar en cola a la aplicación.
 */
export const CERROJO_DE_MIGRACION = 7_301_001;

/** `transaction_timeout` existe desde PostgreSQL 17 (decisión 59). */
const VERSION_MINIMA = 170_000;

const esquemaDelDiario = z.object({
  entries: z.array(z.object({ when: z.number(), tag: z.string() })),
});

const diario = esquemaDelDiario.parse(
  JSON.parse(readFileSync(`${CARPETA}/meta/_journal.json`, 'utf8')),
).entries;

/**
 * Migraciones de este código que la base no tiene. Que la base tenga otras más nuevas no importa:
 * ocurre al volver a una versión anterior de la API.
 */
export async function migracionesPendientes(
  conexion: Pick<ClientBase, 'query'> | Pool,
): Promise<string[]> {
  const { rows } = await conexion.query<{ created_at: string }>(
    'SELECT created_at FROM drizzle.__drizzle_migrations',
  );
  const aplicadas = new Set(rows.map((fila) => Number(fila.created_at)));
  return diario.filter((m) => !aplicadas.has(m.when)).map((m) => m.tag);
}

async function esperarCerrojo(cliente: Client, base: ConfiguracionDeBase): Promise<void> {
  const fijarEspera = (ms: number) =>
    cliente.query("SELECT set_config('lock_timeout', $1, false)", [String(ms)]);
  await fijarEspera(base.esperaCerrojoMigracionMs);
  try {
    await cliente.query('SELECT pg_advisory_lock($1)', [CERROJO_DE_MIGRACION]);
  } catch (error) {
    if ((error as { code?: unknown }).code !== '55P03') throw error;
    throw new Error(
      `Otra migración sigue en marcha tras ${String(base.esperaCerrojoMigracionMs)} ms`,
      { cause: error },
    );
  }
  await fijarEspera(base.esperaBloqueoMs);
}

export async function migrar(base: ConfiguracionDeBase, registro: Registro): Promise<void> {
  const cliente = new Client({ ...opcionesDeConexion(base), application_name: 'migracion' });
  // Si la conexión se corta, la consulta en curso ya falla; sin esto, además, caería el proceso
  cliente.on('error', (error) => {
    registro.error({ error }, 'Conexión de migración perdida');
  });
  try {
    await cliente.connect();
    const { rows } = await cliente.query<{ version: number }>(
      "SELECT current_setting('server_version_num')::int AS version",
    );
    if ((rows[0]?.version ?? 0) < VERSION_MINIMA) {
      throw new Error('Hace falta PostgreSQL 17 o posterior');
    }
    await esperarCerrojo(cliente, base);
    await migrate(drizzle(cliente), { migrationsFolder: CARPETA });

    // Drizzle se salta sin avisar una migración con fecha anterior a la última aplicada
    const pendientes = await migracionesPendientes(cliente);
    if (pendientes.length > 0) {
      throw new Error(`Migraciones sin aplicar por su fecha: ${pendientes.join(', ')}`);
    }
    await migrarCola(cliente, registro);
    registro.info({ total: diario.length }, 'Migraciones al día');
  } finally {
    await cliente.end();
  }
}
