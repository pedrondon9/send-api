import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { bytea, inet, momento } from '../../infra/base-de-datos/columnas.js';

/**
 * Personas que entran en Send. `estado` es el de su cuenta: los bloqueos van en `usuario_bloqueo`,
 * porque puede haber varios a la vez, y el de un master o una agencia, en su tabla.
 */
export const usuario = pgTable(
  'usuario',
  {
    id: uuid().primaryKey().defaultRandom(),
    tipo: text().$type<'cliente' | 'agente' | 'master' | 'central'>().notNull(),
    nombre: text().notNull(),
    telefonoAcceso: text('telefono_acceso').notNull(),
    // Solo la central: entra con usuario, no con teléfono
    nombreUsuario: text('nombre_usuario'),
    rol: text().$type<'superadmin' | 'gestor' | 'cajera_central' | 'contable'>(),
    contrasenaHash: text('contrasena_hash'),
    estado: text().$type<'invitada' | 'activa' | 'desactivada'>().notNull().default('invitada'),
    creadoPor: uuid('creado_por').references((): AnyPgColumn => usuario.id),
    creadoConComando: boolean('creado_con_comando').notNull().default(false),
    creadoEn: momento('creado_en').notNull().defaultNow(),
  },
  (t) => [
    check('usuario_tipo', sql`${t.tipo} IN ('cliente', 'agente', 'master', 'central')`),
    check('usuario_nombre', sql`length(btrim(${t.nombre})) > 0`),
    check('usuario_telefono', sql`${t.telefonoAcceso} ~ '^\\+240[0-9]{9}$'`),
    check('usuario_nombre_usuario', sql`${t.nombreUsuario} ~ '^[a-z0-9][a-z0-9._-]{2,59}$'`),
    check(
      'usuario_central',
      sql`(${t.tipo} = 'central') = (${t.rol} IS NOT NULL) AND (${t.tipo} = 'central') = (${t.nombreUsuario} IS NOT NULL)`,
    ),
    check('usuario_rol', sql`${t.rol} IN ('superadmin', 'gestor', 'cajera_central', 'contable')`),
    check('usuario_estado', sql`${t.estado} IN ('invitada', 'activa', 'desactivada')`),
    // Una cuenta activa tiene contraseña; al restablecer el acceso vuelve a `invitada`
    check(
      'usuario_con_contrasena',
      sql`${t.estado} <> 'activa' OR ${t.contrasenaHash} IS NOT NULL`,
    ),
    // El teléfono de una cuenta de baja queda libre (decisión 75)
    uniqueIndex('usuario_un_telefono')
      .on(t.telefonoAcceso)
      .where(sql`${t.estado} <> 'desactivada'`),
    uniqueIndex('usuario_un_nombre').on(t.nombreUsuario),
  ],
);

const dueno = () =>
  uuid('usuario_id')
    .notNull()
    .references(() => usuario.id);

/** Quién creó, cambió de rol, restableció o cambió el teléfono de quién (regla de los 30 días). */
export const vinculoCuentas = pgTable(
  'vinculo_cuentas',
  {
    id: uuid().primaryKey().defaultRandom(),
    autorId: uuid('autor_id')
      .notNull()
      .references(() => usuario.id),
    afectadaId: uuid('afectada_id')
      .notNull()
      .references(() => usuario.id),
    tipo: text().$type<'creacion' | 'rol' | 'restablecimiento' | 'telefono'>().notNull(),
    fecha: momento('fecha').notNull().defaultNow(),
  },
  (t) => [
    check('vinculo_tipo', sql`${t.tipo} IN ('creacion', 'rol', 'restablecimiento', 'telefono')`),
    check('vinculo_dos_personas', sql`${t.autorId} <> ${t.afectadaId}`),
    index('vinculo_autor').on(t.autorId, t.fecha),
    index('vinculo_afectada').on(t.afectadaId, t.fecha),
  ],
);

export const credencialPin = pgTable(
  'credencial_pin',
  {
    usuarioId: dueno().primaryKey(),
    hash: text().notNull(),
    fallos: smallint().notNull().default(0),
    /** Sin plazo: lo quita quien puede desbloquearlo, que borra la fila. */
    bloqueadoEn: momento('bloqueado_en'),
    /** El intento que lo bloqueó: si resulta correcto, lo deshace solo él. */
    bloqueadoPorIntento: uuid('bloqueado_por_intento'),
    creadoEn: momento('creado_en').notNull().defaultNow(),
  },
  (t) => [
    check('credencial_pin_fallos', sql`${t.fallos} BETWEEN 0 AND 3`),
    check('credencial_pin_bloqueo', sql`(${t.bloqueadoEn} IS NULL) = (${t.fallos} < 3)`),
  ],
);

