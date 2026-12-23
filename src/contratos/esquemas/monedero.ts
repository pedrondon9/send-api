import { z } from 'zod';
import {
  Ciudad,
  EstadoOperacion,
  FechaHora,
  Producto,
  Referencia,
  TipoOperacionCliente,
  Xaf,
} from './comunes.js';
import { registrar } from '../registro.js';

export const Monedero = z.strictObject({
  activo: z.boolean(),
  verificado: z.boolean(),
  saldo: Xaf,
  saldoMaximo: Xaf,
  avisoSaldoBajo: z.boolean(),
  productos: z.array(Producto),
});
registrar(Monedero, 'Monedero');

export const OperacionCliente = z.strictObject({
  referencia: Referencia,
  tipo: TipoOperacionCliente,
  estado: EstadoOperacion,
  importe: Xaf,
  comision: Xaf,
  destinatario: z.string().min(1).max(120).nullable(),
  ciudad: Ciudad.nullable(),
  creada: FechaHora,
  terminada: FechaHora.nullable(),
  caduca: FechaHora.nullable(),
  puedeAnular: z.boolean(),
  devolucion: Xaf.nullable().meta({
    description:
      'Lo que recibe el cliente si se anula ahora, o lo que recibió al anular. En un envío no incluye la comisión; en un retiro, sí. null si no procede',
  }),
});
registrar(OperacionCliente, 'OperacionCliente');

export const OperacionClienteDetalle = OperacionCliente.extend({
  codigo: z
    .string()
    .regex(/^\d{10}$/)
    .nullable()
    .meta({
      description:
        'Solo si está pendiente y es de este cliente. null mientras Yo.espera no sea null: la app muestra solo la referencia',
    }),
});
registrar(OperacionClienteDetalle, 'OperacionClienteDetalle');
