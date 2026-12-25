import { sql } from 'drizzle-orm';
import type { CodigoError } from '../../contratos/errores.js';
import type { App } from '../../contratos/ruta.js';
import type { BaseDeDatos, Consultas } from '../../infra/base-de-datos/base-de-datos.js';
import { bloquear } from '../../infra/base-de-datos/bloqueos.js';
import { comprobarHash, hashear } from '../../infra/cifrado/argon2.js';
import { nuevoToken, resumir } from '../../infra/cifrado/resumen.js';
import type { ConfiguracionDeAcceso } from '../../infra/configuracion/configuracion.js';
import { ErrorDeAplicacion } from '../../infra/errores/error-de-aplicacion.js';
import type { Contexto, TipoDeUsuario } from '../../infra/http/contexto.js';
import { crearAlerta } from '../alertas/index.js';
import { auditar } from '../auditoria/index.js';
import type { BandejaDeSms } from '../mensajes/index.js';
import type { Codigos, CodigoEnviado } from './codigos.js';
import { exigirContrasenaValida } from './contrasenas.js';
import type { Dispositivos } from './dispositivos.js';
import { empezarEspera } from './espera.js';
import type { Intento, Intentos } from './intentos.js';
import type { Invitaciones } from './invitaciones.js';
import type { SegundoFactor } from './segundo-factor.js';
import { CON_SU_RED, OPERATIVA, type SesionAbierta, type Sesiones } from './sesiones.js';

/** Lo que tarda en caducar el paso entre la contraseña y el segundo factor. */
const PENDIENTE_S = 600;

export interface Origen {
  readonly aplicacion: App;
  readonly ip: string;
  readonly navegador: string;
  /** Cookies que ya traía el navegador. */
  readonly sesionPrevia: string | undefined;
  readonly dispositivo: string | undefined;
}

export type ResultadoDeEntrar =
  | { readonly estado: 'abierta'; readonly sesion: SesionAbierta }
  | {
      readonly estado: 'segundo_factor';
      readonly metodo: 'totp' | 'sms';
      readonly pendiente: string;
      readonly cookieS: number;
    };

interface Cuenta extends Record<string, unknown> {
  readonly id: string;
  readonly tipo: TipoDeUsuario;
  readonly telefono: string;
  readonly nombre_usuario: string | null;
  readonly contrasena_hash: string | null;
  readonly operativa: boolean;
}

export interface ServiciosDeAcceso {
  readonly base: BaseDeDatos;
  readonly configuracion: ConfiguracionDeAcceso;
  readonly bandeja: BandejaDeSms;
  readonly intentos: Intentos;
  readonly codigos: Codigos;
  readonly sesiones: Sesiones;
  readonly dispositivos: Dispositivos;
  readonly invitaciones: Invitaciones;
  readonly segundoFactor: SegundoFactor;
}

const TELEFONO = /^\+240\d{9}$/;

/** Como se guarda y se cuenta: sin espacios, en minúsculas y con el prefijo del país. */
export function normalizarIdentificador(texto: string): string {
  const limpio = texto.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  return /^\d{9}$/.test(limpio) ? `+240${limpio}` : limpio;
}

/** Entrar, segundo factor, activar la cuenta y recuperar la contraseña (docs/06). */
export class Acceso {
  constructor(private readonly s: ServiciosDeAcceso) {}

