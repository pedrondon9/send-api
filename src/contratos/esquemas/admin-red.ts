import { z } from 'zod';
import {
  Bloqueo,
  CuentaBancaria,
  CuentaDestino,
  EstadoCuenta,
  FechaHora,
  Id,
  MasterResumen,
  ReclamacionMaster,
  Telefono,
  TipoMaster,
  Xaf,
  camposDeConfirmacion,
} from './comunes.js';
import { registrar } from '../registro.js';

export const CambioCuentaBancaria = z.strictObject({
  id: Id,
  master: Id,
  nombre: z.string().min(1).max(120),
  cuentaAnterior: CuentaBancaria.nullable().meta({ description: 'null si es la primera' }),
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
registrar(CambioCuentaBancaria, 'CambioCuentaBancaria');

export const Master = z.strictObject({
  id: Id,
  nombre: z.string().min(1).max(120),
  titular: z.string().min(1).max(120),
  telefonoAcceso: Telefono,
  tipo: TipoMaster,
  empresa: z.boolean().meta({
    description:
      'El master de la empresa, de tipo interno. Único; lo crea el comando del servidor y es el único que recibe saldo de la tesorería. No se puede dar de baja',
  }),
  limitePuntos: z.int().min(0),
  puntos: z.int().min(0),
  activo: z.boolean().meta({ description: 'false en liquidación o de baja' }),
  estadoCuenta: EstadoCuenta,
  bloqueo: Bloqueo.nullable().meta({
    description: 'Si es de la central, toda su red está detenida. null si no está bloqueado',
  }),
  invitacionCaducaEn: FechaHora.nullable().meta({
    description: 'null si no hay un enlace vigente',
  }),
  pinBloqueado: z.boolean(),
  saldo: Xaf,
  saldoRed: Xaf.meta({ description: 'Suma de los saldos de sus puntos de venta' }),
  comisionPorRecoger: Xaf.meta({ description: 'En sus puntos de venta' }),
  comisionRecogida: Xaf.meta({ description: 'Ya recogida y aún no pasada a saldo ni cobrada' }),
  reembolsosReservados: Xaf.meta({
    description:
      'Reembolsos y cobros de comisión sin resolver. No está en saldo ni en comisionRecogida',
  }),
  cuentaBancaria: CuentaBancaria.nullable().meta({
    description: 'Única cuenta a la que se le paga. null si no tiene',
  }),
});
registrar(Master, 'Master');

export const MasterEntrada = z.strictObject({
  nombre: z.string().min(1).max(120),
  titular: z.string().min(1).max(120),
  telefonoAcceso: Telefono,
  limitePuntos: z.int().min(0),
});
registrar(MasterEntrada, 'MasterEntrada');

export const BajaMaster = z.strictObject({
  id: Id,
  tipo: z
    .enum(['liquidacion', 'baja'])
    .meta({ description: 'liquidacion: empieza el proceso. baja: lo cierra' }),
  master: MasterResumen,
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
registrar(BajaMaster, 'BajaMaster');

export const Liquidacion = z.strictObject({
  master: Master,
  enviosPendientes: z.int().min(0).meta({
    description:
      'De su red, sin cobrar. Impiden la baja definitiva. Se siguen cobrando en otras agencias, y la central puede anularlos con una agencia del master de la empresa',
  }),
  recargasPendientes: z.int().min(0).meta({ description: 'De la central al master, sin cerrar' }),
  reembolsosPendientes: z.int().min(0).meta({ description: 'Sin resolver' }),
  devolucionesPendientes: z.int().min(0).meta({
    description:
      'Que debe entregar una agencia de su red. Impiden empezar la liquidación y la baja. Si la agencia no está operativa, se asignan a una del master de la empresa',
  }),
  incidenciasAbiertas: z.int().min(0).meta({ description: 'De sus agencias. Impiden la baja' }),
  salidasSinConciliar: z.int().min(0).meta({
    description:
      'Transferencias a este master por verificar o no encontradas, o con una devolución del banco sin resolver. Impiden la baja',
  }),
  puedeReembolsar: z.boolean().meta({
    description:
      'Todo está concentrado en su saldo, tiene cuenta bancaria, ninguna reclamación abierta y ninguna incidencia sin cubrir',
  }),
  puedeDarDeBaja: z.boolean().meta({
    description:
      'Todas sus cuentas y las de su red están a cero, sin envíos, devoluciones, incidencias, recargas ni reembolsos pendientes, y con sus salidas bancarias conciliadas',
  }),
  reclamacionPendiente: Xaf.meta({
    description:
      'Lo que debe a Send por reclamaciones abiertas. Si no es 0, no se puede pedir el reembolso: antes se compensa o se declara incobrable',
  }),
  incidenciasSinCubrir: Xaf.meta({
    description:
      'Lo que falta por apartar en sus incidencias abiertas. Si no es 0, tiene el mismo bloqueo de reembolsos y el mismo tope de recargas que con una reclamación. 0 en el master de la empresa',
  }),
});
registrar(Liquidacion, 'Liquidacion');

export const FondosPorDevolver = z.strictObject({
  master: MasterResumen,
  titular: z
    .string()
    .min(1)
    .max(120)
    .meta({ description: 'La cuenta bancaria nueva debe estar a su nombre' }),
  saldo: Xaf.meta({ description: 'Sin contar lo apartado en una salida' }),
  cuentaNueva: CuentaBancaria.nullable().meta({
    description: 'Registrada después de la devolución del banco. null: hay que registrarla antes',
  }),
  salida: Id.nullable().meta({ description: 'La que está sin terminar' }),
});
registrar(FondosPorDevolver, 'FondosPorDevolver');

export const SalidaFondos = z.strictObject({
  id: Id,
  master: MasterResumen,
  importe: Xaf,
  cuentaDestino: CuentaDestino.meta({
    description:
      'Número completo solo para quien puede confirmarla, para quien la confirmó mientras está por_transferir, y para quien puede conciliarla',
  }),
  estado: z.enum(['por_confirmar', 'por_transferir', 'completado', 'rechazado', 'caducado']).meta({
    description:
      'por_transferir: confirmada, ya se puede transferir. completado: transferida; su conciliación está en operacionBancaria',
  }),
  motivo: z.string().min(4).max(300),
  numero: z.string().min(3).max(60).nullable().meta({ description: 'De la transferencia' }),
  solicitadoPor: z.string().min(1).max(120),
  solicitadoEn: FechaHora,
  confirmadoPor: z.string().min(1).max(120).nullable(),
  puedeTransferir: z
    .boolean()
    .meta({ description: 'true si está por_transferir y la confirmó quien pregunta' }),
  rechazadoPor: z.string().min(1).max(120).nullable(),
  motivoRechazo: z.string().min(4).max(300).nullable(),
  operacionBancaria: Id.nullable().meta({ description: 'null hasta transferirla' }),
  caducaEn: FechaHora.nullable().meta({
    description: 'Plazo para confirmarla. null si no está por_confirmar',
  }),
  ...camposDeConfirmacion,
});
registrar(SalidaFondos, 'SalidaFondos');

export const PeticionReclamacion = z.strictObject({
  id: Id,
  reclamacion: ReclamacionMaster,
  tipo: z.enum(['compensacion', 'incobrable']),
  origen: z
    .enum(['saldo', 'comision', 'fondos_por_devolver', 'saldo_punto', 'comision_punto'])
    .nullable()
    .meta({ description: 'De dónde sale el dinero. null si es incobrable' }),
  importe: Xaf.meta({ description: 'En incobrable, lo que quedaba pendiente al pedirlo' }),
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
  agencia: z
    .strictObject({ id: Id, nombre: z.string().min(1).max(120) })
    .nullable()
    .meta({ description: 'El punto de venta del que sale el dinero. null si no sale de ninguno' }),
  ...camposDeConfirmacion,
});
registrar(PeticionReclamacion, 'PeticionReclamacion');
