import { z } from 'zod';
import { Entrada } from '../esquemas/acceso.js';
import { FechaHora, Id, Telefono, Yo } from '../esquemas/comunes.js';
import { definirRuta } from '../ruta.js';

export const rutasAcceso = [
  definirRuta({
    id: 'pedirCodigoRegistro',
    metodo: 'post',
    ruta: '/acceso/registro/codigo',
    resumen: 'Envía el código SMS. La respuesta es igual exista o no la cuenta',
    etiqueta: 'acceso',
    apps: ['cliente'],
    permiso: 'publica',
    cuerpo: z.strictObject({ telefono: Telefono }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({ registro: Id, caduca: FechaHora, reenviarDesde: FechaHora }),
    },
    errores: ['DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'comprobarCodigoRegistro',
    metodo: 'post',
    ruta: '/acceso/registro/comprobar',
    resumen: 'Comprueba el código',
    etiqueta: 'acceso',
    apps: ['cliente'],
    permiso: 'publica',
    cuerpo: z.strictObject({ registro: Id, codigo: z.string().regex(/^\d{6}$/) }),
    respuesta: { estado: 200, esquema: z.strictObject({ permiso: z.string(), caduca: FechaHora }) },
    errores: ['CODIGO_INCORRECTO'],
  }),
  definirRuta({
    id: 'completarRegistro',
    metodo: 'post',
    ruta: '/acceso/registro/completar',
    resumen: 'Crea la cuenta y abre sesión',
    etiqueta: 'acceso',
    apps: ['cliente'],
    permiso: 'publica',
    cuerpo: z.strictObject({
      permiso: z.string(),
      nombre: z.string().min(1).max(120),
      contrasena: z.string().min(10).max(128),
      pin: z.string().regex(/^\d{4}$/),
    }),
    respuesta: { estado: 201, esquema: Yo },
    errores: ['TELEFONO_EN_USO'],
  }),
  definirRuta({
    id: 'entrar',
    metodo: 'post',
    ruta: '/acceso/entrar',
    resumen: 'Cliente, agente y master con teléfono; central con usuario',
    etiqueta: 'acceso',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'publica',
    cuerpo: z.strictObject({
      identificador: z.string().min(3).max(60),
      contrasena: z.string().max(128),
      aplicacion: z.enum(['cliente', 'agente', 'admin']),
    }),
    respuesta: { estado: 200, esquema: Entrada },
    errores: ['NO_AUTENTICADO', 'CUENTA_BLOQUEADA', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'comprobarSegundoFactor',
    metodo: 'post',
    ruta: '/acceso/segundo-factor',
    resumen:
      'Termina la entrada. Con un código de recuperación, la sesión solo sirve para configurar un TOTP nuevo',
    etiqueta: 'acceso',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'publica',
    cuerpo: z.strictObject({
      metodo: z
        .enum(['totp', 'sms', 'recuperacion'])
        .meta({
          description: 'Si falta, el que indicó Entrada.metodo. recuperacion, solo la central',
        })
        .optional(),
      codigo: z
        .string()
        .regex(/^(\d{6}|[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5})$/)
        .meta({
          description:
            '6 cifras con totp o sms. Con recuperacion, el formato de codigosRecuperacion',
        }),
      recordarDispositivo: z.boolean(),
    }),
    respuesta: { estado: 200, esquema: Yo },
    errores: ['NO_AUTENTICADO', 'CODIGO_INCORRECTO', 'CUENTA_BLOQUEADA', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'salir',
    metodo: 'post',
    ruta: '/acceso/salir',
    resumen: 'Cierra la sesión',
    etiqueta: 'acceso',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'sesion',
    respuesta: { estado: 204 },
  }),
  definirRuta({
    id: 'pedirCodigoRecuperacion',
    metodo: 'post',
    ruta: '/acceso/recuperar/codigo',
    resumen: 'Respuesta igual exista o no la cuenta. En administración, solo para masters',
    etiqueta: 'acceso',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'publica',
    cuerpo: z.strictObject({ telefono: Telefono }),
    respuesta: { estado: 200, esquema: z.strictObject({ recuperacion: Id, caduca: FechaHora }) },
    errores: ['DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'completarRecuperacion',
    metodo: 'post',
    ruta: '/acceso/recuperar/completar',
    resumen: 'Cambia la contraseña y cierra las demás sesiones',
    etiqueta: 'acceso',
    apps: ['cliente', 'agente', 'admin'],
    permiso: 'publica',
    cuerpo: z.strictObject({
      recuperacion: Id,
      codigo: z.string().regex(/^\d{6}$/),
      contrasena: z.string().min(10).max(128).meta({
        description:
          'Al menos 10 caracteres un cliente; 12 un punto de venta, un master o la central. Si no, VALIDACION',
      }),
    }),
    respuesta: { estado: 204 },
    errores: ['CODIGO_INCORRECTO', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'pedirCodigoInvitacion',
    metodo: 'post',
    ruta: '/acceso/invitacion/codigo',
    resumen:
      'Envía el código SMS al teléfono registrado de la persona invitada. No devuelve el teléfono',
    etiqueta: 'acceso',
    apps: ['agente', 'admin'],
    permiso: 'publica',
    cuerpo: z.strictObject({ token: z.string() }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({ caduca: FechaHora, reenviarDesde: FechaHora }),
    },
    errores: ['NO_ENCONTRADO', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'completarInvitacion',
    metodo: 'post',
    ruta: '/acceso/invitacion/completar',
    resumen:
      'Alta de agentes y personal, y contraseña nueva tras restablecer el acceso. Exige el código SMS enviado al teléfono de esa persona',
    etiqueta: 'acceso',
    apps: ['agente', 'admin'],
    permiso: 'publica',
    cuerpo: z.strictObject({
      token: z.string(),
      codigo: z
        .string()
        .regex(/^\d{6}$/)
        .meta({ description: 'El que envía /acceso/invitacion/codigo' }),
      contrasena: z.string().min(12).max(128),
    }),
    respuesta: { estado: 204 },
    errores: ['NO_ENCONTRADO', 'CODIGO_INCORRECTO', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'iniciarTotp',
    metodo: 'post',
    ruta: '/acceso/totp/iniciar',
    resumen:
      'Secreto para la app de autenticación y 10 códigos de recuperación. Valen al confirmar y sustituyen a los anteriores. Si ya hay un TOTP activo, requiere sesión reforzada, salvo que se haya entrado con un código de recuperación. Solo la central, no el master',
    etiqueta: 'acceso',
    apps: ['admin'],
    permiso: 'sesion',
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        uri: z.string(),
        codigosRecuperacion: z
          .array(z.string().regex(/^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/))
          .min(10)
          .max(10)
          .meta({ description: 'De un solo uso. Se muestran una vez' }),
      }),
    },
    errores: ['SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'confirmarTotp',
    metodo: 'post',
    ruta: '/acceso/totp/confirmar',
    resumen:
      'Activa el segundo factor. La sesión deja de estar limitada. Solo la central, no el master',
    etiqueta: 'acceso',
    apps: ['admin'],
    permiso: 'sesion',
    cuerpo: z.strictObject({ codigo: z.string().regex(/^\d{6}$/) }),
    respuesta: { estado: 204 },
    errores: ['CODIGO_INCORRECTO', 'ESTADO_NO_VALIDO', 'DEMASIADOS_INTENTOS'],
  }),
  definirRuta({
    id: 'reforzarSesion',
    metodo: 'post',
    ruta: '/acceso/reforzar',
    resumen:
      'Repite el segundo factor antes de una acción sensible. Vale 5 minutos. Acepta un código de recuperación, que se gasta. Solo la central, no el master',
    etiqueta: 'acceso',
    apps: ['admin'],
    permiso: 'sesion',
    cuerpo: z.strictObject({
      metodo: z.enum(['totp', 'recuperacion']).meta({ description: 'Si falta, totp' }).optional(),
      codigo: z
        .string()
        .regex(/^(\d{6}|[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5})$/)
        .meta({
          description: '6 cifras con totp. Con recuperacion, el formato de codigosRecuperacion',
        }),
    }),
    respuesta: { estado: 204 },
    errores: ['CODIGO_INCORRECTO', 'DEMASIADOS_INTENTOS'],
  }),
] as const;
