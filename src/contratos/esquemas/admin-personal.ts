import { z } from 'zod';
import { Bloqueo, EstadoCuenta, FechaHora, Id, Telefono, camposDeConfirmacion } from './comunes.js';
import { registrar } from '../registro.js';

export const RolCentral = z.enum(['superadmin', 'gestor', 'cajera_central', 'contable']);
registrar(RolCentral, 'RolCentral');

export const UsuarioCentral = z.strictObject({
  id: Id,
  nombre: z.string().min(1).max(120),
  usuario: z.string(),
  telefonoAcceso: Telefono.meta({
    description:
      'Para entrar y recuperar la cuenta. Único entre todas las cuentas. Se cambia en su propia ruta',
  }),
  rol: RolCentral,
  activo: z.boolean(),
  estadoCuenta: EstadoCuenta,
  segundoFactorActivo: z.boolean().meta({ description: 'Tiene la aplicación TOTP activada' }),
  ultimoAcceso: FechaHora.nullable(),
  invitacionCaducaEn: FechaHora.nullable().meta({
    description: 'null si no hay un enlace vigente',
  }),
  bloqueo: Bloqueo.nullable().meta({ description: 'null si no está bloqueada' }),
});
registrar(UsuarioCentral, 'UsuarioCentral');

export const Restablecimiento = z.strictObject({
  id: Id,
  usuario: Id,
  nombre: z.string().min(1).max(120),
  motivo: z.string().min(4).max(300),
  estado: z
    .enum(['pendiente', 'completado', 'rechazado', 'caducado'])
    .meta({ description: 'pendiente solo si la persona afectada es superadmin' }),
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
registrar(Restablecimiento, 'Restablecimiento');

export const Nombramiento = z.strictObject({
  id: Id,
  tipo: z.enum(['alta', 'ascenso']),
  cuenta: Id.nullable().meta({
    description: 'null en un alta sin confirmar: la cuenta aún no existe',
  }),
  nombre: z.string().min(1).max(120),
  usuario: z.string(),
  telefonoAcceso: Telefono,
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
registrar(Nombramiento, 'Nombramiento');
