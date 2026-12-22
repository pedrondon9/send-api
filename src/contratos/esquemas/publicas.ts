import { z } from 'zod';
import { Ciudad, Id, Telefono, Xaf } from './comunes.js';
import { registrar } from '../registro.js';

export const Calculo = z.strictObject({
  importe: Xaf,
  comision: Xaf,
  total: Xaf,
  comisionAgencia: Xaf,
  ahorro: Xaf,
});
registrar(Calculo, 'Calculo');

export const Agencia = z.strictObject({
  id: Id,
  nombre: z.string().min(1).max(120),
  ciudad: Ciudad,
  direccion: z.string(),
  horario: z.string(),
  telefono: Telefono.meta({ description: 'El teléfono público de la agencia' }),
});
registrar(Agencia, 'Agencia');