  async entrar(
    datos: { readonly identificador: string; readonly contrasena: string },
    origen: Origen,
  ): Promise<ResultadoDeEntrar> {
    const identificador = normalizarIdentificador(datos.identificador);
    const encontrada = await this.buscarCuenta(origen.aplicacion, identificador);
    const dispositivoId = await this.s.dispositivos.reconocer(origen.dispositivo, encontrada?.id);
    const intento = await this.s.intentos.alEntrar({
      aplicacion: origen.aplicacion,
      identificador,
      ip: origen.ip,
      dispositivoId,
    });
    const { cuenta, abierta } = await this.siFalla(
      intento,
      encontrada,
      origen.ip,
      dispositivoId,
      async () => {
        const correcta = await comprobarHash(datos.contrasena, encontrada?.contrasena_hash);
        if (!correcta || encontrada === undefined) throw new ErrorDeAplicacion('NO_AUTENTICADO');
        if (!encontrada.operativa) throw new ErrorDeAplicacion('CUENTA_BLOQUEADA');
        // La central sin TOTP entra solo para configurarlo; en un dispositivo reconocido no hace
        // falta otro SMS
        const limitada = encontrada.tipo === 'central';
        return {
          cuenta: encontrada,
          abierta:
            limitada || dispositivoId !== null
              ? await this.abrir(encontrada, origen, { dispositivoId, limitada })
              : undefined,
        };
      },
      ['NO_AUTENTICADO'],
    );
    if (abierta !== undefined) {
      await this.s.intentos.acertar(intento);
      return abierta;
    }
    await this.s.intentos.deshacer(intento);
    if (cuenta.tipo === 'central') return this.dejarPendiente(cuenta, origen, 'totp', null);
    const { id } = await this.s.codigos.enviar({
      proposito: 'entrada',
      usuarioId: cuenta.id,
      telefono: cuenta.telefono,
      aplicacion: origen.aplicacion,
      ip: origen.ip,
      reutilizar: true,
    });
    return this.dejarPendiente(cuenta, origen, 'sms', id);
  }

  /** Termina la entrada. Los fallos cuentan juntos con los de la contraseña. */
  async segundoPaso(
    datos: {
      readonly metodo: 'totp' | 'sms' | 'recuperacion' | undefined;
      readonly codigo: string;
      readonly recordarDispositivo: boolean;
    },
    pendiente: string | undefined,
    origen: Origen,
  ): Promise<{
    readonly sesion: SesionAbierta;
    readonly dispositivo?: { readonly token: string; readonly cookieS: number };
  }> {
    const entrada = await this.leerPendiente(pendiente, origen.aplicacion);
    if (entrada === undefined) throw new ErrorDeAplicacion('NO_AUTENTICADO');
    const metodo = datos.metodo ?? entrada.metodo;
    if (metodo !== entrada.metodo && !(metodo === 'recuperacion' && entrada.metodo === 'totp')) {
      throw new ErrorDeAplicacion('VALIDACION', { campos: ['metodo'] });
    }
    const cuenta = await this.leerCuenta(entrada.usuarioId);
    if (cuenta?.operativa !== true) throw new ErrorDeAplicacion('CUENTA_BLOQUEADA');
    const dispositivoPrevio = await this.s.dispositivos.reconocer(origen.dispositivo, cuenta.id);
    const intento = await this.s.intentos.alEntrar({
      aplicacion: origen.aplicacion,
      identificador: cuenta.nombre_usuario ?? cuenta.telefono,
      ip: origen.ip,
      dispositivoId: dispositivoPrevio,
    });

    const abierta = await this.siFalla(intento, cuenta, origen.ip, dispositivoPrevio, async () => {
      const codigoSms =
        metodo === 'sms'
          ? await this.s.codigos.comprobar(entrada.codigoId, 'entrada', datos.codigo)
          : undefined;
      return this.s.base.transaccion(async (tx) => {
        await bloquear(tx, 'usuario', [cuenta.id]);
        // Vale una vez, aunque lleguen dos códigos buenos a la vez, y ya no existe si entretanto
        // cambió la contraseña
        const { rows } = await tx.execute(sql`
          UPDATE entrada_pendiente SET usada_en = now()
          WHERE id = ${entrada.id} AND usada_en IS NULL RETURNING 1`);
        if (rows.length === 0) throw new ErrorDeAplicacion('NO_AUTENTICADO');
        if (codigoSms !== undefined) await this.s.codigos.usar(tx, codigoSms.id);
        // Con la fila bloqueada: se comprueba con el secreto que vale ahora
        if (
          metodo === 'totp' &&
          !(await this.s.segundoFactor.usarTotp(tx, cuenta.id, datos.codigo))
        ) {
          throw new ErrorDeAplicacion('CODIGO_INCORRECTO');
        }
        if (metodo === 'recuperacion')
          await this.gastarRecuperacion(tx, cuenta, datos.codigo, origen.ip);

        const recordado = datos.recordarDispositivo
          ? await this.s.dispositivos.recordar(tx, cuenta.id, origen.dispositivo)
          : undefined;
        const sesion = await this.crearSesion(tx, cuenta, origen, {
          dispositivoId: recordado?.id ?? dispositivoPrevio,
          limitada: metodo === 'recuperacion',
        });
        return { sesion, ...(recordado ? { dispositivo: recordado } : {}) };
      });
    });
    await this.s.intentos.acertar(intento);
    return abierta;
  }

