import { z } from 'zod';
import {
  Aprobacion,
  EfectivoDevuelto,
  Informe,
  ReembolsoConciliacion,
  RegistroAuditoria,
} from '../esquemas/admin-informes.js';
import { Id, OperacionBancaria, ReclamacionMaster, Xaf } from '../esquemas/comunes.js';
import { fecha } from '../registro.js';
import { definirRuta } from '../ruta.js';

export const rutasAdminInformes = [
  definirRuta({
    id: 'obtenerInforme',
    metodo: 'get',
    ruta: '/admin/informes',
    resumen: 'Calculado desde el libro. JSON o CSV',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'operaciones.ver',
    consulta: z.strictObject({ desde: fecha(), hasta: fecha() }),
    respuesta: { estado: 200, esquema: Informe, csv: true },
  }),
  definirRuta({
    id: 'listarReembolsosConciliacion',
    metodo: 'get',
    ruta: '/admin/informes/reembolsos',
    resumen:
      'Todos los reembolsos con algún paso dado en el periodo, para conciliar con el banco. JSON o CSV',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'operaciones.ver',
    consulta: z.strictObject({
      desde: fecha(),
      hasta: fecha(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(ReembolsoConciliacion),
        siguiente: z.string().nullable(),
        totalAprobado: Xaf.meta({
          description: 'Suma de los aprobados dentro del periodo, sin contar la paginación',
        }),
      }),
      csv: true,
    },
  }),
  definirRuta({
    id: 'listarAprobaciones',
    metodo: 'get',
    ruta: '/admin/aprobaciones',
    resumen: 'Informe de acciones de dos personas, con ambas. JSON o CSV',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'auditoria.ver',
    consulta: z.strictObject({
      desde: fecha(),
      hasta: fecha(),
      tipo: z
        .enum([
          'tarifa',
          'telefono_agencia',
          'telefono_usuario',
          'alta_superadmin',
          'ascenso',
          'restablecimiento',
          'cuenta_bancaria',
          'reembolso',
          'telefono_master',
          'recarga_interna',
          'reinversion',
          'aportacion_capital',
          'devolucion_capital',
          'retirada_ganancias',
          'pago_iva',
          'devolucion_comision',
          'liquidacion_master',
          'baja_master',
          'parametro',
          'transferencia_devuelta',
          'levantar_espera',
          'incidencia',
          'devolucion_fondos',
          'compensacion_reclamacion',
          'reclamacion_incobrable',
        ])
        .optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({ elementos: z.array(Aprobacion), siguiente: z.string().nullable() }),
      csv: true,
    },
  }),
  definirRuta({
    id: 'listarAuditoria',
    metodo: 'get',
    ruta: '/admin/auditoria',
    resumen: 'Solo lectura',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'auditoria.ver',
    consulta: z.strictObject({
      texto: z.string().max(60).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(RegistroAuditoria),
        siguiente: z.string().nullable(),
      }),
    },
  }),
  definirRuta({
    id: 'obtenerConciliacion',
    metodo: 'get',
    ruta: '/admin/informes/conciliacion',
    resumen:
      'Operaciones bancarias registradas en el periodo: verificadas, pendientes y no encontradas. JSON o CSV',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'banco.verificar',
    consulta: z.strictObject({
      desde: fecha(),
      hasta: fecha(),
      sentido: z.enum(['entrada', 'salida']).optional(),
      estado: z
        .enum(['por_verificar', 'verificada', 'conciliada', 'no_encontrada', 'anulada'])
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
        verificado: Xaf.meta({ description: 'Verificadas y conciliadas' }),
        pendiente: Xaf,
        noEncontrado: Xaf,
      }),
      csv: true,
    },
  }),
  definirRuta({
    id: 'informeEfectivoDevuelto',
    metodo: 'get',
    ruta: '/admin/informes/efectivo-devuelto',
    resumen:
      'Anulaciones de agencia y entregas a remitentes, con la prueba usada y el aviso enviado. JSON o CSV',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'operaciones.ver',
    consulta: z.strictObject({
      desde: fecha(),
      hasta: fecha(),
      prueba: z.enum(['sms', 'codigo_cobro', 'documento']).optional(),
      aviso: z.enum(['pendiente', 'enviado', 'fallido']).optional(),
      agencia: Id.optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(EfectivoDevuelto),
        siguiente: z.string().nullable(),
      }),
      csv: true,
    },
  }),
  definirRuta({
    id: 'informeReclamacionesMasters',
    metodo: 'get',
    ruta: '/admin/informes/reclamaciones-masters',
    resumen:
      'Lo que Send adelantó en incidencias, lo compensado, lo que debe cada master y las pérdidas. JSON o CSV',
    etiqueta: 'admin',
    apps: ['admin'],
    permiso: 'operaciones.ver',
    consulta: z.strictObject({
      desde: fecha(),
      hasta: fecha(),
      master: Id.optional(),
      estado: z.enum(['abierta', 'saldada', 'incobrable']).optional(),
      cursor: z.string().optional(),
      limite: z.int().min(1).max(100).meta({ default: 25 }).optional(),
    }),
    respuesta: {
      estado: 200,
      esquema: z.strictObject({
        elementos: z.array(ReclamacionMaster),
        siguiente: z.string().nullable(),
      }),
      csv: true,
    },
  }),
] as const;
