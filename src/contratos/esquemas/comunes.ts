import { z } from 'zod';
import { registrar, fechaHora, fecha, uuid } from '../registro.js';
import { importeComoTexto } from '../xaf.js';

export const Xaf = importeComoTexto(/^(0|[1-9]\d{0,14})$/).meta({
  description: 'Importe en XAF, entero, como texto',
  examples: ['100000'],
});
registrar(Xaf, 'Xaf');

export const XafConSigno = importeComoTexto(/^-?(0|[1-9]\d{0,14})$/).meta({ examples: ['-30000'] });
registrar(XafConSigno, 'XafConSigno');

export const XafPositivo = importeComoTexto(/^[1-9]\d{0,14}$/).meta({
  description: 'Importe en XAF mayor que 0, entero, como texto. Ninguna entrada de dinero admite 0',
  examples: ['100000'],
});
registrar(XafPositivo, 'XafPositivo');

export const Telefono = z
  .string()
  .regex(/^\+240\d{9}$/)
  .meta({ examples: ['+240222123456'] });
registrar(Telefono, 'Telefono');

/**
 * Número de cuenta bancaria completo, sin espacios ni guiones. Solo sale en las salidas que dice
 * `docs/02`; en las demás, los últimos 4.
 */
export const NumeroDeCuenta = z
  .string()
  .regex(/^[A-Z0-9]{8,34}$/)
  .meta({ description: 'Número de cuenta completo, sin espacios ni guiones' });
registrar(NumeroDeCuenta, 'NumeroDeCuenta');

export const FechaHora = fechaHora().meta({ description: 'UTC. Se muestra en Africa/Malabo' });
registrar(FechaHora, 'FechaHora');

export const Referencia = z
  .string()
  .regex(/^[A-Z0-9]{10}$/)
  .meta({ description: 'Pública. No sirve para cobrar', examples: ['SD7K2M9QXA'] });
registrar(Referencia, 'Referencia');

export const Id = uuid();
registrar(Id, 'Id');

export const MotivoNoConfirmar = z
  .enum(['solicitante', 'relacion_reciente', 'participo', 'paso_pendiente', 'estado'])
  .meta({
    description:
      'Por qué quien pregunta no puede confirmarla. solicitante: la pidió, o es la persona afectada. relacion_reciente: la regla de los 30 días. participo: en una incidencia, la abrió, la reabrió o resolvió la primera. paso_pendiente: falta un paso antes, como comprobar el teléfono nuevo. estado: ya no está pendiente de confirmar',
  });
registrar(MotivoNoConfirmar, 'MotivoNoConfirmar');

/** Campos de toda petición de dos personas (petición 24 de las aplicaciones). */
export const camposDeConfirmacion = {
  puedeConfirmar: z.boolean().meta({
    description:
      'Si quien pregunta puede confirmarla ahora. En una incidencia, resolverla; en una tarifa, aprobarla; en una espera, confirmar su levantamiento',
  }),
  motivoNoConfirmar: MotivoNoConfirmar.nullable().meta({
    description: 'null si puedeConfirmar es true',
  }),
};

export const Ciudad = z
  .string()
  .min(2)
  .max(40)
  .meta({ examples: ['Bata'] });
registrar(Ciudad, 'Ciudad');

export const EstadoOperacion = z.enum(['pendiente', 'pagada', 'anulada', 'caducada']);
registrar(EstadoOperacion, 'EstadoOperacion');

export const EstadoCuenta = z
  .enum(['invitada', 'activa', 'bloqueada', 'en_liquidacion', 'desactivada'])
  .meta({
    description:
      'invitada: aún no se ha activado, o se restableció su acceso. bloqueada: ver bloqueo.origen; automatico es temporal, no cierra sesiones y no afecta a dispositivos reconocidos; master y central cierran sesiones e impiden entrar sin plazo. en_liquidacion: solo un master; no opera, su red está bloqueada y la central le devuelve su dinero. desactivada: baja; la de un punto de venta o del personal solo la revierte un superadmin, la de un master es definitiva',
  });
registrar(EstadoCuenta, 'EstadoCuenta');

export const CuentaBancaria = z.strictObject({
  banco: z.string().min(2).max(80),
  titular: z.string().min(1).max(120),
  ultimos4: z
    .string()
    .regex(/^[A-Z0-9]{4}$/)
    .meta({ description: 'Últimos 4 caracteres del número' }),
});
registrar(CuentaBancaria, 'CuentaBancaria');

