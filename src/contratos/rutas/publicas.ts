import { z } from 'zod';
import { Ciudad, XafPositivo } from '../esquemas/comunes.js';
import { Agencia, Calculo } from '../esquemas/publicas.js';
import { definirRuta } from '../ruta.js';

export const rutasPublicas = [
  definirRuta({
    id: 'obtenerVersion',
    metodo: 'get',
    ruta: '/version',
    resumen: 'Versión del contrato y de la API',
    etiqueta: 'version',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'publica',
    respuesta: {
      estado: 200,
      esquema: z.strictObject({ contrato: z.string(), api: z.string(), minimoCliente: z.string() }),
    },
  }),
  definirRuta({
    id: 'listarAgencias',
    metodo: 'get',
    ruta: '/agencias',
    resumen: 'Agencias abiertas al público',
    etiqueta: 'agencias',
    apps: ['cliente'],
    permiso: 'publica',
    consulta: z.strictObject({ ciudad: Ciudad.optional() }),
    respuesta: { estado: 200, esquema: z.array(Agencia) },
  }),
  definirRuta({
    id: 'listarCiudades',
    metodo: 'get',
    ruta: '/ciudades',
    resumen: 'Ciudades de cobro',
    etiqueta: 'ciudades',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'publica',
    respuesta: { estado: 200, esquema: z.array(Ciudad) },
  }),
  definirRuta({
    id: 'calcularTarifa',
    metodo: 'get',
    ruta: '/tarifas/calcular',
    resumen: 'Comisión de un envío. Las apps no la calculan por su cuenta',
    etiqueta: 'tarifas',
    apps: ['cliente', 'agente'],
    permiso: 'publica',
    consulta: z.strictObject({ canal: z.enum(['agencia', 'app']), importe: XafPositivo }),
    respuesta: { estado: 200, esquema: Calculo },
    errores: ['LIMITE_SUPERADO'],
  }),
] as const;