/** Salidas de dinero en espera tras recuperar el acceso (docs/02). Como mucho, una abierta. */
export const esperaSalidas = pgTable(
  'espera_salidas',
  {
    id: uuid().primaryKey().defaultRandom(),
    usuarioId: dueno(),
    causa: text().$type<'contrasena' | 'pin' | 'telefono'>().notNull(),
    /** Del primer hecho: el total de envíos cuenta desde aquí aunque el plazo se alargue. */
    desde: momento('desde').notNull(),
    hasta: momento('hasta').notNull(),
    topeEnvios: bigint('tope_envios', { mode: 'bigint' }),
    terminadaEn: momento('terminada_en'),
  },
  (t) => [
    check('espera_causa', sql`${t.causa} IN ('contrasena', 'pin', 'telefono')`),
    check('espera_plazo', sql`${t.hasta} > ${t.desde}`),
    check('espera_tope', sql`${t.topeEnvios} >= 0`),
    index('espera_usuario').on(t.usuarioId, t.hasta),
  ],
);

export const segundoFactor = pgTable(
  'segundo_factor',
  {
    usuarioId: dueno().primaryKey(),
    secreto: bytea(),
    secretoClaveId: smallint('secreto_clave_id'),
    activadoEn: momento('activado_en'),
    /** Último paso de 30 segundos usado: un código vale una vez. */
    ultimoPaso: bigint('ultimo_paso', { mode: 'number' }),
    /** El que se está configurando. Sustituye al actual al confirmarlo. */
    nuevoSecreto: bytea('nuevo_secreto'),
    nuevoSecretoClaveId: smallint('nuevo_secreto_clave_id'),
  },
  (t) => [
    check(
      'segundo_factor_activo',
      sql`num_nonnulls(${t.secreto}, ${t.secretoClaveId}, ${t.activadoEn}) IN (0, 3)`,
    ),
    check(
      'segundo_factor_nuevo',
      sql`num_nonnulls(${t.nuevoSecreto}, ${t.nuevoSecretoClaveId}) IN (0, 2)`,
    ),
  ],
);

export const codigoRecuperacion = pgTable(
  'codigo_recuperacion',
  {
    usuarioId: dueno(),
    hash: bytea().notNull(),
    /** Falso hasta confirmar el TOTP con el que se entregaron. */
    vigente: boolean().notNull().default(false),
    usadoEn: momento('usado_en'),
  },
  (t) => [primaryKey({ name: 'codigo_recuperacion_pk', columns: [t.usuarioId, t.hash] })],
);

/** Enlaces de activación, tras un alta o un restablecimiento. Uno vigente por cuenta. */
export const invitacion = pgTable(
  'invitacion',
  {
    id: uuid().primaryKey().defaultRandom(),
    usuarioId: dueno(),
    hash: bytea().notNull(),
    caducaEn: momento('caduca_en').notNull(),
    usadaEn: momento('usada_en'),
    anuladaEn: momento('anulada_en'),
    creadaPor: uuid('creada_por').references(() => usuario.id),
    creadaEn: momento('creada_en').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('invitacion_hash').on(t.hash),
    uniqueIndex('invitacion_una_vigente')
      .on(t.usuarioId)
      .where(sql`${t.usadaEn} IS NULL AND ${t.anuladaEn} IS NULL`),
  ],
);

export const dispositivo = pgTable(
  'dispositivo',
  {
    id: uuid().primaryKey().defaultRandom(),
    usuarioId: dueno(),
    hash: bytea().notNull(),
    reconocidoHasta: momento('reconocido_hasta').notNull(),
    creadoEn: momento('creado_en').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('dispositivo_uno_por_cuenta').on(t.usuarioId, t.hash)],
);

export const usuarioBloqueo = pgTable(
  'usuario_bloqueo',
  {
    id: uuid().primaryKey().defaultRandom(),
    usuarioId: dueno(),
    origen: text().$type<'automatico' | 'master' | 'central'>().notNull(),
    motivo: text(),
    autorId: uuid('autor_id').references(() => usuario.id),
    desde: momento('desde').notNull().defaultNow(),
    hasta: momento('hasta'),
    quitadoEn: momento('quitado_en'),
    quitadoPor: uuid('quitado_por').references(() => usuario.id),
    /** Si solo afecta a un dispositivo reconocido, que puede olvidarse después. */
    dispositivoId: uuid('dispositivo_id').references(() => dispositivo.id, {
      onDelete: 'set null',
    }),
    soloDispositivo: boolean('solo_dispositivo').notNull().default(false),
  },
  (t) => [
    check('bloqueo_origen', sql`${t.origen} IN ('automatico', 'master', 'central')`),
    // Uno automático siempre termina, como mucho a las 24 horas. Uno manual no tiene plazo
    check(
      'bloqueo_plazo',
      sql`CASE WHEN ${t.origen} = 'automatico'
        THEN ${t.hasta} IS NOT NULL AND ${t.hasta} <= ${t.desde} + interval '24 hours 1 minute'
        ELSE ${t.hasta} IS NULL AND ${t.motivo} IS NOT NULL AND ${t.autorId} IS NOT NULL END`,
    ),
    check('bloqueo_dispositivo', sql`NOT ${t.soloDispositivo} OR ${t.origen} = 'automatico'`),
    uniqueIndex('bloqueo_uno_por_origen')
      .on(t.usuarioId, t.origen)
      .where(sql`${t.quitadoEn} IS NULL AND ${t.origen} <> 'automatico'`),
    index('bloqueo_usuario').on(t.usuarioId),
  ],
);