export const Bloqueo = z.strictObject({
  origen: z
    .enum(['automatico', 'master', 'central'])
    .meta({ description: 'Si hay varios, se muestra el de la central' }),
  motivo: z.string().nullable().meta({ description: 'null para un master si lo puso la central' }),
  desde: FechaHora,
  hasta: FechaHora.nullable().meta({
    description: 'Fin de un bloqueo automático. null si es manual: no tiene plazo',
  }),
});
registrar(Bloqueo, 'Bloqueo');

export const TipoOperacion = z.enum([
  'envio_agencia',
  'envio_app',
  'recarga_monedero',
  'retiro_monedero',
  'recarga_master',
  'recarga_interna',
  'recarga_agente',
  'retirada_agente',
  'recogida_comision',
  'comision_a_saldo',
  'reembolso_master',
  'comision_efectivo',
  'reinversion',
  'aportacion_capital',
  'devolucion_capital',
  'retirada_ganancias',
  'pago_iva',
  'devolucion_fondos',
  'compensacion_reclamacion',
]);
registrar(TipoOperacion, 'TipoOperacion');

export const Rol = z.enum(['superadmin', 'gestor', 'cajera_central', 'contable', 'master']);
registrar(Rol, 'Rol');

export const Producto = z.enum([
  'envio_agencia',
  'envio_app',
  'recarga_monedero',
  'retiro_monedero',
  'monedero',
]);
registrar(Producto, 'Producto');

export const TipoMaster = z.enum(['interno', 'capital_propio']).meta({
  description:
    'Se deduce, no se edita: el master de la empresa es interno (su parte de la comisión es 0 %) y todos los demás son capital_propio',
});
registrar(TipoMaster, 'TipoMaster');

export const MasterResumen = z.strictObject({
  id: Id,
  nombre: z.string().min(1).max(120),
  tipo: TipoMaster,
});
registrar(MasterResumen, 'MasterResumen');

export const Espera = z
  .strictObject({
    causa: z.enum(['contrasena', 'pin', 'telefono']),
    hasta: FechaHora,
    topeEnvios: Xaf.nullable().meta({
      description:
        'Solo en un punto de venta: suma de importes que puede enviar o recargar a monederos durante la espera. null en los demás: no pueden sacar nada',
    }),
    disponible: Xaf.nullable().meta({
      description:
        'Lo que queda del tope, para envíos y recargas de monedero juntos. null si no hay tope',
    }),
  })
  .meta({
    description:
      'Salidas de dinero en espera tras recuperar la contraseña, desbloquear el PIN o cambiar el teléfono',
  });
registrar(Espera, 'Espera');

export const Yo = z.strictObject({
  id: Id,
  tipo: z.enum(['cliente', 'agente', 'central', 'master']),
  nombre: z.string().min(1).max(120),
  rol: Rol.nullable(),
  permisos: z.array(z.string()),
  agencia: z
    .strictObject({ id: Id, nombre: z.string().min(1).max(120), ciudad: Ciudad })
    .nullable(),
  master: MasterResumen.nullable().meta({ description: 'Solo para el rol master' }),
  pinCreado: z.boolean(),
  pinBloqueado: z.boolean(),
  espera: Espera.nullable().meta({
    description: 'null si no hay ninguna. Muestra cuánto queda y hasta cuándo',
  }),
});
registrar(Yo, 'Yo');

export const Destinatario = z.strictObject({
  nombre: z.string().min(1).max(120),
  telefono: Telefono,
  ciudad: Ciudad,
});
registrar(Destinatario, 'Destinatario');

