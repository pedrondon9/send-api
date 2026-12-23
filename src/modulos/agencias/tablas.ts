import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { master } from '../masters/index.js';

/**
 * Lo que necesita el libro (fase 04); ciudad, dirección y lo demás llegan en la fase 09.
 * `master_id` es inmutable: sin permiso de UPDATE y con un disparador que rechaza el cambio.
 */
export const agencia = pgTable(
  'agencia',
  {
    id: uuid().primaryKey().defaultRandom(),
    masterId: uuid('master_id')
      .notNull()
      .references(() => master.id),
    nombre: text().notNull(),
    estado: text().notNull().default('invitada'),
    creadaEn: timestamp('creada_en', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('agencia_estado', sql`${t.estado} IN ('invitada', 'activa', 'bloqueada', 'desactivada')`),
    check('agencia_nombre', sql`length(btrim(${t.nombre})) > 0`),
    index('agencia_master').on(t.masterId),
  ],
);
