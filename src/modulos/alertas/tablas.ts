import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { momento } from '../../infra/base-de-datos/columnas.js';
import { usuario } from '../identidad/index.js';

/** Avisos para la central. Los tipos son los del contrato; se consultan y cierran en la fase 09. */
export const alerta = pgTable(
  'alerta',
  {
    id: uuid().primaryKey().defaultRandom(),
    tipo: text().notNull(),
    gravedad: text().$type<'alta' | 'media' | 'baja'>().notNull(),
    texto: text().notNull(),
    objetoTipo: text('objeto_tipo'),
    objetoId: uuid('objeto_id'),
    /** De quién habla: nadie cierra una alerta sobre una acción suya (M22). */
    autorId: uuid('autor_id').references(() => usuario.id),
    /** Con el mismo valor no se repite mientras siga abierta. */
    unica: text(),
    creadaEn: momento('creada_en').notNull().defaultNow(),
    resueltaEn: momento('resuelta_en'),
    resueltaPor: uuid('resuelta_por').references(() => usuario.id),
    nota: text(),
  },
  (t) => [
    check('alerta_gravedad', sql`${t.gravedad} IN ('alta', 'media', 'baja')`),
    check('alerta_objeto', sql`num_nonnulls(${t.objetoTipo}, ${t.objetoId}) IN (0, 2)`),
    check('alerta_resuelta', sql`${t.resueltaPor} IS NULL OR ${t.resueltaEn} IS NOT NULL`),
    uniqueIndex('alerta_sin_repetir')
      .on(t.tipo, t.unica)
      .where(sql`${t.resueltaEn} IS NULL`),
    index('alerta_creada').on(t.creadaEn),
  ],
);
