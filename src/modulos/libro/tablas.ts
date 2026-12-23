import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { operacion } from '../operaciones/index.js';
import { master } from '../masters/index.js';
import { agencia } from '../agencias/index.js';

/** Cuentas de `docs/04`, por titular. */
export const CUENTAS_UNICAS = [
  'banco_respaldo',
  'tesoreria_central',
  'salidas_reservadas',
  'envios_pendientes',
  'devoluciones_pendientes',
  'por_repartir',
  'iva_por_pagar',
  'ingresos_send',
] as const;
export const CUENTAS_DE_MASTER = [
  'master',
  'comision_master',
  'reembolsos_reservados',
  'fondos_por_devolver',
] as const;
export const CUENTAS_DE_AGENCIA = ['agente', 'comision_agencia', 'incidencias_reservadas'] as const;
export const CUENTAS_DE_CLIENTE = ['cliente'] as const;

export type TipoCuentaUnica = (typeof CUENTAS_UNICAS)[number];
export type TipoCuentaDeMaster = (typeof CUENTAS_DE_MASTER)[number];
export type TipoCuentaDeAgencia = (typeof CUENTAS_DE_AGENCIA)[number];
export type TipoDeCuenta =
  TipoCuentaUnica | TipoCuentaDeMaster | TipoCuentaDeAgencia | (typeof CUENTAS_DE_CLIENTE)[number];

/** Las únicas que admiten saldo negativo. */
export const CUENTAS_CON_NEGATIVO = ['banco_respaldo', 'ingresos_send'] as const;

/**
 * Tipos de asiento y su clase. Dos asientos de una operación no comparten clase: así, un envío
 * se paga o se anula, pero no las dos cosas, y un reembolso se aprueba o se invierte. Los de
 * incidencia van por incidencia, y los de entrega, por devolución.
 */
export const CLASE_DE_ASIENTO = {
  envio_agencia: 'apertura',
  envio_app: 'apertura',
  pago_envio_agencia: 'cierre',
  pago_envio_app: 'cierre',
  anulacion_envio_agente: 'cierre',
  anulacion_envio_central: 'cierre',
  anulacion_envio_app: 'cierre',
  devolver_comision_agencia: 'devolver_comision',
  devolver_comision_app: 'devolver_comision',
  recarga_monedero: 'apertura',
  retiro_reserva: 'apertura',
  retiro_pago: 'cierre',
  entrega_devolucion: 'entrega',
  incidencia_abrir: 'abrir',
  incidencia_completar: 'completar',
  incidencia_a_favor_de_quien_reclama: 'resolver',
  incidencia_a_favor_de_la_agencia: 'resolver',
  recarga_master_banco: 'apertura',
  recarga_tesoreria: 'apertura',
  recarga_agente: 'apertura',
  retirada_agente: 'apertura',
  recogida_comision: 'apertura',
  comision_a_saldo: 'apertura',
  reembolso_peticion: 'apertura',
  reembolso_aprobacion: 'cierre',
  transferencia_devuelta: 'devuelta',
  compensacion_reclamacion: 'apertura',
  reinversion: 'apertura',
  aportacion_capital: 'apertura',
  salida_central_peticion: 'apertura',
  salida_central_transferencia: 'cierre',
  inverso: 'inversa',
} as const;

export type TipoDeAsiento = keyof typeof CLASE_DE_ASIENTO;
export type ClaseDeAsiento = (typeof CLASE_DE_ASIENTO)[TipoDeAsiento] | 'anulacion';

/** Los que tienen un «inverso exacto» en `docs/04`, y la clase que toma su inverso. */
export const INVERTIBLES = {
  retiro_reserva: 'cierre',
  reembolso_peticion: 'cierre',
  salida_central_peticion: 'cierre',
  recarga_master_banco: 'anulacion',
  recarga_tesoreria: 'anulacion',
} as const satisfies Partial<Record<TipoDeAsiento, ClaseDeAsiento>>;

const enLista = (valores: readonly string[]) => sql.raw(valores.map((v) => `'${v}'`).join(', '));

