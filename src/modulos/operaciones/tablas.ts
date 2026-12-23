import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Los tipos de `TipoOperacion` del contrato. */
export const TIPOS_DE_OPERACION = [
  'envio_agencia',
  'envio_app',
  'recarga_monedero',
  'retiro_monedero',
  'recarga_master',
  'recarga_interna',
  'recarga_agente',
  'retirada_agente',
  'recogida_comision',
  'comision_a_saldo',
  'reembolso_master',
  'comision_efectivo',
  'reinversion',
  'aportacion_capital',
  'devolucion_capital',
  'retirada_ganancias',
  'pago_iva',
  'devolucion_fondos',
  'compensacion_reclamacion',
] as const;

export type TipoDeOperacion = (typeof TIPOS_DE_OPERACION)[number];

const lista = sql.raw(TIPOS_DE_OPERACION.map((t) => `'${t}'`).join(', '));

/**
 * Mínima en la fase 04: cada asiento pertenece a una operación. La fase 07 añade referencia,
 * estado, importes, tarifa y lo demás de `docs/04`.
 */
export const operacion = pgTable(
  'operacion',
  {
    id: uuid().primaryKey().defaultRandom(),
    tipo: text().$type<TipoDeOperacion>().notNull(),
    creadaEn: timestamp('creada_en', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('operacion_tipo', sql`${t.tipo} IN (${lista})`)],
);
