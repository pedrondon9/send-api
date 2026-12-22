import { z } from 'zod';
import {
  CuentaBancaria,
  FechaHora,
  Id,
  JustificanteCentral,
  MasterResumen,
  Xaf,
  XafConSigno,
  camposDeConfirmacion,
} from './comunes.js';
import { registrar, fecha } from '../registro.js';

export const Tesoreria = z.strictObject({
  tesoreriaCentral: Xaf,
  ingresosSend: XafConSigno,
  ivaPorPagar: Xaf,
  salidasReservadas: Xaf.meta({
    description: 'Retiradas, pagos de IVA y devoluciones pedidas y aún sin transferir',
  }),
  fondosPorDevolver: Xaf.meta({
    description:
      'Dinero de masters de baja, devuelto por el banco. No es de Send: solo vuelve a su titular o compensa una reclamación contra él',
  }),
});
registrar(Tesoreria, 'Tesoreria');

export const AnulacionRecarga = z.strictObject({
  id: Id,
  recarga: Id,
  master: MasterResumen,
  importe: Xaf,
  origen: z.enum(['banco', 'tesoreria']),
  aceptada: z.boolean().meta({
    description:
      'true si el master ya la había aceptado: al confirmarla se revierte su asiento (master −importe, y banco_respaldo o la tesorería +importe). Si el master ya no tiene ese saldo, confirmar responde SALDO_INSUFICIENTE, no mueve nada y crea una alerta',
  }),
  motivo: z.string().min(4).max(300),
  estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']),
  solicitadoPor: z.string().min(1).max(120),
  solicitadoEn: FechaHora,
  confirmadoPor: z.string().min(1).max(120).nullable(),
  rechazadoPor: z.string().min(1).max(120).nullable(),
  motivoRechazo: z.string().min(4).max(300).nullable(),
  caducaEn: FechaHora.nullable().meta({
    description: 'Plazo para confirmarla. null si no está pendiente',
  }),
  ...camposDeConfirmacion,
});
registrar(AnulacionRecarga, 'AnulacionRecarga');

export const UsoCuentaSend = z.enum(['ganancias', 'iva', 'capital']).meta({
  description:
    'Salidas que puede recibir: retiradas de ganancias, pagos de IVA o devoluciones de capital. Hay una vigente por uso',
});
registrar(UsoCuentaSend, 'UsoCuentaSend');

export const CuentaDestinoSend = z.strictObject({
  id: Id,
  uso: UsoCuentaSend,
  banco: z.string().min(2).max(80),
  titular: z.string().min(1).max(120),
  ultimos4: z
    .string()
    .regex(/^[A-Z0-9]{4}$/)
    .meta({ description: 'Últimos 4 caracteres del número' }),
  numero: z
    .string()
    .regex(/^[A-Z0-9]{8,34}$/)
    .nullable()
    .meta({
      description:
        'Completo solo en una salida, para quien puede confirmarla, quien la confirmó y debe transferirla, y quien puede conciliarla. null en los demás casos y en la lista de cuentas',
    }),
  vigente: z.boolean().meta({
    description:
      'Una salida pedida hacia una cuenta que deja de estar vigente no se puede confirmar: se rechaza y se pide otra',
  }),
  registradaEn: FechaHora,
});
registrar(CuentaDestinoSend, 'CuentaDestinoSend');

export const CambioCuentaDestino = z.strictObject({
  id: Id,
  uso: UsoCuentaSend,
  cuentaAnterior: CuentaBancaria.nullable().meta({
    description: 'null si es la primera de su uso',
  }),
  cuentaNueva: CuentaBancaria,
  motivo: z.string().min(4).max(300),
  estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']),
  solicitadoPor: z.string().min(1).max(120),
  solicitadoEn: FechaHora,
  confirmadoPor: z.string().min(1).max(120).nullable(),
  rechazadoPor: z.string().min(1).max(120).nullable(),
  motivoRechazo: z.string().min(4).max(300).nullable(),
  caducaEn: FechaHora.nullable().meta({
    description: 'Plazo para confirmarlo. null si no está pendiente',
  }),
  ...camposDeConfirmacion,
});
registrar(CambioCuentaDestino, 'CambioCuentaDestino');

export const MovimientoCentral = z.strictObject({
  id: Id,
  tipo: z.enum([
    'reinversion',
    'aportacion_capital',
    'devolucion_capital',
    'retirada_ganancias',
    'pago_iva',
  ]),
  importe: Xaf,
  estado: z
    .enum([
      'por_confirmar',
      'por_verificar',
      'por_transferir',
      'completado',
      'rechazado',
      'caducado',
    ])
    .meta({
      description:
        'por_verificar: aportación confirmada, pendiente del banco. por_transferir: salida confirmada, ya se puede transferir. Una salida completada aún debe conciliarse: ver operacionBancaria',
    }),
  motivo: z.string().min(4).max(300),
  numero: z
    .string()
    .min(3)
    .max(60)
    .nullable()
    .meta({ description: 'De ingreso o de transferencia' }),
  solicitadoPor: z.string().min(1).max(120),
  solicitadoEn: FechaHora,
  confirmadoPor: z.string().min(1).max(120).nullable(),
  confirmadoEn: FechaHora.nullable(),
  cuentaDestino: CuentaDestinoSend.nullable().meta({
    description:
      'En una salida, la cuenta elegida al pedirla, del uso que le toca. null en una reinversión o una aportación',
  }),
  puedeTransferir: z
    .boolean()
    .meta({ description: 'true si está por_transferir y lo confirmó quien pregunta' }),
  rechazadoPor: z.string().min(1).max(120).nullable(),
  motivoRechazo: z.string().min(4).max(300).nullable(),
  operacionBancaria: Id.nullable().meta({
    description: 'null en una reinversión, o si aún no pasó por el banco',
  }),
  caducaEn: FechaHora.nullable().meta({
    description: 'Plazo para confirmarlo. null si no está por_confirmar',
  }),
  ...camposDeConfirmacion,
});
registrar(MovimientoCentral, 'MovimientoCentral');

export const TransferenciaDevuelta = z.strictObject({
  id: Id,
  operacionBancaria: Id.meta({ description: 'La salida que el banco devolvió' }),
  tipo: z.enum([
    'reembolso_master',
    'comision_efectivo',
    'retirada_ganancias',
    'pago_iva',
    'devolucion_capital',
    'devolucion_fondos',
  ]),
  master: MasterResumen.nullable(),
  importe: Xaf.meta({ description: 'El mismo de la salida' }),
  numero: z.string().min(3).max(60).meta({ description: 'Del abono en el extracto' }),
  fechaValor: fecha(),
  justificantes: z.array(JustificanteCentral),
  motivo: z.string().min(4).max(300),
  estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']),
  solicitadoPor: z.string().min(1).max(120),
  solicitadoEn: FechaHora,
  confirmadoPor: z.string().min(1).max(120).nullable(),
  rechazadoPor: z.string().min(1).max(120).nullable(),
  motivoRechazo: z.string().min(4).max(300).nullable(),
  caducaEn: FechaHora.nullable().meta({
    description: 'Plazo para confirmarlo. null si no está pendiente',
  }),
  aFondosPorDevolver: z.boolean().meta({
    description: 'true: el master está de baja y el importe queda apartado en fondos_por_devolver',
  }),
  ...camposDeConfirmacion,
});
registrar(TransferenciaDevuelta, 'TransferenciaDevuelta');
