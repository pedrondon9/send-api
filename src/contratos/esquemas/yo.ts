import { z } from 'zod';
import { FechaHora, Id } from './comunes.js';
import { registrar } from '../registro.js';

export const Sesion = z.strictObject({
  id: Id,
  dispositivo: z.string(),
  creada: FechaHora,
  ultimaActividad: FechaHora,
  actual: z.boolean(),
});
registrar(Sesion, 'Sesion');
