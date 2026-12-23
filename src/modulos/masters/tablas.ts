import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * Lo que necesita el libro (fase 04). El usuario, el titular y lo demás llegan en las fases 05 y
 * 09. `es_empresa` no cambia y la liquidación no tiene vuelta atrás: lo imponen disparadores.
 */
export const master = pgTable(
  'master',
  {
    id: uuid().primaryKey().defaultRandom(),
    nombre: text().notNull(),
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
    uniqueIndex('master_una_empresa')
      .on(t.esEmpresa)
      .where(sql`${t.esEmpresa}`),
  ],
);
