import { z } from 'zod';
import {
  Ciudad,
  EstadoOperacion,
  FechaHora,
  Id,
  Referencia,
  Telefono,
  TipoOperacion,
  Xaf,
  XafConSigno,
  camposDeConfirmacion,
} from './comunes.js';
import { registrar, fecha } from '../registro.js';

export const ResumenAdmin = z.strictObject({
  operacionesHoy: z.int().min(0),
  operacionesAyer: z.int().min(0),
  importeHoy: Xaf,
  importeAyer: Xaf,
  agentesEnLinea: z.int().min(0),
  agentesTotal: z.int().min(0),
  alertasAbiertas: z.int().min(0),
});
registrar(ResumenAdmin, 'ResumenAdmin');

export const PuntoActividad = z.strictObject({
  dia: fecha(),
  envios: z.int().min(0),
  cobros: z.int().min(0),
  importe: Xaf,
});
registrar(PuntoActividad, 'PuntoActividad');

export const OperacionAdmin = z.strictObject({
  referencia: Referencia,
  tipo: TipoOperacion,
  estado: EstadoOperacion,
  importe: Xaf,
  comision: Xaf,
  remitente: z.string().min(1).max(120).nullable(),
  destinatario: z.string().min(1).max(120).nullable(),
  agenciaOrigen: z.string().min(1).max(120).nullable(),
  agenciaPago: z.string().min(1).max(120).nullable(),
  ciudad: Ciudad.nullable(),
  creada: FechaHora,
  terminada: FechaHora.nullable(),
  retencion: z
    .strictObject({
      motivo: z.string().min(4).max(300),
      desde: FechaHora,
      por: z.string().min(1).max(120),
    })
    .nullable()
    .meta({ description: 'null si no está retenido. Un envío retenido no se puede cobrar' }),
});
registrar(OperacionAdmin, 'OperacionAdmin');

export const OperacionAdminDetalle = OperacionAdmin.extend({
  versionTarifa: z.int().min(0),
  historia: z.array(
    z.strictObject({ fecha: FechaHora, hecho: z.string(), autor: z.string().nullable() }),
  ),
  asientos: z.array(
    z.strictObject({
      id: Id,
      tipo: z.string(),
      fecha: FechaHora,
      movimientos: z.array(
        z.strictObject({
          cuenta: z.string(),
          titular: z.string().nullable(),
          importe: XafConSigno,
        }),
      ),
    }),
  ),
  puedeAnular: z.boolean().meta({
    description:
      'Siempre false en recargas, reembolsos y movimientos de la central: tienen sus propias rutas',
  }),
  comisionDevuelta: z.boolean().nullable().meta({ description: 'null si no es un envío anulado' }),
});
registrar(OperacionAdminDetalle, 'OperacionAdminDetalle');

export const ClienteAdmin = z.strictObject({
  id: Id,
  nombre: z.string().min(1).max(120),
  telefono: Telefono,
  saldo: Xaf,
  verificado: z.boolean(),
  bloqueado: z.boolean(),
  creado: FechaHora,
});
registrar(ClienteAdmin, 'ClienteAdmin');

export const DevolucionComision = z.strictObject({
  id: Id,
  referencia: Referencia,
  importe: Xaf.meta({ description: 'Importe del envío' }),
  comision: Xaf.meta({ description: 'Comisión que se devolvería' }),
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
  yaAnulado: z
    .boolean()
    .meta({ description: 'true: el envío ya estaba anulado y solo se devuelve la comisión' }),
  faltaCubierta: Xaf.nullable().meta({
    description:
      'Lo que puso Send porque la red de quien envió no llegaba a su parte. null hasta confirmarse',
  }),
  agenciaDevolucion: Id.nullable().meta({
    description: 'La que entregará el efectivo. null en un envío de la app',
  }),
  ...camposDeConfirmacion,
});
registrar(DevolucionComision, 'DevolucionComision');

export const EsperaAdmin = z.strictObject({
  id: Id,
  tipo: z.enum(['cliente', 'agente', 'master']),
  titular: z.string().min(1).max(120),
  causa: z.enum(['contrasena', 'pin', 'telefono']),
  desde: FechaHora,
  hasta: FechaHora,
  estado: z.enum(['activa', 'terminada', 'levantada']),
  topeEnvios: Xaf.nullable(),
  usado: Xaf.nullable(),
  levantamiento: z
    .strictObject({
      motivo: z.string().min(4).max(300),
      estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']),
      solicitadoPor: z.string().min(1).max(120),
      solicitadoEn: FechaHora,
      confirmadoPor: z.string().min(1).max(120).nullable(),
      rechazadoPor: z.string().min(1).max(120).nullable(),
      motivoRechazo: z.string().min(4).max(300).nullable(),
    })
    .nullable()
    .meta({ description: 'Última petición para terminarla antes de tiempo' }),
  ...camposDeConfirmacion,
});
registrar(EsperaAdmin, 'EsperaAdmin');

