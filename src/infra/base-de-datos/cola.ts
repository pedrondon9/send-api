import type { Client } from 'pg';
import { PgBoss } from 'pg-boss';
import type { Registro } from '../registros/registro.js';

/** Esquema de `pg-boss`. Lo crea y actualiza el paso de migración, nunca la API ni el trabajador. */
export const ESQUEMA_DE_COLA = 'pgboss';

/** Tareas periódicas del trabajador. Las colas se crean al migrar: la aplicación no puede. */
export const COLAS = { limpieza: 'limpieza' } as const;

type Consulta = (texto: string, valores?: unknown[]) => Promise<{ rows: unknown[] }>;

/**
 * Un `pg-boss` sobre una conexión nuestra: así usa el TLS, los plazos y el usuario del proceso, y
 * no abre conexiones propias.
 */
export function crearCola(consulta: Consulta, proceso: 'migracion' | 'trabajador'): PgBoss {
  const migra = proceso === 'migracion';
  return new PgBoss({
    db: { executeSql: (texto, valores) => consulta(texto, valores) },
    schema: ESQUEMA_DE_COLA,
    migrate: migra,
    createSchema: migra,
    // Mantenimiento de colas y tareas periódicas, solo en el trabajador
    supervise: !migra,
    schedule: !migra,
    // Harían DDL, que el usuario de la aplicación no puede ejecutar
    reindex: false,
    persistQueueStats: false,
    registerInstance: false,
  });
}

/** Crea o actualiza las tablas de `pg-boss` y sus colas, y da a la aplicación lo mínimo. */
export async function migrarCola(cliente: Client, registro: Registro): Promise<void> {
  const cola = crearCola((texto, valores) => cliente.query(texto, valores), 'migracion');
  cola.on('error', (error) => {
    registro.error({ error }, 'Error de pg-boss al migrar');
  });
  try {
    await cola.start();
    for (const nombre of Object.values(COLAS)) await cola.createQueue(nombre);
  } finally {
    await cola.stop({ graceful: false });
  }
  await cliente.query(`
    GRANT USAGE ON SCHEMA ${ESQUEMA_DE_COLA} TO api_aplicacion;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${ESQUEMA_DE_COLA} TO api_aplicacion;
  `);
  // En la tabla de versión anota cuándo tocó mantenimiento, pero la versión solo la cambia esto
  const { rows } = await cliente.query<{ columnas: string }>(`
    SELECT string_agg(quote_ident(column_name), ', ') AS columnas FROM information_schema.columns
    WHERE table_schema = '${ESQUEMA_DE_COLA}' AND table_name = 'version' AND column_name <> 'version'`);
  await cliente.query(`
    REVOKE INSERT, UPDATE, DELETE ON ${ESQUEMA_DE_COLA}.version FROM api_aplicacion;
    GRANT UPDATE (${rows[0]?.columnas ?? ''}) ON ${ESQUEMA_DE_COLA}.version TO api_aplicacion;
  `);
}
