import { z } from 'zod';
import { FechaHora, Id, Telefono, Yo } from '../esquemas/comunes.js';
import { Sesion } from '../esquemas/yo.js';
import { definirRuta } from '../ruta.js';

export const rutasYo = [
  definirRuta({
    id: 'obtenerYo',
    metodo: 'get',
    ruta: '/yo',
    resumen: 'Usuario, permisos y agencia',
    etiqueta: 'yo',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'sesion',
    respuesta: { estado: 200, esquema: Yo },
  }),
  definirRuta({
    id: 'listarSesiones',
    metodo: 'get',
    ruta: '/yo/sesiones',
    resumen: 'Sesiones abiertas',
    etiqueta: 'yo',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'sesion',
    respuesta: { estado: 200, esquema: z.array(Sesion) },
  }),
  definirRuta({
    id: 'cerrarSesion',
    metodo: 'delete',
    ruta: '/yo/sesiones/{id}',
    resumen: 'Cierra otra sesión',
    etiqueta: 'yo',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'sesion',
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 204 },
  }),
  definirRuta({
    id: 'cambiarContrasena',
    metodo: 'post',
    ruta: '/yo/contrasena',
    resumen: 'Cierra las demás sesiones',
    etiqueta: 'yo',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'sesion',
    idempotente: true,
    cuerpo: z.strictObject({
      actual: z.string(),
      nueva: z.string().min(10).max(128).meta({
        description:
          'Al menos 10 caracteres un cliente; 12 un punto de venta, un master o la central. Si no, VALIDACION',
      }),
    }),
    respuesta: { estado: 204 },
    errores: ['VALIDACION', 'CONTRASENA_INCORRECTA', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'cambiarPin',
    metodo: 'post',
    ruta: '/yo/pin',
    resumen:
      'Crea el PIN, o lo cambia con el actual. 4 cifras el cliente, 6 el agente y el master. Si se olvidó o está bloqueado: el punto de venta lo pide a su master o a la central; el master, a la central; el cliente usa /yo/pin/recuperar',
    etiqueta: 'yo',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'sesion',
    idempotente: true,
    cuerpo: z.strictObject({
      contrasena: z.string(),
      pinActual: z
        .string()
        .regex(/^(\d{4}|\d{6})$/)
        .meta({
          description:
            'Obligatorio si Yo.pinCreado es true. Tras un desbloqueo no hay PIN y no se envía',
        })
        .optional(),
      pin: z.string().regex(/^(\d{4}|\d{6})$/),
    }),
    respuesta: { estado: 204 },
    errores: [
      'VALIDACION',
      'CONTRASENA_INCORRECTA',
      'PIN_INCORRECTO',
      'PIN_BLOQUEADO',
      'DEMASIADOS_INTENTOS',
    ],
  }),
  definirRuta({
    id: 'desbloquearPantalla',
    metodo: 'post',
    ruta: '/yo/desbloquear',
    resumen:
      'Vuelve a la app tras un bloqueo por inactividad. Agente con contraseña, cliente con PIN',
    etiqueta: 'yo',
    apps: ['cliente', 'agente'],
    permiso: 'sesion',
    cuerpo: z.strictObject({
      metodo: z.enum(['contrasena', 'pin']),
      secreto: z.string().min(4).max(128),
    }),
    respuesta: { estado: 204 },
    errores: ['PIN_INCORRECTO', 'PIN_BLOQUEADO', 'CONTRASENA_INCORRECTA', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'pedirCambioTelefono',
    metodo: 'post',
    ruta: '/yo/telefono/codigo',
    resumen: 'Código al teléfono nuevo. Solo el cliente',
    etiqueta: 'yo',
    apps: ['cliente'],
    permiso: 'cliente',
    cuerpo: z.strictObject({ contrasena: z.string(), telefono: Telefono }),
    respuesta: { estado: 200, esquema: z.strictObject({ cambio: Id, caduca: FechaHora }) },
    errores: ['CONTRASENA_INCORRECTA', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'confirmarCambioTelefono',
    metodo: 'post',
    ruta: '/yo/telefono/confirmar',
    resumen:
      'Confirma el teléfono nuevo. Solo el cliente. Sus salidas de dinero quedan en espera 24 horas',
    etiqueta: 'yo',
    apps: ['cliente'],
    permiso: 'cliente',
    idempotente: true,
    cuerpo: z.strictObject({ cambio: Id, codigo: z.string().regex(/^\d{6}$/) }),
    respuesta: { estado: 204 },
    errores: ['CODIGO_INCORRECTO', 'TELEFONO_EN_USO'],
  }),
  definirRuta({
    id: 'pedirCodigoPin',
    metodo: 'post',
    ruta: '/yo/pin/recuperar/codigo',
    resumen: 'Envía un código SMS al teléfono del cliente para crear otro PIN',
    etiqueta: 'yo',
    apps: ['cliente'],
    permiso: 'cliente',
    cuerpo: z.strictObject({ contrasena: z.string() }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({ caduca: FechaHora, reenviarDesde: FechaHora }),
    },
    errores: ['CONTRASENA_INCORRECTA', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'recuperarPin',
    metodo: 'post',
    ruta: '/yo/pin/recuperar',
    resumen:
      'Crea otro PIN con la contraseña y el código SMS. Sus salidas de dinero quedan en espera 24 horas',
    etiqueta: 'yo',
    apps: ['cliente'],
    permiso: 'cliente',
    idempotente: true,
    cuerpo: z.strictObject({
      contrasena: z.string(),
      codigo: z.string().regex(/^\d{6}$/),
      pin: z.string().regex(/^\d{4}$/),
    }),
    respuesta: { estado: 204 },
    errores: ['CONTRASENA_INCORRECTA', 'CODIGO_INCORRECTO', 'DEMASIADOS_INTENTOS'],
  }),
] as const;