export const DevolucionAdmin = z.strictObject({
  id: Id,
  referencia: Referencia,
  origen: z.enum(['anulacion', 'devolver_comision', 'incidencia']),
  remitente: z
    .string()
    .min(1)
    .max(120)
    .meta({ description: 'El del envío. Quién recibe el dinero lo dice beneficiario' }),
  importe: Xaf.meta({ description: 'Apartado en devoluciones_pendientes hasta la entrega' }),
  agenciaOrigen: z.strictObject({ id: Id, nombre: z.string().min(1).max(120) }),
  agenciaEntrega: z
    .strictObject({ id: Id, nombre: z.string().min(1).max(120) })
    .meta({ description: 'La que debe entregar el efectivo y recibirá el importe en su saldo' }),
  agenciaOperativa: z.boolean().meta({
    description: 'false: la agencia que debe entregar está bloqueada o de baja. Asigna otra',
  }),
  autorizada: z
    .boolean()
    .meta({ description: 'Se puede entregar sin código SMS por encima del tope' }),
  estado: z.enum(['pendiente', 'entregada']),
  creada: FechaHora,
  entregada: FechaHora.nullable(),
  beneficiario: z.enum(['remitente', 'destinatario']).meta({
    description: 'A quién se entrega. destinatario: solo si viene de la incidencia de un cobro',
  }),
});
registrar(DevolucionAdmin, 'DevolucionAdmin');

export const Incidencia = z.strictObject({
  id: Id,
  reabre: Id.nullable().meta({
    description: 'La incidencia que esta reabre. null si es la primera',
  }),
  reapertura: Id.nullable().meta({ description: 'La que la reabrió. Solo puede haber una' }),
  reabribleHasta: FechaHora.nullable().meta({
    description:
      'Hasta cuándo puede pedirse que se reabra. null si no se puede: no se resolvió a favor de la agencia, ya se reabrió o es una reapertura',
  }),
  referencia: Referencia,
  devolucion: Id.nullable().meta({
    description: 'La devolución reclamada. Solo en una de tipo entrega; null en las demás',
  }),
  agencia: z.strictObject({ id: Id, nombre: z.string().min(1).max(120) }).meta({
    description: 'La reclamada: la que anuló, la que entregó o, en un cobro, la que pagó',
  }),
  importe: Xaf.meta({
    description:
      'Lo que quien reclama dice que no recibió: el importe del envío o, en una de tipo entrega, el de esa devolución',
  }),
  apartado: Xaf.meta({
    description:
      'Retirado de la agencia y de su master mientras se resuelve. Puede ser menor que el importe si no tenían bastante',
  }),
  motivo: z.string().min(4).max(300),
  estado: z
    .enum(['abierta', 'a_favor_remitente', 'a_favor_agencia', 'a_favor_destinatario'])
    .meta({ description: 'a_favor_destinatario: solo en una de tipo cobro' }),
  abiertaPor: z.string().min(1).max(120),
  abiertaEn: FechaHora,
  resueltaPor: z.string().min(1).max(120).nullable(),
  resueltaEn: FechaHora.nullable(),
  resolucion: z.string().min(4).max(300).nullable(),
  nuevaDevolucion: Id.nullable().meta({
    description:
      'La que entrega el dinero al remitente, o al destinatario en un cobro, si se resolvió a su favor',
  }),
  pagos: z
    .strictObject({
      agencia: Xaf.meta({ description: 'Del saldo de la agencia' }),
      comision: Xaf.meta({
        description: 'De la comisión del master, por recoger en esa agencia o ya recogida',
      }),
      saldoMaster: Xaf.meta({ description: 'Del saldo del master' }),
      send: Xaf.meta({
        description: 'Adelantado por Send al resolverla a favor de quien reclama. 0 hasta entonces',
      }),
    })
    .meta({
      description: 'De dónde sale el dinero, en este orden. Los tres primeros suman apartado',
    }),
  reclamacion: Id.nullable().meta({
    description:
      'Reclamación contra el master por lo que adelantó Send. null si no adelantó nada, o si el master es el de la empresa: entonces pagos.send es una pérdida',
  }),
  tipo: z.enum(['anulacion', 'entrega', 'cobro']).meta({
    description:
      'anulacion: el remitente no recibió el efectivo al anular la agencia. entrega: no se entregó una devolución. cobro: el envío figura pagado y el destinatario dice que no lo cobró',
  }),
  documentoPago: z
    .strictObject({ tipo: z.enum(['dip', 'pasaporte', 'residencia']), ultimos4: z.string().max(4) })
    .nullable()
    .meta({
      description:
        'El que registró la agencia al pagar, para compararlo con el de quien reclama. null si no es de un cobro',
    }),
  pagadaEn: FechaHora.nullable().meta({
    description: 'Cuándo se pagó el envío. null si no es de un cobro',
  }),
  ...camposDeConfirmacion,
});
registrar(Incidencia, 'Incidencia');