  /** Repite el segundo factor antes de una acción sensible. Solo la central. */
  async reforzar(
    contexto: Contexto,
    datos: { readonly metodo: 'totp' | 'recuperacion' | undefined; readonly codigo: string },
    ip: string,
  ): Promise<void> {
    if (contexto.tipo !== 'central') throw new ErrorDeAplicacion('SIN_PERMISO');
    const cuenta = await this.cuentaDe(contexto);
    await this.conContador(contexto, cuenta, ip, () =>
      this.s.base.transaccion(async (tx) => {
        await this.sesionVigente(tx, contexto);
        if (datos.metodo === 'recuperacion') {
          await this.gastarRecuperacion(tx, cuenta, datos.codigo, ip);
        } else if (!(await this.s.segundoFactor.usarTotp(tx, cuenta.id, datos.codigo))) {
          throw new ErrorDeAplicacion('CODIGO_INCORRECTO');
        }
        await this.s.sesiones.reforzar(tx, contexto.sesionId);
      }),
    );
  }

  async iniciarTotp(
    contexto: Contexto,
    ip: string,
  ): Promise<{ uri: string; codigosRecuperacion: string[] }> {
    if (contexto.tipo !== 'central') throw new ErrorDeAplicacion('SIN_PERMISO');
    const cuenta = await this.cuentaDe(contexto);
    return this.s.base.transaccion(async (tx) => {
      const sesion = await this.sesionVigente(tx, contexto);
      const activo = await this.s.segundoFactor.activo(cuenta.id, tx);
      // Una sesión robada no basta para sustituirlo. La limitada viene de un código de recuperación
      if (activo && !sesion.limitada && !sesion.reforzada) {
        throw new ErrorDeAplicacion('SEGUNDO_FACTOR');
      }
      await auditar(tx, {
        autorId: cuenta.id,
        accion: 'totp.iniciado',
        objeto: { tipo: 'usuario', id: cuenta.id },
        ip,
      });
      return this.s.segundoFactor.iniciar(tx, {
        id: cuenta.id,
        nombreUsuario: cuenta.nombre_usuario ?? '',
      });
    });
  }

  async confirmarTotp(contexto: Contexto, codigo: string, ip: string): Promise<void> {
    if (contexto.tipo !== 'central') throw new ErrorDeAplicacion('SIN_PERMISO');
    const cuenta = await this.cuentaDe(contexto);
    await this.conContador(contexto, cuenta, ip, () =>
      this.s.base.transaccion(async (tx) => {
        await this.sesionVigente(tx, contexto);
        await this.s.segundoFactor.confirmar(tx, cuenta.id, codigo);
        await this.s.sesiones.quitarLimite(tx, contexto.sesionId);
        // Las que se abrieron con el anterior dejan de valer
        await this.s.sesiones.cerrarTodas(tx, cuenta.id, contexto.sesionId);
        await auditar(tx, {
          autorId: cuenta.id,
          accion: 'totp.activado',
          objeto: { tipo: 'usuario', id: cuenta.id },
          ip,
        });
      }),
    );
  }

  /**
   * Contraseña actual, con la sesión abierta. Si falla, la sesión sigue. Devuelve el hash con el
   * que se comprobó, para `contrasenaVigente`.
   */
  async comprobarContrasena(contexto: Contexto, contrasena: string, ip: string): Promise<string> {
    const cuenta = await this.cuentaDe(contexto);
    await this.conContador(contexto, cuenta, ip, async () => {
      if (!(await comprobarHash(contrasena, cuenta.contrasena_hash))) {
        throw new ErrorDeAplicacion('CONTRASENA_INCORRECTA');
      }
    });
    return cuenta.contrasena_hash ?? '';
  }

