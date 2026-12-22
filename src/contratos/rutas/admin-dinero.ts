import { z } from 'zod';
import {
  AnulacionRecarga,
  CambioCuentaDestino,
  CuentaDestinoSend,
  MovimientoCentral,
  Tesoreria,
  TransferenciaDevuelta,
} from '../esquemas/admin-dinero.js';
import {
  Id,
  JustificanteCentral,
  OperacionBancaria,
  RecargaMaster,
  ReembolsoAdmin,
  XafPositivo,
} from '../esquemas/comunes.js';
import { fecha, archivo } from '../registro.js';
import { definirRuta } from '../ruta.js';

export const rutasAdminDinero = [
  definirRuta({
    id: 'anularRecargaMaster',
    metodo: 'post',
    ruta: '/admin/recargas/{id}/anular',
    resumen:
      'Única forma de anular una recarga de master. Solicitada o registrada, sin verificar (o de tesorería, sin aceptar): queda anulada, sin mover dinero, y peticion es null. Verificada sin aceptar, o ya aceptada: crea una petición que confirma otra persona en admin/anulaciones-recarga; la verificada libera el número del ingreso, y la aceptada se revierte con su asiento. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        recarga: RecargaMaster,
        peticion: AnulacionRecarga.nullable().meta({
          description:
            'null si quedó anulada sin más. Si no, espera la confirmación de otra persona',
        }),
      }),
    },
    errores: ['ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'listarAnulacionesRecarga',
    metodo: 'get',
    ruta: '/admin/anulaciones-recarga',
    resumen:
      'Anulaciones de recargas de master ya verificadas o aceptadas, para confirmar las pendientes',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    consulta: z.strictObject({
      estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(AnulacionRecarga),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'confirmarAnulacionRecarga',
    metodo: 'post',
    ruta: '/admin/anulaciones-recarga/{id}/confirmar',
    resumen:
      'Anula la recarga. Si ya estaba aceptada, revierte su asiento; si el master no tiene ese saldo, SALDO_INSUFICIENTE, no mueve nada y crea una alerta. Ni quien la pidió ni alguien con relación reciente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: AnulacionRecarga },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'SALDO_INSUFICIENTE', 'SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'rechazarAnulacionRecarga',
    metodo: 'post',
    ruta: '/admin/anulaciones-recarga/{id}/rechazar',
    resumen: 'Con motivo. La recarga sigue como estaba',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: AnulacionRecarga },
    errores: ['ESTADO_NO_VALIDO'],
  }),
  definirRuta({
    id: 'listarReembolsos',
    metodo: 'get',
    ruta: '/admin/reembolsos',
    resumen: 'Reembolsos de saldo y cobros de comisión pedidos por los masters',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    consulta: z.strictObject({
      estado: z.enum(['pendiente', 'en_proceso', 'aprobado', 'rechazado', 'anulado']).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(ReembolsoAdmin),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'tomarReembolso',
    metodo: 'post',
    ruta: '/admin/reembolsos/{id}/tomar',
    resumen:
      'Lo pasa a en_proceso, antes de transferir, y devuelve la cuenta de destino completa. Desde entonces el master no puede anularlo. Si confirmacion es pendiente, espera a que otra persona lo confirme. Nunca quien lo pidió. SALIDA_EN_ESPERA antes de tomableDesde o si el master está en espera. La espera del master no afecta al reembolso que la central pide en su liquidación. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: ReembolsoAdmin },
    errores: [
      'SIN_PERMISO',
      'ESTADO_NO_VALIDO',
      'SEGUNDO_FACTOR',
      'SALIDA_EN_ESPERA',
      'OPERACION_EN_CURSO',
    ],
  }),
  definirRuta({
    id: 'confirmarReembolso',
    metodo: 'post',
    ruta: '/admin/reembolsos/{id}/confirmar',
    resumen:
      'Segunda persona, antes de transferir, si confirmacion es pendiente. Ni quien lo tomó ni alguien con relación reciente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: ReembolsoAdmin },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'aprobarReembolso',
    metodo: 'post',
    ruta: '/admin/reembolsos/{id}/aprobar',
    resumen:
      'Con número de transferencia y justificante, hecha a cuentaDestino. Solo quien lo tomó y con puedeTransferir en true. Queda pendiente de que otra persona lo concilie. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      transferencia: z.string().min(3).max(60).meta({
        description:
          'Único entre todas las salidas bancarias. Si se repite, VALIDACION con detalle.motivo numero_repetido',
      }),
      aCuentaDestino: z
        .literal(true)
        .meta({ description: 'Confirma que la transferencia fue a cuentaDestino' }),
      justificantes: z
        .array(Id)
        .min(1)
        .max(5)
        .meta({ description: 'Archivos ya subidos. Al menos uno' }),
    }),
    respuesta: { estado: 200, esquema: ReembolsoAdmin },
    errores: [
      'SIN_PERMISO',
      'VALIDACION',
      'ESTADO_NO_VALIDO',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
    ],
  }),
  definirRuta({
    id: 'rechazarReembolso',
    metodo: 'post',
    ruta: '/admin/reembolsos/{id}/rechazar',
    resumen:
      'Con motivo. El importe vuelve al saldo del master. En en_proceso, solo quien lo tomó y con sinTransferencia en true',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      motivo: z.string().min(4).max(300),
      sinTransferencia: z
        .boolean()
        .meta({
          description:
            'Confirma que el dinero no se transfirió. Obligatorio y true si está en_proceso; si no, VALIDACION',
        })
        .optional(),
    }),
    respuesta: { estado: 200, esquema: ReembolsoAdmin },
    errores: ['SIN_PERMISO', 'VALIDACION', 'ESTADO_NO_VALIDO', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'reasignarReembolso',
    metodo: 'post',
    ruta: '/admin/reembolsos/{id}/reasignar',
    resumen:
      'Cambia quién tiene un reembolso en_proceso. Nunca a uno mismo si ya lo tomó antes. Si necesitaba confirmación, hace falta otra nueva. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'reembolsos.reasignar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      usuario: Id.meta({ description: 'Persona activa con el permiso masters.recargar' }),
      motivo: z.string().min(4).max(300),
      comprobadoEnBanco: z.literal(true).meta({
        description:
          'Confirma que se comprobó en el banco si quien lo tenía llegó a transferirlo. Con eso, revisar dice después si se transfirió',
      }),
    }),
    respuesta: { estado: 200, esquema: ReembolsoAdmin },
    errores: [
      'SIN_PERMISO',
      'VALIDACION',
      'ESTADO_NO_VALIDO',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
    ],
  }),
  definirRuta({
    id: 'revisarReembolso',
    metodo: 'post',
    ruta: '/admin/reembolsos/{id}/revisar',
    resumen:
      'Desbloquea un reembolso cuyo master cambió de cuenta bancaria, tras comprobarlo en el banco. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      transferido: z
        .boolean()
        .meta({
          description:
            'Obligatorio si está en_proceso. true: ya se transfirió a la cuenta anterior, que se conserva como destino. false: no se transfirió y el destino pasa a ser la cuenta nueva',
        })
        .optional(),
      motivo: z.string().min(4).max(300),
    }),
    respuesta: { estado: 200, esquema: ReembolsoAdmin },
    errores: ['VALIDACION', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'subirJustificante',
    metodo: 'post',
    ruta: '/admin/banco/justificantes',
    resumen:
      'Sube un archivo antes de usarlo en una operación. Las imágenes se vuelven a codificar, sin metadatos. Si no se usa en 24 horas, se descarta',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.operar',
    idempotente: true,
    archivo: z.strictObject({
      archivo: archivo().meta({
        description: 'JPG, PNG o PDF, hasta 10 MB. Se comprueba el contenido real, no la extensión',
      }),
    }),
    respuesta: { estado: 201, esquema: JustificanteCentral },
    errores: ['ARCHIVO_NO_VALIDO', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'descargarJustificante',
    metodo: 'get',
    ruta: '/admin/banco/justificantes/{id}/archivo',
    resumen: 'El archivo, si se puede ver su operación. Con Cache-Control: no-store',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.operar',
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, binario: ['image/jpeg', 'image/png', 'application/pdf'] },
  }),
  definirRuta({
    id: 'listarOperacionesBancarias',
    metodo: 'get',
    ruta: '/admin/banco/operaciones',
    resumen:
      'Entradas y salidas del banco. La bandeja «Por verificar» es estado=por_verificar. La cajera ve solo recargas, reembolsos y cobros de comisión',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.operar',
    consulta: z.strictObject({
      estado: z
        .enum(['por_verificar', 'verificada', 'conciliada', 'no_encontrada', 'anulada', 'devuelta'])
        .optional(),
      tipo: z
        .enum([
          'recarga_master',
          'aportacion_capital',
          'reembolso_master',
          'comision_efectivo',
          'retirada_ganancias',
          'pago_iva',
          'devolucion_capital',
          'devolucion_fondos',
        ])
        .optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(OperacionBancaria),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'obtenerOperacionBancaria',
    metodo: 'get',
    ruta: '/admin/banco/operaciones/{id}',
    resumen: 'Con sus justificantes',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.operar',
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: OperacionBancaria },
  }),
  definirRuta({
    id: 'listarJustificantes',
    metodo: 'get',
    ruta: '/admin/banco/operaciones/{id}/justificantes',
    resumen: 'Justificantes de una operación',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.operar',
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: z.array(JustificanteCentral) },
  }),
  definirRuta({
    id: 'anadirJustificante',
    metodo: 'post',
    ruta: '/admin/banco/operaciones/{id}/justificantes',
    resumen: 'Añade otro, con motivo, hasta 5 en total. Ninguno se borra ni se sustituye',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.operar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ justificante: Id, motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: OperacionBancaria },
    errores: ['VALIDACION', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'verificarOperacionBancaria',
    metodo: 'post',
    ruta: '/admin/banco/operaciones/{id}/verificar',
    resumen:
      'Tras mirar el extracto o la banca en línea. Nunca quien la registró, tomó o transfirió, ni alguien con relación reciente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.verificar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      encontrada: z.boolean().meta({
        description:
          'false: no aparece en el banco. Crea una alerta grave. Una entrada queda rechazada',
      }),
      enCuentaDeSend: z
        .boolean()
        .meta({ description: 'En una entrada encontrada, obligatorio y true' })
        .optional(),
      ordenanteComprobado: z
        .boolean()
        .meta({
          description:
            'En la recarga de un master por ingreso, encontrada, obligatorio y true: el ordenante del ingreso es ese master',
        })
        .optional(),
      aCuentaDestino: z
        .boolean()
        .meta({
          description:
            'En una salida encontrada, obligatorio y true: confirma que fue a la cuenta de destino que guarda la salida',
        })
        .optional(),
      fechaValor: fecha().meta({ description: 'Obligatoria si encontrada' }).optional(),
      importeVisto: XafPositivo.meta({
        description: 'Obligatorio si encontrada. Si no es el mismo importe, VALIDACION',
      }).optional(),
      nota: z.string().min(4).max(300),
    }),
    respuesta: { estado: 200, esquema: OperacionBancaria },
    errores: [
      'SIN_PERMISO',
      'VALIDACION',
      'ESTADO_NO_VALIDO',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
    ],
  }),
  definirRuta({
    id: 'listarRecargasMaster',
    metodo: 'get',
    ruta: '/admin/recargas',
    resumen: 'Recargas a masters',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'operaciones.ver',
    consulta: z.strictObject({
      master: Id.optional(),
      estado: z
        .enum([
          'solicitada',
          'registrada',
          'verificada',
          'por_confirmar',
          'lista',
          'aceptada',
          'rechazada',
          'anulada',
        ])
        .optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(RecargaMaster),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'registrarSolicitudRecarga',
    metodo: 'post',
    ruta: '/admin/recargas/{id}/registrar',
    resumen:
      'Registra lo que pidió el master, con sus mismos datos y justificantes. Si no son correctos, se rechaza. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: RecargaMaster },
    errores: ['VALIDACION', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'confirmarRecargaInterna',
    metodo: 'post',
    ruta: '/admin/recargas/{id}/confirmar',
    resumen: 'Segunda persona en una recarga grande desde la tesorería. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: RecargaMaster },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'rechazarRecargaMaster',
    metodo: 'post',
    ruta: '/admin/recargas/{id}/rechazar',
    resumen: 'Con motivo. Solo solicitada o por_confirmar. No mueve dinero',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: RecargaMaster },
    errores: ['ESTADO_NO_VALIDO', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'obtenerTesoreria',
    metodo: 'get',
    ruta: '/admin/tesoreria',
    resumen: 'Saldos de la central',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'tesoreria.ver',
    respuesta: { estado: 200, esquema: Tesoreria },
  }),
  definirRuta({
    id: 'recargarMasterEmpresa',
    metodo: 'post',
    ruta: '/admin/tesoreria/recargas',
    resumen:
      'De la tesorería al master de la empresa, que la acepta. Si la suma de las recargas en 24 horas alcanza el parámetro recarga_interna_confirmacion_desde, la confirma otra persona. Importe mínimo: el parámetro importe_minimo_recarga (1.000 XAF). Por debajo, VALIDACION. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'masters.recargar',
    idempotente: true,
    cuerpo: z.strictObject({ importe: XafPositivo, motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 201, esquema: RecargaMaster },
    errores: ['SALDO_INSUFICIENTE', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO', 'VALIDACION'],
  }),
  definirRuta({
    id: 'listarMovimientosTesoreria',
    metodo: 'get',
    ruta: '/admin/tesoreria/movimientos',
    resumen: 'Reinversiones, aportaciones, devoluciones y retiradas',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    consulta: z.strictObject({
      estado: z
        .enum([
          'por_confirmar',
          'por_verificar',
          'por_transferir',
          'completado',
          'rechazado',
          'caducado',
        ])
        .optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(MovimientoCentral),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'pedirMovimientoTesoreria',
    metodo: 'post',
    ruta: '/admin/tesoreria/movimientos',
    resumen:
      'Pide reinvertir o retirar ganancias, o aportar o devolver capital. Una salida aparta el importe. Lo confirma otra persona. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    idempotente: true,
    cuerpo: z.strictObject({
      tipo: z.enum([
        'reinversion',
        'aportacion_capital',
        'devolucion_capital',
        'retirada_ganancias',
      ]),
      importe: XafPositivo,
      motivo: z.string().min(4).max(300),
      numeroIngreso: z
        .string()
        .min(3)
        .max(60)
        .meta({
          description:
            'Obligatorio en una aportación de capital. Único entre todas las entradas bancarias sin rechazar ni anular: recargas, aportaciones y transferencias devueltas. Si se repite, VALIDACION con detalle.motivo numero_repetido',
        })
        .optional(),
      justificantes: z
        .array(Id)
        .min(1)
        .max(5)
        .meta({ description: 'Obligatorio en una aportación de capital' })
        .optional(),
      cuentaDestino: Id.meta({
        description:
          'Obligatoria en una retirada de ganancias o una devolución de capital: la cuenta vigente de su uso. Si ya no lo es, ESTADO_NO_VALIDO. No se envía en una reinversión ni en una aportación',
      }).optional(),
    }),
    respuesta: { estado: 201, esquema: MovimientoCentral },
    errores: [
      'VALIDACION',
      'SALDO_INSUFICIENTE',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
      'ESTADO_NO_VALIDO',
    ],
  }),
  definirRuta({
    id: 'confirmarMovimientoTesoreria',
    metodo: 'post',
    ruta: '/admin/tesoreria/movimientos/{id}/confirmar',
    resumen:
      'Segunda persona, siempre antes de transferir. Ni quien lo pidió ni alguien con relación reciente. Ve completa la cuenta de destino. ESTADO_NO_VALIDO si esa cuenta ya no está vigente: se rechaza y se pide otra. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: MovimientoCentral },
    errores: [
      'SIN_PERMISO',
      'ESTADO_NO_VALIDO',
      'SALDO_INSUFICIENTE',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
    ],
  }),
  definirRuta({
    id: 'registrarTransferenciaTesoreria',
    metodo: 'post',
    ruta: '/admin/tesoreria/movimientos/{id}/transferir',
    resumen:
      'Registra la transferencia ya hecha. Solo quien lo confirmó, nunca quien lo pidió. Queda pendiente de que lo concilie una tercera persona. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      transferencia: z.string().min(3).max(60).meta({
        description:
          'Único entre todas las salidas bancarias. Si se repite, VALIDACION con detalle.motivo numero_repetido',
      }),
      justificantes: z
        .array(Id)
        .min(1)
        .max(5)
        .meta({ description: 'Archivos ya subidos. Al menos uno' }),
    }),
    respuesta: { estado: 200, esquema: MovimientoCentral },
    errores: [
      'SIN_PERMISO',
      'VALIDACION',
      'ESTADO_NO_VALIDO',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
    ],
  }),
  definirRuta({
    id: 'rechazarMovimientoTesoreria',
    metodo: 'post',
    ruta: '/admin/tesoreria/movimientos/{id}/rechazar',
    resumen:
      'Con motivo. Devuelve lo apartado. Si está por_transferir, solo quien lo confirmó y con sinTransferencia en true',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      motivo: z.string().min(4).max(300),
      sinTransferencia: z
        .boolean()
        .meta({ description: 'Confirma que el dinero no se transfirió' })
        .optional(),
    }),
    respuesta: { estado: 200, esquema: MovimientoCentral },
    errores: ['SIN_PERMISO', 'VALIDACION', 'ESTADO_NO_VALIDO', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'reasignarMovimientoTesoreria',
    metodo: 'post',
    ruta: '/admin/tesoreria/movimientos/{id}/reasignar',
    resumen:
      'Si quien lo confirmó no está disponible, pasa a otra persona transferirlo o rechazarlo. Solo por_transferir. La nueva persona tiene el permiso de la salida, no lo pidió y ve completa la cuenta de destino. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'reembolsos.reasignar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      usuario: Id,
      motivo: z.string().min(4).max(300),
      comprobadoEnBanco: z.literal(true).meta({
        description: 'Confirma que se comprobó en el banco que no se transfirió',
      }),
    }),
    respuesta: { estado: 200, esquema: MovimientoCentral },
    errores: ['SIN_PERMISO', 'VALIDACION', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'listarCuentasDestinoTesoreria',
    metodo: 'get',
    ruta: '/admin/tesoreria/cuentas-destino',
    resumen: 'Cuentas de destino de Send de ganancias o de capital, con los últimos 4 del número',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    consulta: z.strictObject({
      vigente: z.boolean().meta({ description: 'Sin él, todas' }).optional(),
    }),
    respuesta: { estado: 200, esquema: z.strictObject({ elementos: z.array(CuentaDestinoSend) }) },
  }),
  definirRuta({
    id: 'pedirCambioCuentaDestinoTesoreria',
    metodo: 'post',
    ruta: '/admin/tesoreria/cuentas-destino',
    resumen:
      'Pide registrar o cambiar la cuenta de destino de ganancias o de capital. Sustituye a otra petición pendiente del mismo uso. No cambia nada hasta que otra persona lo confirme. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    idempotente: true,
    cuerpo: z.strictObject({
      uso: z.enum(['ganancias', 'capital']),
      banco: z.string().min(2).max(80),
      titular: z.string().min(1).max(120),
      numero: z
        .string()
        .regex(/^[A-Z0-9]{8,34}$/)
        .meta({ description: 'Sin espacios ni guiones' }),
      motivo: z.string().min(4).max(300),
    }),
    respuesta: { estado: 201, esquema: CambioCuentaDestino },
    errores: ['SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'listarCambiosCuentaDestinoTesoreria',
    metodo: 'get',
    ruta: '/admin/tesoreria/cambios-cuenta-destino',
    resumen:
      'Altas y cambios de cuentas de destino de ganancias o de capital, para confirmar los pendientes',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    consulta: z.strictObject({
      estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(CambioCuentaDestino),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'confirmarCambioCuentaDestinoTesoreria',
    metodo: 'post',
    ruta: '/admin/tesoreria/cambios-cuenta-destino/{id}/confirmar',
    resumen:
      'Quien confirma escribe el número completo. La cuenta nueva pasa a ser la vigente de su uso; las salidas pedidas hacia la anterior ya no se pueden confirmar. Ni quien lo pidió ni alguien con relación reciente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      numero: z
        .string()
        .regex(/^[A-Z0-9]{8,34}$/)
        .meta({
          description:
            'Completo, obtenido del titular y no de quien lo pidió. Si no coincide, VALIDACION con detalle.motivo numero_no_coincide y no cambia nada',
        }),
    }),
    respuesta: { estado: 200, esquema: CambioCuentaDestino },
    errores: ['SIN_PERMISO', 'VALIDACION', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'rechazarCambioCuentaDestinoTesoreria',
    metodo: 'post',
    ruta: '/admin/tesoreria/cambios-cuenta-destino/{id}/rechazar',
    resumen: 'Con motivo. No cambia nada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'ganancias.retirar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: CambioCuentaDestino },
    errores: ['ESTADO_NO_VALIDO'],
  }),
  definirRuta({
    id: 'listarMovimientosIva',
    metodo: 'get',
    ruta: '/admin/iva/pagos',
    resumen: 'Pagos de IVA',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    consulta: z.strictObject({
      estado: z
        .enum([
          'por_confirmar',
          'por_verificar',
          'por_transferir',
          'completado',
          'rechazado',
          'caducado',
        ])
        .optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(MovimientoCentral),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'pedirMovimientoIva',
    metodo: 'post',
    ruta: '/admin/iva/pagos',
    resumen:
      'Pide pagar IVA. Una salida aparta el importe. Lo confirma otra persona. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    idempotente: true,
    cuerpo: z.strictObject({
      importe: XafPositivo,
      motivo: z.string().min(4).max(300),
      cuentaDestino: Id.meta({
        description: 'La cuenta vigente para el IVA. Si ya no lo es, ESTADO_NO_VALIDO',
      }),
    }),
    respuesta: { estado: 201, esquema: MovimientoCentral },
    errores: [
      'VALIDACION',
      'SALDO_INSUFICIENTE',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
      'ESTADO_NO_VALIDO',
    ],
  }),
  definirRuta({
    id: 'confirmarMovimientoIva',
    metodo: 'post',
    ruta: '/admin/iva/pagos/{id}/confirmar',
    resumen:
      'Segunda persona, siempre antes de transferir. Ni quien lo pidió ni alguien con relación reciente. Ve completa la cuenta de destino. ESTADO_NO_VALIDO si esa cuenta ya no está vigente: se rechaza y se pide otra. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: MovimientoCentral },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'registrarTransferenciaIva',
    metodo: 'post',
    ruta: '/admin/iva/pagos/{id}/transferir',
    resumen:
      'Registra la transferencia ya hecha. Solo quien lo confirmó, nunca quien lo pidió. Queda pendiente de que lo concilie una tercera persona. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      transferencia: z.string().min(3).max(60).meta({
        description:
          'Único entre todas las salidas bancarias. Si se repite, VALIDACION con detalle.motivo numero_repetido',
      }),
      justificantes: z
        .array(Id)
        .min(1)
        .max(5)
        .meta({ description: 'Archivos ya subidos. Al menos uno' }),
    }),
    respuesta: { estado: 200, esquema: MovimientoCentral },
    errores: [
      'SIN_PERMISO',
      'VALIDACION',
      'ESTADO_NO_VALIDO',
      'SEGUNDO_FACTOR',
      'OPERACION_EN_CURSO',
    ],
  }),
  definirRuta({
    id: 'rechazarMovimientoIva',
    metodo: 'post',
    ruta: '/admin/iva/pagos/{id}/rechazar',
    resumen:
      'Con motivo. Devuelve lo apartado. Si está por_transferir, solo quien lo confirmó y con sinTransferencia en true',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      motivo: z.string().min(4).max(300),
      sinTransferencia: z
        .boolean()
        .meta({ description: 'Confirma que el dinero no se transfirió' })
        .optional(),
    }),
    respuesta: { estado: 200, esquema: MovimientoCentral },
    errores: ['SIN_PERMISO', 'VALIDACION', 'ESTADO_NO_VALIDO', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'reasignarMovimientoIva',
    metodo: 'post',
    ruta: '/admin/iva/pagos/{id}/reasignar',
    resumen:
      'Si quien lo confirmó no está disponible, pasa a otra persona transferirlo o rechazarlo. Solo por_transferir. La nueva persona tiene el permiso de la salida, no lo pidió y ve completa la cuenta de destino. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'reembolsos.reasignar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      usuario: Id,
      motivo: z.string().min(4).max(300),
      comprobadoEnBanco: z.literal(true).meta({
        description: 'Confirma que se comprobó en el banco que no se transfirió',
      }),
    }),
    respuesta: { estado: 200, esquema: MovimientoCentral },
    errores: ['SIN_PERMISO', 'VALIDACION', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'listarCuentasDestinoIva',
    metodo: 'get',
    ruta: '/admin/iva/cuentas-destino',
    resumen: 'Cuentas de destino de Send del IVA, con los últimos 4 del número',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    consulta: z.strictObject({
      vigente: z.boolean().meta({ description: 'Sin él, todas' }).optional(),
    }),
    respuesta: { estado: 200, esquema: z.strictObject({ elementos: z.array(CuentaDestinoSend) }) },
  }),
  definirRuta({
    id: 'pedirCambioCuentaDestinoIva',
    metodo: 'post',
    ruta: '/admin/iva/cuentas-destino',
    resumen:
      'Pide registrar o cambiar la cuenta de destino del IVA. Sustituye a otra petición pendiente del mismo uso. No cambia nada hasta que otra persona lo confirme. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    idempotente: true,
    cuerpo: z.strictObject({
      banco: z.string().min(2).max(80),
      titular: z.string().min(1).max(120),
      numero: z
        .string()
        .regex(/^[A-Z0-9]{8,34}$/)
        .meta({ description: 'Sin espacios ni guiones' }),
      motivo: z.string().min(4).max(300),
    }),
    respuesta: { estado: 201, esquema: CambioCuentaDestino },
    errores: ['SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'listarCambiosCuentaDestinoIva',
    metodo: 'get',
    ruta: '/admin/iva/cambios-cuenta-destino',
    resumen: 'Altas y cambios de cuentas de destino del IVA, para confirmar los pendientes',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    consulta: z.strictObject({
      estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(CambioCuentaDestino),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'confirmarCambioCuentaDestinoIva',
    metodo: 'post',
    ruta: '/admin/iva/cambios-cuenta-destino/{id}/confirmar',
    resumen:
      'Quien confirma escribe el número completo. La cuenta nueva pasa a ser la vigente de su uso; las salidas pedidas hacia la anterior ya no se pueden confirmar. Ni quien lo pidió ni alguien con relación reciente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      numero: z
        .string()
        .regex(/^[A-Z0-9]{8,34}$/)
        .meta({
          description:
            'Completo, obtenido del titular y no de quien lo pidió. Si no coincide, VALIDACION con detalle.motivo numero_no_coincide y no cambia nada',
        }),
    }),
    respuesta: { estado: 200, esquema: CambioCuentaDestino },
    errores: ['SIN_PERMISO', 'VALIDACION', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR'],
  }),
  definirRuta({
    id: 'rechazarCambioCuentaDestinoIva',
    metodo: 'post',
    ruta: '/admin/iva/cambios-cuenta-destino/{id}/rechazar',
    resumen: 'Con motivo. No cambia nada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'iva.pagar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: CambioCuentaDestino },
    errores: ['ESTADO_NO_VALIDO'],
  }),
  definirRuta({
    id: 'listarTransferenciasDevueltas',
    metodo: 'get',
    ruta: '/admin/transferencias-devueltas',
    resumen:
      'Salidas que el banco devolvió, para confirmar las pendientes. La cajera ve solo reembolsos y cobros de comisión',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.operar',
    consulta: z.strictObject({
      estado: z.enum(['pendiente', 'completado', 'rechazado', 'caducado']).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(TransferenciaDevuelta),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'registrarTransferenciaDevuelta',
    metodo: 'post',
    ruta: '/admin/banco/operaciones/{id}/devuelta',
    resumen:
      'Registra que el banco devolvió una salida ya transferida, con su justificante. No mueve dinero hasta que otra persona lo confirme. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.operar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({
      importe: XafPositivo.meta({ description: 'Si no es el mismo de la salida, VALIDACION' }),
      numero: z.string().min(3).max(60).meta({
        description:
          'Único entre todas las entradas bancarias sin rechazar ni anular: recargas, aportaciones y transferencias devueltas. Si se repite, VALIDACION con detalle.motivo numero_repetido',
      }),
      fechaValor: fecha(),
      justificantes: z
        .array(Id)
        .min(1)
        .max(5)
        .meta({ description: 'Archivos ya subidos. Al menos uno' }),
      motivo: z.string().min(4).max(300),
    }),
    respuesta: { estado: 201, esquema: TransferenciaDevuelta },
    errores: ['VALIDACION', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'confirmarTransferenciaDevuelta',
    metodo: 'post',
    ruta: '/admin/transferencias-devueltas/{id}/confirmar',
    resumen:
      'Tras verla en el banco. El importe vuelve a la cuenta de la que salió, por ejemplo el saldo del master. Si el master ya está de baja, queda en fondos por devolver. Ni quien la registró ni alguien con relación reciente. Requiere sesión reforzada',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.verificar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    respuesta: { estado: 200, esquema: TransferenciaDevuelta },
    errores: ['SIN_PERMISO', 'ESTADO_NO_VALIDO', 'SEGUNDO_FACTOR', 'OPERACION_EN_CURSO'],
  }),
  definirRuta({
    id: 'rechazarTransferenciaDevuelta',
    metodo: 'post',
    ruta: '/admin/transferencias-devueltas/{id}/rechazar',
    resumen: 'Con motivo. No mueve dinero',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.verificar',
    idempotente: true,
    parametros: z.strictObject({ id: Id }),
    cuerpo: z.strictObject({ motivo: z.string().min(4).max(300) }),
    respuesta: { estado: 200, esquema: TransferenciaDevuelta },
    errores: ['ESTADO_NO_VALIDO', 'OPERACION_EN_CURSO'],
  }),
] as const;