export const Alerta = z.strictObject({
  id: Id,
  tipo: z
    .enum([
      'saldo_bajo',
      'envio_sin_cobrar',
      'pin_bloqueado',
      'rafaga',
      'diferencia_caja',
      'sms_fallido',
      'libro_descuadrado',
      'codigo_recuperacion',
      'cuenta_bloqueada',
      'reembolso_detenido',
      'dos_personas',
      'comando_servidor',
      'no_en_banco',
      'conciliacion_vencida',
      'justificante_repetido',
      'devolucion_sin_saldo',
      'devolucion_sin_codigo',
      'transferencia_devuelta',
      'incidencia_sin_saldo',
      'telefono_repetido',
      'pago_misma_red',
      'incidencias_cobro_repetidas',
    ])
    .meta({
      description:
        'pago_misma_red: la agencia de origen y la que pagó son del mismo master. incidencias_cobro_repetidas: una agencia acumula 2 o más incidencias de cobro en 30 días',
    }),
  gravedad: z.enum(['alta', 'media', 'baja']).meta({
    description:
      'envio_sin_cobrar es alta si el master de origen está en liquidación. transferencia_devuelta es siempre alta: un master de baja tiene fondos por devolver',
  }),
  texto: z.string(),
  objeto: z.string().nullable(),
  creada: FechaHora,
  resuelta: FechaHora.nullable(),
});
registrar(Alerta, 'Alerta');

export const AgenciaAdmin = z.strictObject({
  id: Id,
  master: MasterResumen.meta({
    description: 'El tipo del punto de venta es el de su master. Nunca cambia de master',
  }),
  nombre: z.string().min(1).max(120),
  ciudad: Ciudad,
  direccion: z.string(),
  horario: z.string(),
  telefonoPublico: Telefono.meta({ description: 'Se muestra a los clientes' }),
  telefonoAcceso: Telefono.meta({
    description:
      'Para entrar y recuperar la cuenta. Único entre todas las cuentas. Se cambia en su propia ruta',
  }),
  activa: z.boolean(),
  operativa: z
    .boolean()
    .meta({ description: 'false si está de baja o bloqueada, o lo está su master' }),
  saldo: Xaf,
  efectivo: Xaf,
  comision: Xaf.meta({ description: 'Generada y pendiente de que su master la recoja' }),
  ultimaActividad: FechaHora.nullable(),
  recargasPendientes: z
    .int()
    .min(0)
    .meta({ description: 'Recargas de su master que aún no ha aceptado' }),
  importePendiente: Xaf.meta({
    description: 'Suma de las recargas pendientes. No está incluida en el saldo',
  }),
  estadoCuenta: EstadoCuenta.meta({ description: 'De la cuenta del titular' }),
  segundoFactorActivo: z
    .boolean()
    .meta({ description: 'El titular ya comprobó su teléfono por SMS. El agente no usa TOTP' }),
  invitacionCaducaEn: FechaHora.nullable().meta({
    description: 'null si no hay un enlace vigente',
  }),
  bloqueo: Bloqueo.nullable().meta({ description: 'null si no está bloqueada' }),
});
registrar(AgenciaAdmin, 'AgenciaAdmin');

export const CuentaDestino = z.strictObject({
  banco: z.string().min(2).max(80),
  titular: z.string().min(1).max(120),
  ultimos4: z
    .string()
    .regex(/^[A-Z0-9]{4}$/)
    .meta({ description: 'Últimos 4 caracteres del número' }),
  numero: NumeroDeCuenta.nullable().meta({
    description: 'Completo solo para quien lo tiene en_proceso. null para los demás',
  }),
});
registrar(CuentaDestino, 'CuentaDestino');