  /**
   * Bloquea la cuenta y repite, ya sin carreras, lo que se comprobó fuera de la transacción: la
   * sesión sigue abierta y la contraseña es la misma. Si no, una recuperación terminada entretanto
   * quedaría pisada por quien conocía la contraseña anterior.
   */
  async contrasenaVigente(tx: Consultas, contexto: Contexto, comprobada: string): Promise<void> {
    await this.sesionVigente(tx, contexto);
    if ((await this.hashActual(tx, contexto.usuarioId)) !== comprobada) {
      throw new ErrorDeAplicacion('CONTRASENA_INCORRECTA');
    }
  }

  async exigirContrasenaNueva(contexto: Contexto, nueva: string): Promise<void> {
    const cuenta = await this.cuentaDe(contexto);
    exigirContrasenaValida(nueva, cuenta.tipo, 'nueva', datosPropios(cuenta));
  }

  /** Fuera de la transacción: el cálculo es lento. */
  hashearContrasena(nueva: string): Promise<string> {
    return hashear(nueva);
  }

  async cambiarContrasena(
    tx: Consultas,
    contexto: Contexto,
    /** `comprobada` es el hash que devolvió `comprobarContrasena`. */
    { comprobada, nueva }: { readonly comprobada: string; readonly nueva: string },
    ip: string,
  ): Promise<void> {
    await this.contrasenaVigente(tx, contexto, comprobada);
    await tx.execute(
      sql`UPDATE usuario SET contrasena_hash = ${nueva} WHERE id = ${contexto.usuarioId}`,
    );
    await this.s.sesiones.cerrarTodas(tx, contexto.usuarioId, contexto.sesionId);
    await auditar(tx, {
      autorId: contexto.usuarioId,
      accion: 'contrasena.cambiada',
      objeto: { tipo: 'usuario', id: contexto.usuarioId },
      ip,
    });
  }

  // ─── Activar la cuenta ──────────────────────────────────────────────────────────────────

  async pedirCodigoDeInvitacion(token: string, origen: Origen): Promise<CodigoEnviado> {
    const invitado = await this.invitadoDe(token, origen);
    return this.s.codigos.enviar({
      proposito: 'activacion',
      usuarioId: invitado.usuarioId,
      telefono: invitado.telefono,
      aplicacion: origen.aplicacion,
      ip: origen.ip,
    });
  }

  /** Con el enlace Y el código SMS (F28 y docs/06). No abre sesión: después se entra. */
  async activar(
    datos: { readonly token: string; readonly codigo: string; readonly contrasena: string },
    origen: Origen,
  ): Promise<void> {
    const invitado = await this.invitadoDe(datos.token, origen);
    exigirContrasenaValida(datos.contrasena, invitado.tipo, 'contrasena', [
      invitado.telefono,
      invitado.nombreUsuario ?? '',
    ]);
    const ultimo = await this.ultimoCodigo('activacion', invitado.usuarioId, invitado.telefono);
    const codigo = await this.contandoPorIp(origen.ip, () =>
      this.s.codigos.comprobar(ultimo, 'activacion', datos.codigo),
    );
    const hash = await hashear(datos.contrasena);
    await this.s.base.transaccion(async (tx) => {
      const { usuarioId } = invitado;
      await bloquear(tx, 'usuario', [usuarioId]);
      if (!(await this.s.invitaciones.usar(tx, invitado.invitacionId))) {
        throw new ErrorDeAplicacion('NO_ENCONTRADO');
      }
      await this.s.codigos.usar(tx, codigo.id);
      const { rows } = await tx.execute(sql`
        UPDATE usuario SET contrasena_hash = ${hash}, estado = 'activa'
        WHERE id = ${usuarioId} AND estado = 'invitada' AND telefono_acceso = ${invitado.telefono}
        RETURNING 1`);
      if (rows.length === 0) throw new ErrorDeAplicacion('NO_ENCONTRADO');
      // Su master o su punto de venta nacen a la vez que la cuenta
      await tx.execute(sql`
        UPDATE master SET estado = 'activa' WHERE usuario_id = ${usuarioId} AND estado = 'invitada'`);
      await tx.execute(sql`
        UPDATE agencia SET estado = 'activa' WHERE estado = 'invitada'
          AND id IN (SELECT agencia_id FROM agencia_usuario WHERE usuario_id = ${usuarioId})`);
      await auditar(tx, {
        autorId: usuarioId,
        accion: 'cuenta.activada',
        objeto: { tipo: 'usuario', id: usuarioId },
        ip: origen.ip,
      });
    });
  }

