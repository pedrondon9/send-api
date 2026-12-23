import { sql } from 'drizzle-orm';
import {
  check,
  customType,
  index,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

/**
 * Claves de `Idempotency-Key` (docs/03). Solo una respuesta 2xx consume la clave, y se guarda
 * cifrada. Una fila caducada cuenta como inexistente aunque la limpieza aún no la haya borrado.
 */
export const idempotencia = pgTable(
  'idempotencia',
  {
    // Sin clave foránea hasta la fase 05, que crea `usuario`
    usuarioId: uuid('usuario_id').notNull(),
    // Un uuid, como `Id` en el contrato
    clave: uuid().notNull(),
    huella: text().notNull(),
    estado: text().$type<'en_curso' | 'completada'>().notNull(),
    intento: uuid().notNull(),
    reservadaEn: timestamp('reservada_en', { withTimezone: true }).notNull(),
    codigoHttp: smallint('codigo_http'),
    respuesta: bytea(),
    claveCifradoId: smallint('clave_cifrado_id'),
    completadaEn: timestamp('completada_en', { withTimezone: true }),
    caducaEn: timestamp('caduca_en', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ name: 'idempotencia_pk', columns: [t.usuarioId, t.clave] }),
    check('idempotencia_estado', sql`${t.estado} IN ('en_curso', 'completada')`),
    check('idempotencia_huella', sql`${t.huella} ~ '^[0-9a-f]{64}$'`),
    check(
      'idempotencia_completada',
      sql`num_nonnulls(${t.codigoHttp}, ${t.respuesta}, ${t.claveCifradoId}, ${t.completadaEn}, ${t.caducaEn})
        = CASE WHEN ${t.estado} = 'completada' THEN 5 ELSE 0 END`,
    ),
    check('idempotencia_codigo_2xx', sql`${t.codigoHttp} BETWEEN 200 AND 299`),
    index('idempotencia_caduca').on(t.caducaEn),
  ],
);
