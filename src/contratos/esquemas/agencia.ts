import { z } from 'zod';
import {
  Ciudad,
  EstadoOperacion,
  FechaHora,
  Id,
  Producto,
  Referencia,
  Telefono,
  TipoMaster,
  TipoOperacion,
  Xaf,
  XafConSigno,
} from './comunes.js';
import { registrar } from '../registro.js';

export const DocumentoEntrada = z.strictObject({
  tipo: z.enum(['dip', 'pasaporte', 'residencia']),
  numero: z.string().min(4).max(30),
});
registrar(DocumentoEntrada, 'DocumentoEntrada');

export const Caja = z.strictObject({
  abierta: z.boolean(),
  apertura: Xaf.nullable(),
  efectivo: Xaf,
  entradas: Xaf,
  salidas: Xaf,
  abiertaEn: FechaHora.nullable(),
});
registrar(Caja, 'Caja');

export const ResumenAgencia = z.strictObject({
  saldo: Xaf,
  master: z
    .strictObject({ nombre: z.string().min(1).max(120), tipo: TipoMaster })
    .meta({ description: 'El tipo del punto de venta se hereda de él' }),
  comisionPorRecoger: Xaf.meta({
    description:
      'Acumulada y pendiente de que la recoja su master. El punto de venta no puede cobrarla',
  }),
  comisionHoy: Xaf,
  caja: Caja,
  productos: z.array(Producto),
  recargasPendientes: z.int().min(0),
  devolucionesPendientes: z.int().min(0),
});
registrar(ResumenAgencia, 'ResumenAgencia');

export const CierreCaja = z.strictObject({
  esperado: Xaf,
  contado: Xaf,
  diferencia: XafConSigno,
  cerradaEn: FechaHora,
});
registrar(CierreCaja, 'CierreCaja');

export const MovimientoAgencia = z.strictObject({
  referencia: Referencia,
  tipo: TipoOperacion,
  sentido: z.enum(['entrada', 'salida', 'neutro']),
  importe: Xaf,
  comisionAgente: Xaf.meta({ description: 'La que genera para su master' }),
  estado: EstadoOperacion,
  persona: z.string().min(1).max(120).nullable(),
  documentoFinal: z.string().max(4).nullable(),
  fecha: FechaHora,
});
registrar(MovimientoAgencia, 'MovimientoAgencia');

export const Recibo = z.strictObject({
  tipo: z.enum(['envio', 'cobro', 'recarga', 'retiro']),
  referencia: Referencia,
  fecha: FechaHora,
  agencia: z.string().min(1).max(120),
  remitente: z.string().min(1).max(120).nullable(),
  destinatario: z.string().min(1).max(120).nullable(),
  ciudad: Ciudad.nullable(),
  importe: Xaf,
  comision: Xaf.nullable(),
  total: Xaf.nullable(),
  codigo: z
    .string()
    .regex(/^\d{10}$/)
    .nullable(),
  telefonoSoporte: Telefono,
});
registrar(Recibo, 'Recibo');

export const ResultadoAgente = z.strictObject({
  referencia: Referencia,
  estado: EstadoOperacion,
  comisionAgente: Xaf,
  saldo: Xaf,
  efectivo: Xaf,
  recibo: Recibo,
});
registrar(ResultadoAgente, 'ResultadoAgente');

export const CobroEncontrado = z.strictObject({
  referencia: Referencia,
  permiso: z.string(),
  permisoCaduca: FechaHora,
  remitente: z.string().min(1).max(120),
  destinatario: z.string().min(1).max(120),
  importe: Xaf,
  comisionAgente: Xaf,
});
registrar(CobroEncontrado, 'CobroEncontrado');

export const MonederoEncontrado = z.strictObject({
  referencia: Referencia,
  permiso: z.string(),
  permisoCaduca: FechaHora,
  tipo: z.enum(['recarga_monedero', 'retiro_monedero']),
  cliente: z.string().min(1).max(120),
  verificado: z.boolean(),
  importe: Xaf,
  comision: Xaf,
  comisionAgente: Xaf,
});
registrar(MonederoEncontrado, 'MonederoEncontrado');

export const ConsultaAgente = z.strictObject({
  referencia: Referencia,
  tipo: TipoOperacion,
  estado: EstadoOperacion,
  importe: Xaf,
  ciudad: Ciudad.nullable(),
  creada: FechaHora,
  propia: z.boolean(),
  anulableHasta: FechaHora.nullable(),
  devolucion: Xaf.nullable().meta({
    description:
      'Lo que recibe el cliente si se anula ahora, o lo que recibió al anular. En un envío no incluye la comisión; en un retiro, sí. null si no procede',
  }),
  alternativaDesde: FechaHora.nullable().meta({
    description: 'Desde cuándo se puede usar la prueba sin SMS. null si aún no se pidió el código',
  }),
});
registrar(ConsultaAgente, 'ConsultaAgente');