  // ─── Recuperar la contraseña ────────────────────────────────────────────────────────────

  /** Responde y tarda parecido exista o no la cuenta. La central no recupera por SMS. */
  async pedirRecuperacion(telefono: string, origen: Origen): Promise<CodigoEnviado> {
    const { rows } = await this.s.base.consultas.execute<{ id: string }>(sql`
      SELECT id FROM usuario
      WHERE telefono_acceso = ${telefono} AND estado = 'activa' AND tipo = ${tipoDe(origen.aplicacion)}`);
    return this.s.codigos.enviar({
      proposito: 'recuperacion',
      usuarioId: rows[0]?.id ?? null,
      telefono,
      aplicacion: origen.aplicacion,
      ip: origen.ip,
    });
  }

  async recuperar(
    datos: { readonly recuperacion: string; readonly codigo: string; readonly contrasena: string },
    origen: Origen,
  ): Promise<void> {
    // La longitud depende de la app, no de la cuenta: así no dice si existe
    exigirContrasenaValida(datos.contrasena, tipoDe(origen.aplicacion), 'contrasena');
    const { codigo, cuenta } = await this.contandoPorIp(origen.ip, async () => {
      const comprobado = await this.s.codigos.comprobar(
        datos.recuperacion,
        'recuperacion',
        datos.codigo,
      );
      const suya = await this.leerCuenta(comprobado.usuarioId);
      if (suya?.tipo !== tipoDe(origen.aplicacion)) {
        throw new ErrorDeAplicacion('CODIGO_INCORRECTO');
      }
      return { codigo: comprobado, cuenta: suya };
    });
    exigirContrasenaValida(datos.contrasena, cuenta.tipo, 'contrasena', datosPropios(cuenta));
    const hash = await hashear(datos.contrasena);
    await this.s.base.transaccion(async (tx) => {
      await bloquear(tx, 'usuario', [cuenta.id]);
      await this.s.codigos.usar(tx, codigo.id);
      const { rows } = await tx.execute(sql`
        UPDATE usuario SET contrasena_hash = ${hash}
        WHERE id = ${cuenta.id} AND estado = 'activa' AND telefono_acceso = ${cuenta.telefono}
        RETURNING 1`);
      if (rows.length === 0) throw new ErrorDeAplicacion('CODIGO_INCORRECTO');
      await this.s.sesiones.cerrarTodas(tx, cuenta.id);
      const hasta = await empezarEspera(tx, cuenta, 'contrasena');
      if (hasta !== null) {
        await this.s.bandeja.dejar(tx, {
          telefono: cuenta.telefono,
          plantilla: 'contrasena_recuperada',
          datos: { hasta: fechaLocal(hasta) },
        });
      }
      await auditar(tx, {
        autorId: cuenta.id,
        accion: 'contrasena.recuperada',
        objeto: { tipo: 'usuario', id: cuenta.id },
        ip: origen.ip,
      });
    });
  }

  async salir(contexto: Contexto, ip: string): Promise<void> {
    await this.s.base.transaccion(async (tx) => {
      await this.s.sesiones.cerrar(tx, contexto.usuarioId, contexto.sesionId);
      await auditar(tx, {
        autorId: contexto.usuarioId,
        accion: 'sesion.cerrada',
        objeto: { tipo: 'sesion', id: contexto.sesionId },
        ip,
      });
    });
  }

  // ─── Piezas ─────────────────────────────────────────────────────────────────────────────

