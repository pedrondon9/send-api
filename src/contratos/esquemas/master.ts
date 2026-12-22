import { z } from 'zod';
import {
  Alerta,
  Ciudad,
  CuentaBancaria,
  EstadoOperacion,
  FechaHora,
  Id,
  MasterResumen,
  Referencia,
  Telefono,
  TipoOperacion,
  TipoOperacionCliente,
  Xaf,
  XafConSigno,
} from './comunes.js';
import { registrar, fecha } from '../registro.js';

export const AgenciaEntrada = z.strictObject({
  nombre: z.string().min(1).max(120),
  ciudad: Ciudad,
  direccion: z.string().max(200),
  horario: z.string().max(100),
  telefonoPublico: Telefono.meta({ description: 'Se muestra a los clientes' }),
  telefonoAcceso: Telefono.meta({
    description:
      'Para entrar y recuperar la cuenta. Único entre todas las cuentas. Se cambia en su propia ruta',
  }),
  titular: z.string().min(1).max(120),
});
registrar(AgenciaEntrada, 'AgenciaEntrada');

export const Reembolso = z.strictObject({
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
  creado: FechaHora,
});
registrar(Reembolso, 'Reembolso');

export const Justificante = z.strictObject({
  id: Id,
  tipo: z.enum(['image/jpeg', 'image/png', 'application/pdf']),
  tamano: z.int().min(1).meta({ description: 'Bytes' }),
  subidoEn: FechaHora,
});
registrar(Justificante, 'Justificante');

export const RecargaRecibida = z.strictObject({
  id: Id,
  importe: Xaf,
  estado: z
    .enum([
      'solicitada',
      'registrada',
      'verificada',
      'por_confirmar',
      'lista',
      'aceptada',
      'rechazada',
      'anulada',
    ])
    .meta({
      description:
        'De banco: solicitada (si la pidió el master), registrada, verificada, aceptada. De tesorería: por_confirmar (si es grande), lista, aceptada. El saldo solo sube en aceptada',
    }),
  numeroIngreso: z.string().min(3).max(60).nullable(),
  puedeAceptar: z.boolean(),
  creada: FechaHora,
  aceptada: FechaHora.nullable(),
  motivoCierre: z.string().min(4).max(300).nullable(),
  justificantes: z.array(Justificante).meta({ description: 'Los que subió el master' }),
});
registrar(RecargaRecibida, 'RecargaRecibida');

export const ResumenMaster = z.strictObject({
  master: MasterResumen,
  saldo: Xaf,
  saldoRed: Xaf.meta({ description: 'Suma de los saldos de sus puntos de venta' }),
  comisionPorRecoger: Xaf.meta({ description: 'En sus puntos de venta' }),
  comisionRecogida: Xaf.meta({ description: 'Disponible para pasar a saldo o cobrar' }),
  comisionHoy: Xaf.meta({ description: 'Generada hoy por su red' }),
  reembolsosReservados: Xaf.meta({
    description: 'Pedido y sin resolver. No está en saldo ni en comisionRecogida',
  }),
  cuentaBancaria: CuentaBancaria.nullable().meta({
    description: 'null: no puede pedir reembolsos ni cobros',
  }),
  puntos: z.int().min(0),
  puntosBloqueados: z.int().min(0),
  limitePuntos: z.int().min(0),
  recargasPorAceptar: z.int().min(0),
  alertas: z.array(Alerta).meta({ description: 'Abiertas, solo de su red' }),
  reclamacionPendiente: Xaf.meta({
    description:
      'Lo que debe a Send por reclamaciones abiertas. Si no es 0, no puede pedir reembolsos ni cobros de comisión',
  }),
  recargasDisponiblesHoy: Xaf.nullable().meta({
    description:
      'Lo que aún puede recargar hoy a sus puntos de venta con una reclamación abierta o una incidencia abierta sin cubrir. null si no tiene ninguna',
  }),
  incidenciasSinCubrir: Xaf.meta({
    description:
      'Lo que falta por apartar en sus incidencias abiertas. Si no es 0, tiene el mismo bloqueo de reembolsos y el mismo tope de recargas que con una reclamación. 0 en el master de la empresa',
  }),
});
registrar(ResumenMaster, 'ResumenMaster');

export const OperacionRed = z.strictObject({
  referencia: Referencia,
  tipo: TipoOperacionCliente,
  estado: EstadoOperacion,
  importe: Xaf,
  comision: Xaf.meta({ description: 'La que pagó el cliente' }),
  agenciaOrigen: z
    .strictObject({ id: Id, nombre: z.string().min(1).max(120) })
    .nullable()
    .meta({ description: 'null si no es de su red' }),
  agenciaPago: z
    .strictObject({ id: Id, nombre: z.string().min(1).max(120) })
    .nullable()
    .meta({ description: 'null si no es de su red' }),
  comisionRed: Xaf.meta({ description: 'La que generó para sus puntos de venta' }),
  creada: FechaHora,
  terminada: FechaHora.nullable(),
});
registrar(OperacionRed, 'OperacionRed');

export const MovimientoRed = z.strictObject({
  referencia: Referencia.nullable(),
  tipo: TipoOperacion,
  cuenta: z.enum(['saldo_master', 'comision_master', 'saldo_agencia', 'comision_agencia']),
  agencia: z
    .strictObject({ id: Id, nombre: z.string().min(1).max(120) })
    .nullable()
    .meta({ description: 'null si es de una cuenta del master' }),
  importe: XafConSigno,
  motivo: z.string().min(4).max(300).nullable(),
  fecha: FechaHora,
});
registrar(MovimientoRed, 'MovimientoRed');

export const InformeComisiones = z.strictObject({
  desde: fecha(),
  hasta: fecha(),
  agencias: z.array(
    z.strictObject({
      id: Id,
      nombre: z.string().min(1).max(120),
      generada: Xaf.meta({ description: 'En el periodo' }),
      recogida: Xaf.meta({ description: 'En el periodo' }),
      porRecoger: Xaf.meta({ description: 'Al terminar el periodo' }),
    }),
  ),
  generada: Xaf,
  recogida: Xaf,
  porRecoger: Xaf,
});
registrar(InformeComisiones, 'InformeComisiones');