export const RecargaAgente = z.strictObject({
  id: Id,
  importe: Xaf,
  estado: z.enum(['pendiente', 'aceptada', 'anulada']),
  creada: FechaHora,
  aceptada: FechaHora.nullable(),
});
registrar(RecargaAgente, 'RecargaAgente');

export const Devolucion = z.strictObject({
  id: Id,
  referencia: Referencia,
  persona: z.string().min(1).max(120).meta({ description: 'A quién se entrega' }),
  importe: Xaf.meta({
    description:
      'Lo que hay que entregar al cliente. Solo incluye la comisión si la central decidió devolverla, entre dos personas',
  }),
  motivo: z.string().min(4).max(300),
  creada: FechaHora,
  alternativaDesde: FechaHora.nullable().meta({
    description: 'Desde cuándo se puede usar la prueba sin SMS. null si aún no se pidió el código',
  }),
  autorizada: z
    .boolean()
    .meta({ description: 'La central permite entregarla sin código SMS por encima del tope' }),
  beneficiario: z.enum(['remitente', 'destinatario']).meta({
    description: 'A quién se entrega. destinatario: solo si viene de la incidencia de un cobro',
  }),
});
registrar(Devolucion, 'Devolucion');

export const CodigoRemitente = z.strictObject({
  caduca: FechaHora,
  reenviarDesde: FechaHora,
  alternativaDesde: FechaHora.meta({
    description:
      'Desde cuándo se acepta la prueba sin SMS: un minuto después del primer envío, o antes si el envío falló',
  }),
});
registrar(CodigoRemitente, 'CodigoRemitente');

export const Comprobante = z
  .strictObject({
    tipo: z.enum(['anulacion', 'entrega']),
    referencia: Referencia,
    fecha: FechaHora,
    agencia: z.string().min(1).max(120),
    remitente: z.string().min(1).max(120),
    documentoFinal: z.string().max(4),
    importe: Xaf.meta({ description: 'Efectivo devuelto' }),
    telefonoSoporte: Telefono,
  })
  .meta({ description: 'Para imprimir y que lo firme quien recibe el dinero' });
registrar(Comprobante, 'Comprobante');

export const PruebaAnulacion = z
  .discriminatedUnion('metodo', [
    z.strictObject({ metodo: z.literal('sms'), codigo: z.string().regex(/^\d{6}$/) }),
    z.strictObject({
      metodo: z.literal('codigo_cobro'),
      codigo: z.string().regex(/^\d{10}$/),
      documento: DocumentoEntrada.meta({
        description: 'Del remitente. Debe coincidir con el del envío',
      }),
    }),
  ])
  .meta({
    description:
      'codigo_cobro solo se acepta después de pedir el SMS y desde alternativaDesde, con un tope diario por agencia. Por encima, LIMITE_SUPERADO: solo puede anular la central',
  });
registrar(PruebaAnulacion, 'PruebaAnulacion');

export const PruebaEntrega = z
  .discriminatedUnion('metodo', [
    z.strictObject({ metodo: z.literal('sms'), codigo: z.string().regex(/^\d{6}$/) }),
    z.strictObject({ metodo: z.literal('documento') }),
  ])
  .meta({
    description:
      'documento: sin código SMS. Solo se acepta después de pedir el SMS y desde alternativaDesde, y comparte el tope diario de las anulaciones con código de cobro. Por encima, LIMITE_SUPERADO, salvo que la central la autorice',
  });
registrar(PruebaEntrega, 'PruebaEntrega');

export const AnulacionAgente = z.strictObject({
  resultado: ResultadoAgente,
  comprobante: Comprobante.nullable().meta({
    description:
      'Solo si se anuló con el código de cobro: imprímelo para que lo firme el remitente',
  }),
});
registrar(AnulacionAgente, 'AnulacionAgente');

export const EntregaAgente = z.strictObject({
  caja: Caja,
  saldo: Xaf,
  comprobante: Comprobante.nullable().meta({
    description:
      'Solo si se entregó sin código SMS: imprímelo para que lo firme quien recibe el dinero',
  }),
});
registrar(EntregaAgente, 'EntregaAgente');