  private async invitadoDe(token: string, origen: Origen) {
    return this.contandoPorIp(origen.ip, async () => {
      const invitado = await this.s.invitaciones.buscar(token);
      // Cada enlace es de una app: el de un punto de venta no vale en administración
      const deEstaApp = (invitado?.tipo === 'agente' ? 'agente' : 'admin') === origen.aplicacion;
      if (invitado === undefined || !deEstaApp) throw new ErrorDeAplicacion('NO_ENCONTRADO');
      return invitado;
    });
  }

  /** Enlaces y códigos sin cuenta a la vista: el fallo cuenta solo para la IP. */
  private async contandoPorIp<T>(ip: string, trabajo: () => Promise<T>): Promise<T> {
    const intento = await this.s.intentos.desdeIp(ip);
    try {
      const resultado = await trabajo();
      await this.s.intentos.deshacer(intento);
      return resultado;
    } catch (error) {
      if (!esDe(error, ['CODIGO_INCORRECTO', 'NO_ENCONTRADO'])) {
        await this.s.intentos.deshacer(intento);
      }
      throw error;
    }
  }

  private async ultimoCodigo(
    proposito: 'activacion',
    usuarioId: string,
    telefono: string,
  ): Promise<string | null> {
    const { rows } = await this.s.base.consultas.execute<{ id: string }>(sql`
      SELECT id FROM codigo_verificacion
      WHERE proposito = ${proposito} AND usuario_id = ${usuarioId} AND telefono = ${telefono}
      ORDER BY creado_en DESC LIMIT 1`);
    return rows[0]?.id ?? null;
  }

  /** Ejecuta una comprobación con la sesión abierta, contando el fallo antes de hacerla. */
  private async conContador<T>(
    contexto: Contexto,
    cuenta: Cuenta,
    ip: string,
    trabajo: () => Promise<T>,
  ): Promise<T> {
    const intento = await this.s.intentos.conSesion(contexto);
    const resultado = await this.siFalla(intento, cuenta, ip, contexto.dispositivoId, trabajo);
    await this.s.intentos.acertar(intento);
    return resultado;
  }

  /**
   * Solo cuentan los errores de credenciales. Cualquier otro, como `NO_DISPONIBLE` con la API
   * saturada, quita el intento: no se llegó a saber si acertaba.
   */
  private async siFalla<T>(
    intento: Intento,
    cuenta: Cuenta | undefined,
    ip: string,
    dispositivoId: string | null,
    trabajo: () => Promise<T>,
    deCredenciales: readonly CodigoError[] = ['CODIGO_INCORRECTO', 'CONTRASENA_INCORRECTA'],
  ): Promise<T> {
    try {
      return await trabajo();
    } catch (error) {
      if (esDe(error, deCredenciales)) await this.fallo(intento, cuenta, ip, dispositivoId);
      else await this.s.intentos.deshacer(intento);
      throw error;
    }
  }

  /** El intento apuntado era de verdad un fallo. Si bloqueó la cuenta, avisa una sola vez. */
  private async fallo(
    intento: Intento,
    cuenta: Cuenta | undefined,
    ip: string,
    dispositivoId: string | null,
  ): Promise<void> {
    const hasta = intento.bloqueoHasta;
    await this.s.base.transaccion(async (tx) => {
      const objeto = cuenta && { tipo: 'usuario', id: cuenta.id };
      await auditar(tx, {
        autorId: null,
        accion: 'acceso.fallido',
        ip,
        ...(objeto ? { objeto } : {}),
      });
      if (hasta === null || cuenta === undefined || objeto === undefined) return;
      const soloDispositivo = intento.apuntados.every((a) => a.ambito !== 'cuenta');
      await tx.execute(sql`
        INSERT INTO usuario_bloqueo (usuario_id, origen, hasta, dispositivo_id, solo_dispositivo)
        VALUES (${cuenta.id}, 'automatico', ${hasta}, ${dispositivoId}, ${soloDispositivo})`);
      await this.s.bandeja.dejar(tx, {
        telefono: cuenta.telefono,
        plantilla: 'cuenta_bloqueada',
        datos: { minutos: Math.max(1, Math.round((hasta.getTime() - Date.now()) / 60_000)) },
      });
      await crearAlerta(tx, {
        tipo: 'cuenta_bloqueada',
        gravedad: cuenta.tipo === 'central' ? 'alta' : 'media',
        texto: soloDispositivo
          ? 'Dispositivo reconocido bloqueado por fallos seguidos'
          : 'Cuenta bloqueada por fallos seguidos',
        objeto,
        autorId: cuenta.id,
      });
      await auditar(tx, { autorId: null, accion: 'cuenta.bloqueo_automatico', objeto, ip });
    });
  }