export const ReembolsoAdmin = z.strictObject({
  id: Id,
  master: z.string().min(1).max(120),
  importe: Xaf,
  origen: z.enum(['saldo', 'comision']).meta({
    description: 'Del saldo del master o de su comisión recogida. Si no se paga, vuelve ahí',
  }),
  estado: z.enum(['pendiente', 'en_proceso', 'aprobado', 'rechazado', 'anulado']).meta({
    description:
      'en_proceso: la central lo tomó y puede haber hecho la transferencia; el master ya no puede anularlo. anulado: lo anuló el master',
  }),
  enRevision: z.boolean().meta({
    description:
      'La cuenta bancaria cambió después de pedirlo. Está bloqueado hasta que la central lo revise',
  }),
  cuentaDestino: CuentaDestino,
  creado: FechaHora,
  pedidoPor: z.string().min(1).max(120).nullable().meta({
    description: 'Quien lo pidió, si fue la central en una liquidación. null si lo pidió el master',
  }),
  tomadoPor: z
    .string()
    .min(1)
    .max(120)
    .nullable()
    .meta({ description: 'Quien lo tiene en proceso, o lo resolvió tras tomarlo' }),
  tomadoEn: FechaHora.nullable().meta({
    description: 'Cuándo pasó a en_proceso. Reasignarlo no lo cambia',
  }),
  tomadoPorMi: z
    .boolean()
    .meta({ description: 'Si es true y está en_proceso, quien pregunta puede resolverlo' }),
  confirmacion: z.enum(['no_necesaria', 'pendiente', 'confirmada']).meta({
    description:
      'De otra persona, si la suma de lo tomado para ese master en 24 horas alcanza el parámetro reembolso_confirmacion_desde. Con pendiente no se puede transferir. no_necesaria también antes de tomarlo',
  }),
  confirmadoPor: z.string().min(1).max(120).nullable(),
  puedeTransferir: z.boolean().meta({
    description:
      'true si está en_proceso, sin revisión pendiente y con la confirmación que necesite',
  }),
  transferencia: z.string().min(3).max(60).nullable(),
  operacionBancaria: Id.nullable().meta({ description: 'null hasta aprobarlo' }),
  conciliacion: z.enum(['pendiente', 'conciliada', 'no_encontrada', 'devuelta']).nullable().meta({
    description:
      'Comprobación en el banco después de aprobarlo. null si no está aprobado. devuelta: el banco devolvió la transferencia y el importe volvió a su origen',
  }),
  motivoRechazo: z.string().min(4).max(300).nullable(),
  tomableDesde: FechaHora.nullable().meta({
    description:
      'En una liquidación con una cuenta bancaria de menos de 30 días: hasta entonces no se puede tomar. null si no hay espera',
  }),
});
registrar(ReembolsoAdmin, 'ReembolsoAdmin');

export const Invitacion = z.strictObject({
  enlaceVisible: z.boolean().meta({
    description: 'false al repetir la petición con la misma clave: el enlace ya se mostró',
  }),
  enlace: z.url().nullable().meta({
    description:
      'Un solo uso. Se muestra una vez; null si enlaceVisible es false. Forma: https://<origen>/activar#t=<token>, con el origen de la app de la cuenta: el de administración para la central y los masters, el del punto de venta para los agentes. El token va tras #, así que el navegador no lo envía a ningún servidor: la app lo lee y lo manda como token en acceso/invitacion/codigo y completar',
  }),
  caduca: FechaHora,
});
registrar(Invitacion, 'Invitacion');

