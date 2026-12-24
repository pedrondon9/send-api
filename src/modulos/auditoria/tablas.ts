import { index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { inet, momento } from '../../infra/base-de-datos/columnas.js';
import { usuario } from '../identidad/index.js';

/** Quién hizo qué. Solo se añade: lo impiden los permisos y un disparador. */
export const auditoria = pgTable(
  'auditoria',
  {
    id: uuid().primaryKey().defaultRandom(),
    fecha: momento('fecha').notNull().defaultNow(),
    /** `null` si lo hizo el sistema o el comando del servidor. */
    autorId: uuid('autor_id').references(() => usuario.id),
    segundaPersonaId: uuid('segunda_persona_id').references(() => usuario.id),
    accion: text().notNull(),
    objetoTipo: text('objeto_tipo'),
    objetoId: uuid('objeto_id'),
    motivo: text(),
    antes: jsonb(),
    despues: jsonb(),
    ip: inet(),
  },
  (t) => [
    index('auditoria_fecha').on(t.fecha),
    index('auditoria_autor').on(t.autorId, t.fecha),
    index('auditoria_objeto').on(t.objetoTipo, t.objetoId),
  ],
);