  /** Bloquea la cuenta. Devuelve su sesión, o `NO_AUTENTICADO` si la cerraron entretanto. */
  private async sesionVigente(tx: Consultas, contexto: Contexto) {
    await bloquear(tx, 'usuario', [contexto.usuarioId]);
    const sesion = await this.s.sesiones.releer(tx, contexto.sesionId);
    if (sesion === undefined) throw new ErrorDeAplicacion('NO_AUTENTICADO');
    return sesion;
  }

  private async hashActual(tx: Consultas, usuarioId: string): Promise<string | null> {
    const { rows } = await tx.execute<{ hash: string | null }>(
      sql`SELECT contrasena_hash AS hash FROM usuario WHERE id = ${usuarioId}`,
    );
    return rows[0]?.hash ?? null;
  }

  /** Bloquea la cuenta. La contraseña con la que se entra tiene que seguir siendo la suya. */
  private async mismaContrasena(tx: Consultas, cuenta: Cuenta): Promise<void> {
    await bloquear(tx, 'usuario', [cuenta.id]);
    if ((await this.hashActual(tx, cuenta.id)) !== cuenta.contrasena_hash) {
      throw new ErrorDeAplicacion('NO_AUTENTICADO');
    }
  }

  /** `undefined` si la sesión iba a ser limitada y la cuenta ya tiene TOTP: hay que pedirlo. */
  private async abrir(
    cuenta: Cuenta,
    origen: Origen,
    datos: { readonly dispositivoId: string | null; readonly limitada: boolean },
  ): Promise<ResultadoDeEntrar | undefined> {
    const sesion = await this.s.base.transaccion(async (tx) => {
      await this.mismaContrasena(tx, cuenta);
      if (datos.limitada && (await this.s.segundoFactor.activo(cuenta.id, tx))) return undefined;
      return this.crearSesion(tx, cuenta, origen, datos);
    });
    return sesion && { estado: 'abierta', sesion };
  }

  private async crearSesion(
    tx: Consultas,
    cuenta: Cuenta,
    origen: Origen,
    datos: { readonly dispositivoId: string | null; readonly limitada: boolean },
  ): Promise<SesionAbierta> {
    // La que hubiera en este navegador se cierra: ni se reutiliza ni queda olvidada
    if (origen.sesionPrevia !== undefined) {
      await this.s.sesiones.cerrarPorToken(tx, origen.sesionPrevia);
    }
    await auditar(tx, {
      autorId: cuenta.id,
      accion: datos.limitada ? 'sesion.abierta_limitada' : 'sesion.abierta',
      objeto: { tipo: 'usuario', id: cuenta.id },
      despues: { dispositivo: origen.navegador, aplicacion: origen.aplicacion },
      ip: origen.ip,
    });
    return this.s.sesiones.abrir(tx, {
      usuario: cuenta,
      aplicacion: origen.aplicacion,
      descripcion: origen.navegador,
      ip: origen.ip,
      ...datos,
    });
  }

  private async gastarRecuperacion(
    tx: Consultas,
    cuenta: Cuenta,
    codigo: string,
    ip: string,
  ): Promise<void> {
    if (!(await this.s.segundoFactor.usarRecuperacion(tx, cuenta.id, codigo))) {
      throw new ErrorDeAplicacion('CODIGO_INCORRECTO');
    }
    const objeto = { tipo: 'usuario', id: cuenta.id };
    await this.s.bandeja.dejar(tx, {
      telefono: cuenta.telefono,
      plantilla: 'codigo_recuperacion_usado',
      datos: {},
    });
    await crearAlerta(tx, {
      tipo: 'codigo_recuperacion',
      gravedad: 'alta',
      texto: 'Se ha usado un código de recuperación',
      objeto,
      autorId: cuenta.id,
    });
    await auditar(tx, { autorId: cuenta.id, accion: 'codigo_recuperacion.usado', objeto, ip });
  }

