import { z } from 'zod';
import {
  Nombramiento,
  Restablecimiento,
  RolCentral,
  UsuarioCentral,
} from '../esquemas/admin-personal.js';
import { CambioTelefono, Id, Invitacion, Telefono } from '../esquemas/comunes.js';
import { definirRuta } from '../ruta.js';

export const rutasAdminPersonal = [
  definirRuta({
    id: 'listarUsuarios',
    metodo: 'get',
    ruta: '/admin/usuarios',
    resumen: 'Personal de la central',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    consulta: z.strictObject({
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(UsuarioCentral),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'crearUsuario',
    metodo: 'post',
    ruta: '/admin/usuarios',
    resumen:
      'Crea el usuario y devuelve el enlace de invitación. Al repetir, enlaceVisible es false. Si el rol es superadmin, no crea la cuenta: queda un nombramiento pendiente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    cuerpo: z.strictObject({
      nombre: z.string().min(1).max(120),
      usuario: z.string().min(3).max(40),
      telefonoAcceso: Telefono.meta({
        description:
          'Recibe el código de activación y los avisos de seguridad. Único entre todas las cuentas',
      }),
      rol: RolCentral,
      motivo: z
        .string()
        .min(4)
        .max(300)
        .meta({ description: 'Obligatorio si el rol es superadmin' })
        .optional(),
    }),
    respuesta: {
      estado: 201,
      esquema: z.strictObject({
        usuario: UsuarioCentral.nullable().meta({
          description: 'null si queda pendiente de confirmar',
        }),
        invitacion: Invitacion.nullable().meta({
          description: 'null si queda pendiente de confirmar',
        }),
        nombramiento: Nombramiento.nullable().meta({ description: 'Solo si el rol es superadmin' }),
      }),
    },
    errores: ['SEGUNDO_FACTOR', 'TELEFONO_EN_USO', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'cambiarUsuario',
    metodo: 'patch',
    ruta: '/admin/usuarios/{id}',
    resumen: 'Rol o estado. No asciende a superadmin',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      rol: z
        .enum(['gestor', 'cajera_central', 'contable'])
        .meta({ description: 'Para superadmin, usa /admin/usuarios/{id}/ascender' })
        .optional(),
      activo: z.boolean().optional(),
      motivo: z.string().min(4).max(300),
    }),
    respuesta: { estado: 200, esquema: UsuarioCentral },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'TELEFONO_EN_USO', 'SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'ascenderUsuario',
    metodo: 'post',
    ruta: '/admin/usuarios/{id}/ascender',
    resumen:
      'Pide ascender a superadmin. No cambia el rol hasta que otro superadmin lo confirme. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 201, esquema: Nombramiento },
    errores: ['ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'crearInvitacionUsuario',
    metodo: 'post',
    ruta: '/admin/usuarios/{id}/invitacion',
    resumen:
      'Otro enlace mientras la cuenta no se haya activado. Anula el anterior. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 201, esquema: Invitacion },
    errores: ['ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'pedirCambioTelefonoUsuario',
    metodo: 'post',
    ruta: '/admin/usuarios/{id}/telefono-acceso',
    resumen:
      'Pide cambiar el teléfono de acceso y envía un código SMS al número nuevo. Sustituye a otra petición pendiente. No cambia nada hasta que otra persona lo confirme. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ telefonoAcceso: Telefono, motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 201, esquema: CambioTelefono },
    errores: ['TELEFONO_EN_USO', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'bloquearUsuario',
    metodo: 'post',
    ruta: '/admin/usuarios/{id}/bloquear',
    resumen:
      'Cierra sus sesiones e impide entrar, sin plazo. Sustituye a un bloqueo automático. Datos y saldo no cambian. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: UsuarioCentral },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'desbloquearUsuario',
    metodo: 'post',
    ruta: '/admin/usuarios/{id}/desbloquear',
    resumen: 'Quita un bloqueo automático o manual. Nunca uno mismo. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: UsuarioCentral },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'restablecerAccesoUsuario',
    metodo: 'post',
    ruta: '/admin/usuarios/{id}/restablecer-acceso',
    resumen:
      'Cierra sus sesiones, anula contraseña y segundo factor, y devuelve un enlace que caduca en 72 horas. Si es superadmin, queda pendiente y no cambia nada hasta que otro lo confirme. Nunca sobre uno mismo. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: {
      estado: 201,
      esquema: z.strictObject({
        restablecimiento: Restablecimiento,
        invitacion: Invitacion.nullable().meta({
          description: 'null mientras esté pendiente de confirmar',
        }),
      }),
    },
    errores: ['SIN_PERMISO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'listarRestablecimientos',
    metodo: 'get',
    ruta: '/admin/restablecimientos',
    resumen: 'Restablecimientos de acceso, para confirmar los pendientes',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    consulta: z.strictObject({
      estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(Restablecimiento),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'confirmarRestablecimiento',
    metodo: 'post',
    ruta: '/admin/restablecimientos/{id}/confirmar',
    resumen:
      'Aplica el restablecimiento de un superadmin y devuelve el enlace. Ni quien lo pidió, ni la persona afectada, ni alguien con relación reciente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        restablecimiento: Restablecimiento,
        invitacion: Invitacion.nullable().meta({
          description: 'null mientras esté pendiente de confirmar',
        }),
      }),
    },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'rechazarRestablecimiento',
    metodo: 'post',
    ruta: '/admin/restablecimientos/{id}/rechazar',
    resumen: 'Con motivo. No cambia nada en la cuenta',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: Restablecimiento },
    errores: ['ESTADO_NO_VALIDO', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'listarNombramientos',
    metodo: 'get',
    ruta: '/admin/nombramientos',
    resumen: 'Altas y ascensos de superadmin, para confirmar los pendientes',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    consulta: z.strictObject({
      estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(Nombramiento),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'confirmarNombramiento',
    metodo: 'post',
    ruta: '/admin/nombramientos/{id}/confirmar',
    resumen:
      'Crea la cuenta o aplica el ascenso. En un alta devuelve el enlace. Ni quien lo pidió, ni la persona afectada, ni alguien con relación reciente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        nombramiento: Nombramiento,
        usuario: UsuarioCentral,
        invitacion: Invitacion.nullable().meta({ description: 'null en un ascenso' }),
      }),
    },
    errores: [
      'SIN_PERMISO',
      'ESTADO_NO_VALIDO',
      'TELEFONO_EN_USO',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
    ],
  }),
  definirRuta({
    id: 'rechazarNombramiento',
    metodo: 'post',
    ruta: '/admin/nombramientos/{id}/rechazar',
    resumen: 'Con motivo. No cambia nada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'usuarios.gestionar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: Nombramiento },
    errores: ['ESTADO_NO_VALIDO', 'OPERACION_EN_CURSO'],
  }),
] as const;
