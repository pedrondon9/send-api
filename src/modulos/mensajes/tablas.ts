import { sql } from 'drizzle-orm';
import { check, index, pgTable, smallint, text, uuid } from 'drizzle-orm/pg-core';
import { bytea, momento } from '../../infra/base-de-datos/columnas.js';

/**
 * Bandeja de salida de SMS (regla 8). Se escribe en la transacción del hecho y la envía el
 * trabajador. El texto va cifrado, porque puede llevar un código, y se borra al terminar.
 */
export const mensajeSalida = pgTable(
  'mensaje_salida',
  {
    id: uuid().primaryKey().defaultRandom(),
    telefono: text().notNull(),
    plantilla: text().notNull(),
    contenido: bytea(),
    claveCifradoId: smallint('clave_cifrado_id'),
    estado: text()
      .$type<'pendiente' | 'enviando' | 'enviado' | 'fallido' | 'caducado'>()
      .notNull()
      .default('pendiente'),
    intentos: smallint().notNull().default(0),
    proximoIntento: momento('proximo_intento').notNull().defaultNow(),
    /** Después no se envía: un código caducado solo confunde. */
    caducaEn: momento('caduca_en').notNull(),
    referenciaProveedor: text('referencia_proveedor'),
    creadoEn: momento('creado_en').notNull().defaultNow(),
    terminadoEn: momento('terminado_en'),
  },
  (t) => [
    check(
      'mensaje_estado',
      sql`${t.estado} IN ('pendiente', 'enviando', 'enviado', 'fallido', 'caducado')`,
    ),
    check(
      'mensaje_contenido',
      sql`num_nonnulls(${t.contenido}, ${t.claveCifradoId}) = CASE WHEN ${t.estado} IN ('pendiente', 'enviando') THEN 2 ELSE 0 END`,
    ),
    index('mensaje_por_enviar')
      .on(t.proximoIntento)
      .where(sql`${t.estado} IN ('pendiente', 'enviando')`),
  ],
);

/** Lo que «envía» el proveedor simulado. Solo se escribe en local y ensayo, sin datos reales. */
export const smsSimulado = pgTable(
  'sms_simulado',
  {
    id: uuid().primaryKey().defaultRandom(),
    telefono: text().notNull(),
    texto: text().notNull(),
    enviadoEn: momento('enviado_en').notNull().defaultNow(),
  },
  (t) => [index('sms_simulado_telefono').on(t.telefono, t.enviadoEn)],
);