  private async dejarPendiente(
    cuenta: Cuenta,
    origen: Origen,
    metodo: 'totp' | 'sms',
    codigoId: string | null,
  ): Promise<ResultadoDeEntrar> {
    const token = nuevoToken();
    await this.s.base.transaccion(async (tx) => {
      await this.mismaContrasena(tx, cuenta);
      await tx.execute(sql`
        INSERT INTO entrada_pendiente (hash, usuario_id, aplicacion, metodo, codigo_id, caduca_en)
        VALUES (${this.resumenPendiente(token)}, ${cuenta.id}, ${origen.aplicacion}, ${metodo},
          ${codigoId}, now() + make_interval(secs => ${PENDIENTE_S}))`);
    });
    return { estado: 'segundo_factor', metodo, pendiente: token, cookieS: PENDIENTE_S };
  }

  private async leerPendiente(token: string | undefined, aplicacion: App) {
    if (token === undefined) return undefined;
    const { rows } = await this.s.base.consultas.execute<{
      id: string;
      usuarioId: string;
      metodo: 'totp' | 'sms';
      codigoId: string | null;
    }>(sql`
      SELECT id, usuario_id AS "usuarioId", metodo, codigo_id AS "codigoId" FROM entrada_pendiente
      WHERE hash = ${this.resumenPendiente(token)} AND aplicacion = ${aplicacion}
        AND usada_en IS NULL AND caduca_en > now()`);
    return rows[0];
  }

  private resumenPendiente(token: string): Buffer {
    return resumir(this.s.configuracion.claves.sesion, 'entrada_pendiente', token);
  }

  private async cuentaDe(contexto: Contexto): Promise<Cuenta> {
    const cuenta = await this.leerCuenta(contexto.usuarioId);
    if (cuenta === undefined) throw new ErrorDeAplicacion('NO_AUTENTICADO');
    return cuenta;
  }

  private leerCuenta(usuarioId: string): Promise<Cuenta | undefined> {
    return this.unaCuenta(sql`u.id = ${usuarioId}`);
  }

  /** La central entra con su usuario; los demás, con el teléfono, y cada uno en su app. */
  private buscarCuenta(aplicacion: App, identificador: string): Promise<Cuenta | undefined> {
    return this.unaCuenta(
      aplicacion === 'admin' && !TELEFONO.test(identificador)
        ? sql`u.tipo = 'central' AND u.nombre_usuario = ${identificador}`
        : sql`u.tipo = ${tipoDe(aplicacion)} AND u.telefono_acceso = ${identificador}`,
    );
  }

  private async unaCuenta(filtro: ReturnType<typeof sql>): Promise<Cuenta | undefined> {
    const { rows } = await this.s.base.consultas.execute<Cuenta>(sql`
      SELECT u.id, u.tipo, u.telefono_acceso AS telefono, u.nombre_usuario, u.contrasena_hash,
        ${OPERATIVA} AS operativa
      FROM usuario u ${CON_SU_RED} WHERE ${filtro} AND u.estado <> 'desactivada'`);
    return rows[0];
  }
}

const esDe = (error: unknown, codigos: readonly CodigoError[]): boolean =>
  error instanceof ErrorDeAplicacion && codigos.includes(error.codigo);

/** Quién entra con su teléfono en cada app. */
function tipoDe(aplicacion: App): TipoDeUsuario {
  return aplicacion === 'admin' ? 'master' : aplicacion;
}

function datosPropios(cuenta: Cuenta): string[] {
  return [cuenta.telefono, cuenta.nombre_usuario ?? ''];
}

/** `24/12 a las 10:30`, en la hora de Guinea Ecuatorial. */
function fechaLocal(fecha: Date): string {
  const partes = new Intl.DateTimeFormat('es', {
    timeZone: 'Africa/Malabo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha);
  const parte = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '';
  return `${parte('day')}/${parte('month')} a las ${parte('hour')}:${parte('minute')}`;
}
