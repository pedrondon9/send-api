import { z } from 'zod';
import { Ciudad, CuentaBancaria, FechaHora, Id, Referencia, Xaf, XafConSigno } from './comunes.js';
import { registrar, fecha } from '../registro.js';

export const ReembolsoConciliacion = z.strictObject({
  id: Id,
  master: z.string().min(1).max(120),
  importe: Xaf,
  origen: z.enum(['saldo', 'comision']).meta({
    description: 'Del saldo del master o de su comisión recogida. Si no se paga, vuelve ahí',
  }),
  estado: z.enum(['pendiente', 'en_proceso', 'aprobado', 'rechazado', 'anulado']).meta({
    description:
      'en_proceso: la central lo tomó y puede haber hecho la transferencia; el master ya no puede anularlo. anulado: lo anuló el master',
  }),
  enRevision: z.boolean().meta({
    description:
      'La cuenta bancaria cambió después de pedirlo. Está bloqueado hasta que la central lo revise',
  }),
  cuentaDestino: CuentaBancaria,
  creado: FechaHora,
  tomadoPor: z.string().min(1).max(120).nullable(),
  tomadoEn: FechaHora.nullable(),
  confirmadoPor: z.string().min(1).max(120).nullable(),
  transferencia: z.string().min(3).max(60).nullable(),
  operacionBancaria: Id.nullable().meta({ description: 'null hasta aprobarlo' }),
  conciliacion: z.enum(['pendiente', 'conciliada', 'no_encontrada', 'devuelta']).nullable().meta({
    description:
      'Comprobación en el banco después de aprobarlo. null si no está aprobado. devuelta: el banco devolvió la transferencia y el importe volvió a su origen',
  }),
  resueltoPor: z
    .string()
    .min(1)
    .max(120)
    .nullable()
    .meta({ description: 'Quien lo aprobó o rechazó, o el master si lo anuló' }),
  resueltoEn: FechaHora.nullable(),
  motivoRechazo: z.string().min(4).max(300).nullable(),
});
registrar(ReembolsoConciliacion, 'ReembolsoConciliacion');

export const Informe = z.strictObject({
  desde: fecha(),
  hasta: fecha(),
  operaciones: z.int().min(0),
  importe: Xaf,
  comision: Xaf,
  reparto: z.strictObject({
    agentesEnvian: Xaf,
    agentesPagan: Xaf,
    iva: Xaf,
    send: XafConSigno,
    porRepartir: Xaf,
  }),
  ciudades: z.array(z.strictObject({ ciudad: Ciudad, operaciones: z.int().min(0), importe: Xaf })),
  canales: z.array(
    z.strictObject({
      canal: z.enum(['agencia', 'app']),
      operaciones: z.int().min(0),
      importe: Xaf,
      comision: Xaf,
    }),
  ),
});
registrar(Informe, 'Informe');

export const RegistroAuditoria = z.strictObject({
  id: Id,
  fecha: FechaHora,
  autor: z.string().nullable(),
  segundaPersona: z.string().nullable().meta({
    description: 'Quien confirmó o rechazó una acción de dos personas. null en las demás',
  }),
  accion: z.string(),
  objeto: z.string(),
  motivo: z.string().nullable(),
});
registrar(RegistroAuditoria, 'RegistroAuditoria');

export const Aprobacion = z.strictObject({
  id: Id,
  tipo: z.enum([
    'tarifa',
    'telefono_agencia',
    'telefono_usuario',
    'alta_superadmin',
    'ascenso',
    'restablecimiento',
    'cuenta_bancaria',
    'reembolso',
    'telefono_master',
    'recarga_interna',
    'reinversion',
    'aportacion_capital',
    'devolucion_capital',
    'retirada_ganancias',
    'pago_iva',
    'devolucion_comision',
    'liquidacion_master',
    'baja_master',
    'parametro',
    'transferencia_devuelta',
    'levantar_espera',
    'incidencia',
    'devolucion_fondos',
    'compensacion_reclamacion',
    'reclamacion_incobrable',
  ]),
  objeto: z.string().meta({
    description:
      'Versión de tarifa, agencia, master, persona afectada u operación. Nunca un teléfono ni un número de cuenta',
  }),
  resultado: z.enum(['aprobada', 'rechazada']),
  solicitadoPor: z.string().min(1).max(120).meta({ description: 'En un reembolso, quien lo tomó' }),
  solicitadoEn: FechaHora,
  resueltoPor: z.string().min(1).max(120),
  resueltoEn: FechaHora,
  motivo: z.string().min(4).max(300).nullable().meta({ description: 'null en un reembolso' }),
  motivoRechazo: z.string().min(4).max(300).nullable(),
});
registrar(Aprobacion, 'Aprobacion');

export const EfectivoDevuelto = z.strictObject({
  referencia: Referencia,
  devolucion: Id.nullable().meta({ description: 'null si fue una anulación de la propia agencia' }),
  tipo: z.enum(['anulacion', 'entrega']),
  prueba: z.enum(['sms', 'codigo_cobro', 'documento']),
  agencia: z.strictObject({ id: Id, nombre: z.string().min(1).max(120) }),
  agente: z.string().min(1).max(120),
  importe: Xaf,
  fecha: FechaHora,
  avisoRemitente: z.enum(['pendiente', 'enviado', 'fallido']).meta({
    description:
      'SMS con el importe y el teléfono de soporte. fallido: no se pudo enviar tras reintentarlo',
  }),
  incidencia: Id.nullable(),
});
registrar(EfectivoDevuelto, 'EfectivoDevuelto');
