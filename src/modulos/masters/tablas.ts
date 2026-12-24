import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uniqueIndex } from 'drizzle-orm/pg-core';
import { usuario } from '../identidad/index.js';

/**
 * Lo que necesitan el libro (fase 04) y el acceso (fase 05); la cuenta bancaria llega en la 09.
 * `es_empresa` no cambia y la liquidación no tiene vuelta atrás: lo imponen disparadores.
 */
export const master = pgTable(
  'master',
  {
    id: uuid().primaryKey().defaultRandom(),
    nombre: text().notNull(),
    titular: text().notNull().default(''),
    /** Quien entra por él. Se crea en la misma transacción. */
    usuarioId: uuid('usuario_id').references(() => usuario.id),
    esEmpresa: boolean('es_empresa').notNull().default(false),
    estado: text().notNull().default('invitada'),
    limitePuntos: integer('limite_puntos').notNull(),
    creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'master_estado',
      sql`${t.estado} IN ('invitada', 'activa', 'bloqueada', 'en_liquidacion', 'desactivada')`,
    ),
    check('master_limite_puntos', sql`${t.limitePuntos} >= 0`),
    check('master_nombre', sql`length(btrim(${t.nombre})) > 0`),
    uniqueIndex('master_un_usuario').on(t.usuarioId),
    uniqueIndex('master_una_empresa')
      .on(t.esEmpresa)
      .where(sql`${t.esEmpresa}`),
  ],
);
