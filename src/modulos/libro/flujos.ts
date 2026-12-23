import type { TipoDeAsiento, TipoDeCuenta } from './tablas.js';

/** Un tipo de asiento, o el inverso de uno: `inverso:retiro_reserva`. */
export type Flujo = Exclude<TipoDeAsiento, 'inverso'> | `inverso:${TipoDeAsiento}`;

const PAGOS = ['pago_envio_agencia', 'pago_envio_app'] as const;
const ANULACIONES = [
  'anulacion_envio_agente',
  'anulacion_envio_central',
  'anulacion_envio_app',
] as const;
const APARTAR = ['incidencia_abrir', 'incidencia_completar'] as const;

/**
 * En qué asientos puede subir o bajar cada cuenta: la tabla de asientos de docs/04, leída por
 * cuentas. `libro:verificar` señala cualquier movimiento fuera de ella. Así se vigilan, entre
 * otros, F26 (comision_agencia), F27 (tesoreria_central y el dinero nuevo desde banco_respaldo)
 * y los invariantes 8, 10, 11, 13 y 15 en lo que no depende de tablas futuras.
 */
export const FLUJOS: Readonly<
  Record<TipoDeCuenta, { readonly sube: readonly Flujo[]; readonly baja: readonly Flujo[] }>
> = {
  banco_respaldo: {
    sube: ['reembolso_aprobacion', 'salida_central_transferencia', 'inverso:recarga_master_banco'],
    baja: ['recarga_master_banco', 'aportacion_capital', 'transferencia_devuelta'],
  },
  tesoreria_central: {
    sube: [
      'reinversion',
      'aportacion_capital',
      'inverso:recarga_tesoreria',
      'inverso:salida_central_peticion',
      'transferencia_devuelta',
    ],
    baja: ['recarga_tesoreria', 'salida_central_peticion'],
  },
  salidas_reservadas: {
    sube: ['salida_central_peticion'],
    baja: ['salida_central_transferencia', 'inverso:salida_central_peticion'],
  },
  envios_pendientes: {
    sube: ['envio_agencia', 'envio_app', 'retiro_reserva'],
    baja: [...PAGOS, ...ANULACIONES, 'retiro_pago', 'inverso:retiro_reserva'],
  },
  devoluciones_pendientes: {
    sube: [
      'anulacion_envio_central',
      'devolver_comision_agencia',
      'incidencia_a_favor_de_quien_reclama',
    ],
    baja: ['entrega_devolucion'],
  },
  por_repartir: {
    sube: ['envio_agencia', 'envio_app', 'retiro_reserva'],
    baja: [...PAGOS, ...ANULACIONES, 'retiro_pago', 'inverso:retiro_reserva'],
  },
  iva_por_pagar: {
    sube: [
      ...PAGOS,
      ...ANULACIONES,
      'recarga_monedero',
      'retiro_pago',
      'inverso:salida_central_peticion',
      'transferencia_devuelta',
    ],
    baja: ['salida_central_peticion'],
  },
  ingresos_send: {
    sube: [
      ...PAGOS,
      ...ANULACIONES,
      'recarga_monedero',
      'retiro_pago',
      'compensacion_reclamacion',
      'inverso:salida_central_peticion',
      'transferencia_devuelta',
    ],
    baja: [
      'devolver_comision_agencia',
      'devolver_comision_app',
      'incidencia_a_favor_de_quien_reclama',
      'reinversion',
      'salida_central_peticion',
    ],
  },
  master: {
    sube: [
      'recarga_master_banco',
      'recarga_tesoreria',
      'retirada_agente',
      'comision_a_saldo',
      'incidencia_a_favor_de_la_agencia',
      'inverso:reembolso_peticion',
      'transferencia_devuelta',
    ],
    baja: [
      'recarga_agente',
      'devolver_comision_agencia',
      ...APARTAR,
      'reembolso_peticion',
      'compensacion_reclamacion',
      'inverso:recarga_master_banco',
      'inverso:recarga_tesoreria',
    ],
  },
  comision_master: {
    sube: [
      'recogida_comision',
      'incidencia_a_favor_de_la_agencia',
      'inverso:reembolso_peticion',
      'transferencia_devuelta',
    ],
    baja: [
      'comision_a_saldo',
      'devolver_comision_agencia',
      ...APARTAR,
      'reembolso_peticion',
      'compensacion_reclamacion',
    ],
  },
  reembolsos_reservados: {
    sube: ['reembolso_peticion'],
    baja: ['reembolso_aprobacion', 'inverso:reembolso_peticion'],
  },
  fondos_por_devolver: {
    sube: ['transferencia_devuelta', 'inverso:salida_central_peticion'],
    baja: ['salida_central_peticion', 'compensacion_reclamacion'],
  },
  agente: {
    sube: [
      ...PAGOS,
      'retiro_pago',
      'anulacion_envio_agente',
      'entrega_devolucion',
      'recarga_agente',
      'incidencia_a_favor_de_la_agencia',
    ],
    baja: [
      'envio_agencia',
      'recarga_monedero',
      'retirada_agente',
      ...APARTAR,
      'compensacion_reclamacion',
    ],
  },
  comision_agencia: {
    sube: [
      'envio_agencia',
      ...PAGOS,
      'recarga_monedero',
      'retiro_pago',
      'incidencia_a_favor_de_la_agencia',
    ],
    baja: [
      'recogida_comision',
      'devolver_comision_agencia',
      ...APARTAR,
      'compensacion_reclamacion',
    ],
  },
  incidencias_reservadas: {
    sube: [...APARTAR],
    baja: ['incidencia_a_favor_de_quien_reclama', 'incidencia_a_favor_de_la_agencia'],
  },
  cliente: {
    sube: [
      'recarga_monedero',
      'anulacion_envio_app',
      'devolver_comision_app',
      'inverso:retiro_reserva',
    ],
    baja: ['envio_app', 'retiro_reserva'],
  },
};

/** El invariante de docs/04 que vigila cada cuenta, si lo hay. */
export const INVARIANTE_DE_CUENTA: ReadonlyMap<string, number> = new Map([
  ['comision_agencia', 8],
  ['banco_respaldo', 10],
  ['tesoreria_central', 11],
  ['devoluciones_pendientes', 13],
  ['fondos_por_devolver', 15],
]);

/** De qué cuenta sale el dinero de cada operación que acaba en una transferencia (docs/04). */
export const ORIGEN_DE_SALIDA: ReadonlyMap<string, TipoDeCuenta> = new Map<string, TipoDeCuenta>([
  ['reembolso_master', 'master'],
  ['comision_efectivo', 'comision_master'],
  ['retirada_ganancias', 'ingresos_send'],
  ['pago_iva', 'iva_por_pagar'],
  ['devolucion_capital', 'tesoreria_central'],
  ['devolucion_fondos', 'fondos_por_devolver'],
]);

/** Asientos cuyas cuentas de master y agencia son todas de una misma red. */
export const DE_UNA_RED: readonly TipoDeAsiento[] = [
  'recarga_agente',
  'retirada_agente',
  'recogida_comision',
  'comision_a_saldo',
  'reembolso_peticion',
  'devolver_comision_agencia',
  'incidencia_abrir',
  'incidencia_completar',
  'incidencia_a_favor_de_la_agencia',
  'compensacion_reclamacion',
];
