import { z } from 'zod';
import { registrar } from '../registro.js';

export const Entrada = z.strictObject({
  estado: z.enum(['abierta', 'segundo_factor']),
  metodo: z.enum(['totp', 'sms']).nullable(),
});
registrar(Entrada, 'Entrada');