export const cuenta = pgTable(
  'cuenta',
  {
    id: uuid().primaryKey().defaultRandom(),
    tipo: text().$type<TipoDeCuenta>().notNull(),
    masterId: uuid('master_id').references(() => master.id),
    agenciaId: uuid('agencia_id').references(() => agencia.id),
    // Sin clave foránea hasta la fase 06, que crea `cliente`
    clienteId: uuid('cliente_id'),
    saldo: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    version: bigint({ mode: 'bigint' })
      .notNull()
      .default(sql`0`),
    creadaEn: timestamp('creada_en', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      'cuenta_titular',
      sql`CASE
        WHEN ${t.tipo} IN (${enLista(CUENTAS_UNICAS)})
          THEN num_nonnulls(${t.masterId}, ${t.agenciaId}, ${t.clienteId}) = 0
        WHEN ${t.tipo} IN (${enLista(CUENTAS_DE_MASTER)})
          THEN ${t.masterId} IS NOT NULL AND num_nonnulls(${t.agenciaId}, ${t.clienteId}) = 0
        WHEN ${t.tipo} IN (${enLista(CUENTAS_DE_AGENCIA)})
          THEN ${t.agenciaId} IS NOT NULL AND num_nonnulls(${t.masterId}, ${t.clienteId}) = 0
        WHEN ${t.tipo} IN (${enLista(CUENTAS_DE_CLIENTE)})
          THEN ${t.clienteId} IS NOT NULL AND num_nonnulls(${t.masterId}, ${t.agenciaId}) = 0
        ELSE false
      END`,
    ),
    check(
      'cuenta_saldo_no_negativo',
      sql`${t.saldo} >= 0 OR ${t.tipo} IN (${enLista(CUENTAS_CON_NEGATIVO)})`,
    ),
    check('cuenta_version', sql`${t.version} >= 0`),
    unique('cuenta_una_por_titular')
      .on(t.tipo, t.masterId, t.agenciaId, t.clienteId)
      .nullsNotDistinct(),
    index('cuenta_master').on(t.masterId),
    index('cuenta_agencia').on(t.agenciaId),
  ],
);

export const asiento = pgTable(
  'asiento',
  {
    id: uuid().primaryKey().defaultRandom(),
    operacionId: uuid('operacion_id')
      .notNull()
      .references(() => operacion.id),
    tipo: text().$type<TipoDeAsiento>().notNull(),
    clase: text().$type<ClaseDeAsiento>().notNull(),
    // Sin clave foránea hasta que sus fases creen `devolucion_efectivo` e `incidencia`
    devolucionId: uuid('devolucion_id'),
    incidenciaId: uuid('incidencia_id'),
    asientoInversoDe: uuid('asiento_inverso_de').references((): AnyPgColumn => asiento.id),
    creadoEn: timestamp('creado_en', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('asiento_tipo', sql`${t.tipo} IN (${enLista(Object.keys(CLASE_DE_ASIENTO))})`),
    check('asiento_inverso', sql`(${t.tipo} = 'inverso') = (${t.asientoInversoDe} IS NOT NULL)`),
    check(
      'asiento_entrega',
      sql`(${t.tipo} = 'entrega_devolucion') = (${t.devolucionId} IS NOT NULL)`,
    ),
    check(
      'asiento_incidencia',
      sql`(${t.tipo} LIKE 'incidencia\\_%') = (${t.incidenciaId} IS NOT NULL)`,
    ),
    uniqueIndex('asiento_una_clase_por_operacion')
      .on(t.operacionId, t.clase)
      .where(sql`${t.devolucionId} IS NULL AND ${t.incidenciaId} IS NULL`),
    uniqueIndex('asiento_una_entrega_por_devolucion').on(t.devolucionId, t.clase),
    uniqueIndex('asiento_un_paso_por_incidencia').on(t.incidenciaId, t.clase),
    uniqueIndex('asiento_un_inverso').on(t.asientoInversoDe),
    index('asiento_operacion').on(t.operacionId),
  ],
);

export const movimiento = pgTable(
  'movimiento',
  {
    id: uuid().primaryKey().defaultRandom(),
    asientoId: uuid('asiento_id')
      .notNull()
      .references(() => asiento.id),
    cuentaId: uuid('cuenta_id')
      .notNull()
      .references(() => cuenta.id),
    importe: bigint({ mode: 'bigint' }).notNull(),
  },
  (t) => [
    check('movimiento_importe', sql`${t.importe} <> 0`),
    unique('movimiento_una_cuenta_por_asiento').on(t.asientoId, t.cuentaId),
    index('movimiento_cuenta').on(t.cuentaId),
  ],
);
