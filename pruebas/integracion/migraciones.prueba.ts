import { setTimeout as esperar } from 'node:timers/promises';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CERROJO_DE_MIGRACION } from '../../src/infra/base-de-datos/migraciones.js';
import { conCliente, contenedorDePostgres, ejecutar, variablesDe } from '../apoyo/postgres.js';

let base: StartedPostgreSqlContainer;

beforeAll(async () => {
  base = await contenedorDePostgres().start();
});

afterAll(() => base.stop());

it('migra una base vacía, también con dos migraciones a la vez, y repetir no cambia nada', async () => {
  const resultados = await Promise.all([
    ejecutar('migrar', variablesDe(base)),
    ejecutar('migrar', variablesDe(base)),
  ]);
  resultados.push(await ejecutar('migrar', variablesDe(base)));
  for (const { codigo, salida } of resultados) {
    expect(salida).toContain('Migraciones al día');
    expect(codigo).toBe(0);
  }
});

describe('el usuario de la aplicación', () => {
  it.each([
    'CREATE TABLE intrusa (id int)',
    'CREATE TEMPORARY TABLE intrusa (id int)',
    'CREATE SCHEMA intruso',
    'CREATE TABLE drizzle.intrusa (id int)',
    'ALTER TABLE de_prueba ADD COLUMN otra int',
    'DROP TABLE de_prueba',
    'TRUNCATE de_prueba',
    'INSERT INTO drizzle.__drizzle_migrations (hash) VALUES (1)',
    'DELETE FROM drizzle.__drizzle_migrations',
    'SET ROLE api_migracion',
  ])('no puede ejecutar %s', async (sentencia) => {
    await conCliente(base, 'api_migracion', (c) =>
      c.query('CREATE TABLE IF NOT EXISTS de_prueba (id int)'),
    );
    // 42501: permiso insuficiente, o no ser propietario de la tabla
    await expect(
      conCliente(base, 'api_aplicacion', (c) => c.query(sentencia)),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('no puede leer una tabla nueva si su migración no le da permiso', async () => {
    await conCliente(base, 'api_migracion', (c) => c.query('CREATE TABLE sin_permiso (id int)'));
    await expect(
      conCliente(base, 'api_aplicacion', (c) => c.query('SELECT * FROM sin_permiso')),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

it('con PostgreSQL 16 no migra y dice por qué', async () => {
  const antigua = await contenedorDePostgres('postgres:16.16-alpine').start();
  try {
    const { codigo, salida } = await ejecutar('migrar', variablesDe(antigua));
    expect(codigo).toBe(1);
    expect(salida).toContain('Hace falta PostgreSQL 17 o posterior');
  } finally {
    await antigua.stop();
  }
}, 300_000); // La primera vez descarga la imagen

describe('con otra migración en marcha', () => {
  /** Ocupa el cerrojo de migración durante `ms` mientras migra con `cambios`. */
  function migrarConCerrojoOcupado(ms: number, cambios: Record<string, string>) {
    return conCliente(base, 'postgres', async (c) => {
      await c.query('SELECT pg_advisory_lock($1)', [CERROJO_DE_MIGRACION]);
      const migracion = ejecutar('migrar', variablesDe(base, cambios));
      await esperar(ms);
      await c.query('SELECT pg_advisory_unlock($1)', [CERROJO_DE_MIGRACION]);
      return migracion;
    });
  }

  it('espera con su propio plazo, no con BD_ESPERA_BLOQUEO_MS', async () => {
    const { codigo, salida } = await migrarConCerrojoOcupado(3000, {
      BD_ESPERA_BLOQUEO_MS: '200',
      BD_ESPERA_CERROJO_MIGRACION_MS: '30000',
    });
    expect(salida).toContain('Migraciones al día');
    expect(codigo).toBe(0);
  });

  it('falla al acabar su plazo y dice por qué', async () => {
    const { codigo, salida } = await migrarConCerrojoOcupado(3000, {
      BD_ESPERA_CERROJO_MIGRACION_MS: '300',
    });
    expect(codigo).toBe(1);
    expect(salida).toContain('Otra migración sigue en marcha tras 300 ms');
  });
});