export const CambioTelefono = z.strictObject({
  id: Id,
  cuenta: Id.meta({ description: 'Agencia, master o usuario, según la ruta' }),
  nombre: z.string().min(1).max(120),
  telefonoAnterior: Telefono,
  telefonoNuevo: Telefono,
  telefonoComprobado: z.boolean().meta({
    description:
      'Ya se introdujo el código enviado al número nuevo. Sin esto no se puede confirmar',
  }),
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
registrar(CambioTelefono, 'CambioTelefono');

export const TipoOperacionCliente = z.enum([
  'envio_agencia',
  'envio_app',
  'recarga_monedero',
  'retiro_monedero',
]);
registrar(TipoOperacionCliente, 'TipoOperacionCliente');

export const RecargaPunto = z.strictObject({
  id: Id,
  agencia: z.strictObject({ id: Id, nombre: z.string().min(1).max(120) }),
  importe: Xaf,
  estado: z.enum(['pendiente', 'aceptada', 'anulada']),
  creada: FechaHora,
  aceptada: FechaHora.nullable(),
  motivoAnulacion: z.string().min(4).max(300).nullable(),
  anuladaEn: FechaHora.nullable(),
});
registrar(RecargaPunto, 'RecargaPunto');

export const Recogida = z.strictObject({
  total: Xaf,
  agencias: z.array(z.strictObject({ id: Id, nombre: z.string().min(1).max(120), importe: Xaf })),
});
registrar(Recogida, 'Recogida');

export const JustificanteCentral = z.strictObject({
  id: Id,
  tipo: z.enum(['image/jpeg', 'image/png', 'application/pdf']),
  tamano: z.int().min(1).meta({ description: 'Bytes' }),
  subidoEn: FechaHora,
  sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .meta({ description: 'Del archivo recibido' }),
  subidoPor: z.string().min(1).max(120),
  motivo: z
    .string()
    .min(4)
    .max(300)
    .nullable()
    .meta({ description: 'Solo en los añadidos después' }),
  repetidoEn: z
    .array(Id)
    .meta({ description: 'Otras operaciones bancarias con el mismo archivo. Vacío si es único' }),
});
registrar(JustificanteCentral, 'JustificanteCentral');

export const OperacionBancaria = z.strictObject({
  id: Id,
  tipo: z.enum([
    'recarga_master',
    'aportacion_capital',
    'reembolso_master',
    'comision_efectivo',
    'retirada_ganancias',
    'pago_iva',
    'devolucion_capital',
    'devolucion_fondos',
  ]),
  sentido: z.enum(['entrada', 'salida']),
  importe: Xaf,
  numero: z.string().min(3).max(60).meta({
    description: 'De ingreso o de transferencia. Único dentro de su sentido, entrada o salida',
  }),
  master: MasterResumen.nullable(),
  estado: z
    .enum(['por_verificar', 'verificada', 'conciliada', 'no_encontrada', 'anulada', 'devuelta'])
    .meta({
      description:
        'verificada: entrada comprobada en el banco. conciliada: salida comprobada. no_encontrada: no aparece; una salida puede conciliarse después, una entrada queda rechazada. devuelta: el banco devolvió una salida, dos personas lo confirmaron y el importe volvió a su cuenta de origen',
    }),
  registradaPor: z.string().min(1).max(120),
  registradaEn: FechaHora,
  vence: FechaHora.nullable().meta({
    description: 'En una salida, cuándo se crea la alerta grave si sigue por_verificar',
  }),
  puedeVerificar: z.boolean().meta({
    description:
      'false si quien pregunta la registró, tomó o transfirió, o tiene relación reciente con quien lo hizo',
  }),
  justificantes: z.array(JustificanteCentral),
  verificacion: z
    .strictObject({
      por: z.string().min(1).max(120),
      en: FechaHora,
      fechaValor: fecha().nullable(),
      importeVisto: Xaf.nullable(),
      nota: z.string().min(4).max(300),
    })
    .nullable(),
});
registrar(OperacionBancaria, 'OperacionBancaria');

export const RecargaMaster = z.strictObject({
  id: Id,
  master: MasterResumen,
  importe: Xaf,
  origen: z
    .enum(['banco', 'tesoreria'])
    .meta({ description: 'tesoreria: solo hacia el master de la empresa' }),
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
    .meta({
      description:
        'De banco: solicitada (si la pidió el master), registrada, verificada, aceptada. De tesorería: por_confirmar (si es grande), lista, aceptada. El saldo solo sube en aceptada',
    }),
  numeroIngreso: z.string().min(3).max(60).nullable().meta({
    description:
      'Único entre todas las entradas bancarias sin rechazar ni anular: recargas, aportaciones y transferencias devueltas. Si se repite, VALIDACION con detalle.motivo numero_repetido. null si es de tesorería',
  }),
  operacionBancaria: Id.nullable().meta({
    description: 'null si es de tesorería o aún no se registró',
  }),
  justificantes: z.array(JustificanteCentral),
  creadaPor: z.string().min(1).max(120),
  creada: FechaHora,
  confirmadaPor: z
    .string()
    .min(1)
    .max(120)
    .nullable()
    .meta({ description: 'Segunda persona, en una recarga grande de tesorería' }),
  aceptada: FechaHora.nullable(),
  cerradaPor: z
    .string()
    .min(1)
    .max(120)
    .nullable()
    .meta({ description: 'Quien la rechazó o anuló' }),
  motivoCierre: z.string().min(4).max(300).nullable(),
});
registrar(RecargaMaster, 'RecargaMaster');

export const ReclamacionMaster = z.strictObject({
  id: Id,
  master: MasterResumen,
  agencia: z.strictObject({ id: Id, nombre: z.string().min(1).max(120) }),
  incidencia: Id,
  referencia: Referencia,
  importe: Xaf.meta({ description: 'Lo que adelantó Send' }),
  fecha: FechaHora,
  estado: z.enum(['abierta', 'saldada', 'incobrable']).meta({
    description:
      'saldada: compensada por completo. incobrable: lo que faltaba es una pérdida de Send',
  }),
  compensado: Xaf,
  pendiente: Xaf.meta({ description: '0 si está cerrada' }),
  perdida: Xaf.meta({ description: 'Lo declarado incobrable. 0 en los demás casos' }),
  cerradaEn: FechaHora.nullable(),
});
registrar(ReclamacionMaster, 'ReclamacionMaster');
