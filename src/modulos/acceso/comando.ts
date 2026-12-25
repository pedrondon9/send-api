import { sql } from 'drizzle-orm';
import type { Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { bloquear } from '../../infra/base-de-datos/bloqueos.js';
import { crearAlerta } from '../alertas/index.js';
import { auditar } from '../auditoria/index.js';
import type { ServiciosMontados } from './servicios.js';

/** Un uso equivocado del comando: se explica a quien lo ejecuta, sin tocar nada. */
export class ErrorDeUso extends Error {
  override readonly name = 'ErrorDeUso';
}

export interface EnlaceCreado {
  readonly enlace: string;
  readonly caduca: Date;
}

/** Los recomendados (docs/06). Los siguientes los nombra un superadmin y los confirma otro. */
const SUPERADMINS = 3;
/** Con el que nace el master de la empresa (decisión 85). */
const LIMITE_DE_PUNTOS = 50;

function telefonoDe(texto: string): string {
  const limpio = texto.replace(/[\s-]/g, '');
  const telefono = /^\d{9}$/.test(limpio) ? `+240${limpio}` : limpio;
  if (!/^\+240\d{9}$/.test(telefono)) {
    throw new ErrorDeUso('El teléfono debe tener 9 cifras, con o sin +240 delante');
  }
  return telefono;
}

function nombreDe(texto: string, que: string): string {
  const nombre = texto.trim();
  if (nombre.length < 1 || nombre.length > 120) {
    throw new ErrorDeUso(`${que} debe tener entre 1 y 120 caracteres`);
  }
  return nombre;
}

function usuarioDe(texto: string): string {
  const usuario = texto.trim().toLowerCase();
  // Solo cifras se confundiría con un teléfono al entrar
  if (!/^[a-z0-9][a-z0-9._-]{2,59}$/.test(usuario) || !/[a-z]/.test(usuario)) {
    throw new ErrorDeUso(
      'El usuario debe tener de 3 a 60 letras sin acento, cifras, puntos o guiones, y alguna letra',
    );
  }
  return usuario;
}

/** Uno cada vez, y cada uso con su auditoría y su alerta en la misma transacción. */
function ejecutar(
  s: ServiciosMontados,
  trabajo: (
    tx: Consultas,
  ) => Promise<
    { readonly usuarioId: string; readonly accion: string; readonly texto: string } & EnlaceCreado
  >,
): Promise<EnlaceCreado> {
  return s.base.transaccion(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(75, 0)`);
    const { usuarioId, accion, texto, enlace, caduca } = await trabajo(tx);
    const objeto = { tipo: 'usuario', id: usuarioId };
    await auditar(tx, { autorId: null, accion, objeto });
    await crearAlerta(tx, { tipo: 'comando_servidor', gravedad: 'alta', texto, objeto });
    return { enlace, caduca };
  });
}

async function exigirLibre(tx: Consultas, telefono: string, usuario: string | null) {
  const { rows } = await tx.execute(sql`
    SELECT 1 FROM usuario
    WHERE (telefono_acceso = ${telefono} AND estado <> 'desactivada') OR nombre_usuario = ${usuario}`);
  if (rows.length > 0) throw new ErrorDeUso('Ese teléfono o ese usuario ya tienen una cuenta');
}

export function crearSuperadmin(
  s: ServiciosMontados,
  datos: { readonly usuario: string; readonly nombre: string; readonly telefono: string },
): Promise<EnlaceCreado> {
  const usuario = usuarioDe(datos.usuario);
  const nombre = nombreDe(datos.nombre, 'El nombre');
  const telefono = telefonoDe(datos.telefono);
  return ejecutar(s, async (tx) => {
    const { rows: actuales } = await tx.execute(
      sql`SELECT 1 FROM usuario WHERE rol = 'superadmin' AND estado <> 'desactivada'`,
    );
    if (actuales.length >= SUPERADMINS) {
      throw new ErrorDeUso(
        `Ya hay ${String(actuales.length)} superadministradores: el siguiente se nombra desde la aplicación`,
      );
    }
    await exigirLibre(tx, telefono, usuario);
    const { rows } = await tx.execute<{ id: string }>(sql`
      INSERT INTO usuario (tipo, nombre, telefono_acceso, nombre_usuario, rol, creado_con_comando)
      VALUES ('central', ${nombre}, ${telefono}, ${usuario}, 'superadmin', true) RETURNING id`);
    const id = idDe(rows);
    return {
      usuarioId: id,
      accion: 'comando.superadmin_creado',
      texto: 'Superadministrador creado con el comando del servidor',
      ...(await s.invitaciones.crear(tx, { id, tipo: 'central' }, null)),
    };
  });
}

/** El master `interno`, del que cuelgan las agencias propias. Hay uno. */
export function crearMasterDeEmpresa(
  s: ServiciosMontados,
  datos: { readonly nombre: string; readonly titular: string; readonly telefono: string },
): Promise<EnlaceCreado> {
  const nombre = nombreDe(datos.nombre, 'El nombre');
  const titular = nombreDe(datos.titular, 'El titular');
  const telefono = telefonoDe(datos.telefono);
  return ejecutar(s, async (tx) => {
    const { rows: existe } = await tx.execute(sql`SELECT 1 FROM master WHERE es_empresa`);
    if (existe.length > 0) throw new ErrorDeUso('El master de la empresa ya existe');
    await exigirLibre(tx, telefono, null);
    const { rows } = await tx.execute<{ id: string }>(sql`
      INSERT INTO usuario (tipo, nombre, telefono_acceso, creado_con_comando)
      VALUES ('master', ${titular}, ${telefono}, true) RETURNING id`);
    const id = idDe(rows);
    await tx.execute(sql`
      INSERT INTO master (nombre, titular, usuario_id, es_empresa, limite_puntos)
      VALUES (${nombre}, ${titular}, ${id}, true, ${LIMITE_DE_PUNTOS})`);
    return {
      usuarioId: id,
      accion: 'comando.master_de_empresa_creado',
      texto: 'Master de la empresa creado con el comando del servidor',
      ...(await s.invitaciones.crear(tx, { id, tipo: 'master' }, null)),
    };
  });
}

/**
 * Último recurso (docs/06): anula la contraseña, el segundo factor, las sesiones y los bloqueos de
 * un superadministrador, y le da un enlace nuevo.
 */
export function restablecerSuperadmin(
  s: ServiciosMontados,
  datos: { readonly usuario: string },
): Promise<EnlaceCreado> {
  const usuario = usuarioDe(datos.usuario);
  return ejecutar(s, async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(sql`
      SELECT id FROM usuario
      WHERE nombre_usuario = ${usuario} AND rol = 'superadmin' AND estado <> 'desactivada'`);
    const id = rows[0]?.id;
    if (id === undefined) throw new ErrorDeUso('No hay ningún superadministrador con ese usuario');
    await bloquear(tx, 'usuario', [id]);
    await tx.execute(
      sql`UPDATE usuario SET estado = 'invitada', contrasena_hash = NULL WHERE id = ${id}`,
    );
    await s.segundoFactor.borrar(tx, id);
    await s.sesiones.cerrarTodas(tx, id);
    await s.dispositivos.olvidarTodos(tx, id);
    await s.intentos.olvidarCuenta(tx, 'admin', usuario);
    await tx.execute(sql`
      UPDATE usuario_bloqueo SET quitado_en = now()
      WHERE usuario_id = ${id} AND quitado_en IS NULL`);
    return {
      usuarioId: id,
      accion: 'comando.acceso_restablecido',
      texto: 'Acceso de un superadministrador restablecido con el comando del servidor',
      ...(await s.invitaciones.crear(tx, { id, tipo: 'central' }, null)),
    };
  });
}

function idDe(filas: readonly { readonly id: string }[]): string {
  const id = filas[0]?.id;
  if (id === undefined) throw new Error('No se ha creado la cuenta');
  return id;
}
