import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { usuario } from '../identidad/index.js';
import { master } from '../masters/index.js';

/** Ciudades de cobro. Las iniciales las crea la migración 0004 (decisión 79); se pueden añadir. */
export const ciudad = pgTable(
  'ciudad',
  {
    id: uuid().primaryKey().defaultRandom(),
    nombre: text().notNull(),
    region: text().$type<'continental' | 'insular'>().notNull(),
    activa: boolean().notNull().default(true),
  },
  (t) => [
    check('ciudad_region', sql`${t.region} IN ('continental', 'insular')`),
    // Los límites de `Ciudad` en el contrato
    check('ciudad_nombre', sql`length(${t.nombre}) BETWEEN 2 AND 40`),
    uniqueIndex('ciudad_un_nombre').on(t.nombre),
  ],
);

/**
 * Punto de venta. El titular está en `agencia_usuario`.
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
    ciudadId: uuid('ciudad_id')
      .notNull()
      .references(() => ciudad.id),
    direccion: text().notNull().default(''),
    horario: text().notNull().default(''),
    telefonoPublico: text('telefono_publico'),
    estado: text().notNull().default('invitada'),
    creadaEn: timestamp('creada_en', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('agencia_estado', sql`${t.estado} IN ('invitada', 'activa', 'bloqueada', 'desactivada')`),
    check('agencia_nombre', sql`length(btrim(${t.nombre})) > 0`),
    check('agencia_telefono_publico', sql`${t.telefonoPublico} ~ '^\\+240[0-9]{9}$'`),
    index('agencia_master').on(t.masterId),
  ],
);

/** Quién entra por cada punto de venta. */
export const agenciaUsuario = pgTable(
  'agencia_usuario',
  {
    agenciaId: uuid('agencia_id')
      .notNull()
      .references(() => agencia.id),
    usuarioId: uuid('usuario_id')
      .notNull()
      .references(() => usuario.id),
  },
  (t) => [
    primaryKey({ name: 'agencia_usuario_pk', columns: [t.agenciaId, t.usuarioId] }),
    uniqueIndex('agencia_usuario_una_agencia').on(t.usuarioId),
  ],
);