/**
 * Contadores de fallos. La clave es un HMAC, nunca una IP, un teléfono ni un usuario, y existe
 * igual para una cuenta que no existe.
 */
export const intentoAcceso = pgTable(
  'intento_acceso',
  {
    ambito: text().$type<'ip' | 'cuenta_ip' | 'cuenta' | 'dispositivo' | 'sesion'>().notNull(),
    clave: text().notNull(),
    fallos: integer().notNull().default(0),
    desde: momento('desde').notNull(),
    ultimoFallo: momento('ultimo_fallo').notNull(),
    /** Hasta cuándo no se comprueba nada: una espera o un bloqueo automático. */
    esperaHasta: momento('espera_hasta'),
    bloqueos: smallint().notNull().default(0),
    finBloqueo: momento('fin_bloqueo'),
  },
  (t) => [
    primaryKey({ name: 'intento_acceso_pk', columns: [t.ambito, t.clave] }),
    check(
      'intento_ambito',
      sql`${t.ambito} IN ('ip', 'cuenta_ip', 'cuenta', 'dispositivo', 'sesion')`,
    ),
    index('intento_ultimo_fallo').on(t.ultimoFallo),
  ],
);

/** Entre la contraseña y el segundo factor. No es una sesión: no da acceso a nada. */
export const entradaPendiente = pgTable(
  'entrada_pendiente',
  {
    id: uuid().primaryKey().defaultRandom(),
    hash: bytea().notNull(),
    usuarioId: dueno(),
    aplicacion: text().$type<'cliente' | 'agente' | 'admin'>().notNull(),
    metodo: text().$type<'totp' | 'sms'>().notNull(),
    codigoId: uuid('codigo_id').references(() => codigoVerificacion.id),
    caducaEn: momento('caduca_en').notNull(),
    usadaEn: momento('usada_en'),
  },
  (t) => [
    uniqueIndex('entrada_pendiente_hash').on(t.hash),
    check('entrada_aplicacion', sql`${t.aplicacion} IN ('cliente', 'agente', 'admin')`),
    check('entrada_metodo', sql`${t.metodo} IN ('totp', 'sms')`),
    index('entrada_pendiente_caduca').on(t.caducaEn),
  ],
);

export const sesion = pgTable(
  'sesion',
  {
    id: uuid().primaryKey().defaultRandom(),
    hash: bytea().notNull(),
    usuarioId: dueno(),
    aplicacion: text().$type<'cliente' | 'agente' | 'admin'>().notNull(),
    dispositivoId: uuid('dispositivo_id').references(() => dispositivo.id, {
      onDelete: 'set null',
    }),
    /** Navegador y sistema, para la lista de sesiones. */
    descripcion: text().notNull(),
    ip: inet().notNull(),
    /** Solo puede configurar un TOTP o salir. */
    limitada: boolean().notNull().default(false),
    reforzadaHasta: momento('reforzada_hasta'),
    creadaEn: momento('creada_en').notNull().defaultNow(),
    ultimaActividad: momento('ultima_actividad').notNull().defaultNow(),
    /** Por inactividad. Se renueva con el uso, sin pasar de `caducaEn`. */
    inactivaDesde: momento('inactiva_desde').notNull(),
    /** Duración máxima. `null` para un cliente: solo la inactividad. */
    caducaEn: momento('caduca_en'),
    cerradaEn: momento('cerrada_en'),
  },
  (t) => [
    uniqueIndex('sesion_hash').on(t.hash),
    check('sesion_aplicacion', sql`${t.aplicacion} IN ('cliente', 'agente', 'admin')`),
    index('sesion_usuario').on(t.usuarioId),
  ],
);

/**
 * Códigos de 6 cifras por SMS: HMAC, propósito, teléfono, 5 minutos, 5 intentos y un solo uso. Sin
 * `usuario_id` cuando la cuenta no existe: se guarda igual, para responder y contar lo mismo.
 */
export const codigoVerificacion = pgTable(
  'codigo_verificacion',
  {
    id: uuid().primaryKey().defaultRandom(),
    proposito: text().$type<'activacion' | 'entrada' | 'recuperacion'>().notNull(),
    usuarioId: uuid('usuario_id').references(() => usuario.id),
    telefono: text().notNull(),
    aplicacion: text().$type<'cliente' | 'agente' | 'admin'>().notNull(),
    hash: bytea().notNull(),
    ip: inet().notNull(),
    intentos: smallint().notNull().default(0),
    creadoEn: momento('creado_en').notNull().defaultNow(),
    caducaEn: momento('caduca_en').notNull(),
    usadoEn: momento('usado_en'),
    anuladoEn: momento('anulado_en'),
  },
  (t) => [
    check('codigo_proposito', sql`${t.proposito} IN ('activacion', 'entrada', 'recuperacion')`),
    check('codigo_intentos', sql`${t.intentos} BETWEEN 0 AND 5`),
    index('codigo_telefono').on(t.telefono, t.creadoEn),
    index('codigo_ip').on(t.ip, t.creadoEn),
    index('codigo_creado').on(t.creadoEn),
  ],
);
