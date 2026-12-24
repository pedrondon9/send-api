import { randomUUID } from 'node:crypto';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { expect } from 'vitest';
import type { App, DefinicionDeRuta } from '../../src/contratos/ruta.js';
import { esquemaError } from '../../src/contratos/errores.js';
import { RUTAS } from '../../src/contratos/rutas/index.js';
import type { BaseDeDatos } from '../../src/infra/base-de-datos/base-de-datos.js';
import { hashear } from '../../src/infra/cifrado/argon2.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';
import { montarAcceso } from '../../src/modulos/acceso/index.js';
import { codigoTotp, pasoDe } from '../../src/modulos/acceso/totp.js';
import { Cartero, crearProveedor } from '../../src/modulos/mensajes/index.js';
import { baseDeDatosDe, baseMigrada, primera } from './libro.js';
import { levantarApi, variablesDe } from './postgres.js';

export const CONTRASENA = 'caballo grapa batería';

/** Los campos que miran las pruebas. Cada una lee solo los de su ruta, ya comprobados. */
export interface Cuerpo extends Record<string, unknown> {
  readonly codigo: string;
  readonly detalle: {
    readonly motivo?: string;
    readonly campos?: readonly string[];
    readonly esperaSegundos?: number;
    readonly intentosRestantes?: number;
  };
  readonly estado: string;
  readonly metodo: string | null;
  readonly uri: string;
  readonly codigosRecuperacion: readonly string[];
  readonly permisos: readonly string[];
  readonly recuperacion: string;
  readonly pinCreado: boolean;
  readonly pinBloqueado: boolean;
  readonly espera: { readonly hasta: string };
}

export interface Respuesta {
  readonly estado: number;
  readonly cuerpo: Cuerpo;
  readonly cabeceras: Headers;
}

function rutaDe(metodo: string, camino: string): DefinicionDeRuta | undefined {
  return RUTAS.find(
    (r) =>
      r.metodo === metodo.toLowerCase() &&
      new RegExp(`^${r.ruta.replace(/\{\w+\}/g, '[^/]+')}$`).test(camino),
  );
}

let siguienteIp = 1;

/** Un navegador con sus cookies y su IP. Cada respuesta se compara con el esquema del contrato. */
export class Navegador {
  readonly cookies = new Map<string, string>();
  ip = `10.1.${String(Math.trunc(siguienteIp / 250))}.${String((siguienteIp++ % 250) + 1)}`;

  constructor(
    private readonly url: string,
    readonly app: App,
  ) {}

  async pedir(
    metodo: 'GET' | 'POST' | 'DELETE' | 'PUT' | 'PATCH',
    camino: string,
    cuerpo?: unknown,
    opciones: { readonly clave?: string; readonly origen?: string | null } = {},
  ): Promise<Respuesta> {
    const origen = opciones.origen === undefined ? `https://${this.app}.ejemplo` : opciones.origen;
    const respuesta = await fetch(`${this.url}/api/v1${camino}`, {
      method: metodo,
      headers: {
        'x-forwarded-for': this.ip,
        'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36',
        cookie: [...this.cookies].map(([n, v]) => `${n}=${v}`).join('; '),
        ...(origen === null || metodo === 'GET' ? {} : { origin: origen }),
        ...(cuerpo === undefined ? {} : { 'content-type': 'application/json' }),
        ...(opciones.clave ? { 'idempotency-key': opciones.clave } : {}),
      },
      ...(cuerpo === undefined ? {} : { body: JSON.stringify(cuerpo) }),
    });
    for (const texto of respuesta.headers.getSetCookie()) {
      expect(texto).toMatch(/^__Host-/);
      for (const atributo of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) {
        expect(texto).toContain(atributo);
      }
      expect(texto).not.toMatch(/domain/i);
      const [par = ''] = texto.split(';');
      const [nombre = '', valor = ''] = par.split('=');
      if (valor === '') this.cookies.delete(nombre);
      else this.cookies.set(nombre, valor);
    }
    const texto = await respuesta.text();
    const leido: unknown = texto === '' ? undefined : JSON.parse(texto);
    if (respuesta.status >= 400) esquemaError.parse(leido);
    else {
      const ruta = rutaDe(metodo, camino);
      if (ruta === undefined) throw new Error(`Fuera del contrato: ${metodo} ${camino}`);
      expect(respuesta.status).toBe(ruta.respuesta.estado);
      // Estricto: un campo de más, como un hash, falla (F15)
      if (ruta.respuesta.esquema) ruta.respuesta.esquema.parse(leido);
      else expect(texto).toBe('');
    }
    return { estado: respuesta.status, cuerpo: leido as Cuerpo, cabeceras: respuesta.headers };
  }

  post(camino: string, cuerpo?: unknown, opciones?: Parameters<Navegador['pedir']>[3]) {
    return this.pedir('POST', camino, cuerpo, opciones);
  }

  get(camino: string) {
    return this.pedir('GET', camino);
  }

  entrar(identificador: string, contrasena = CONTRASENA) {
    return this.post('/acceso/entrar', { identificador, contrasena, aplicacion: this.app });
  }
}

export interface CuentaDePrueba {
  readonly id: string;
  readonly identificador: string;
  readonly telefono: string;
  /** Solo la central. */
  readonly secreto?: Buffer;
}

/** Una API, su base y atajos para crear cuentas y leer los SMS. */
export async function escenarioDeAcceso(cambios: Record<string, string> = {}) {
  const contenedor: StartedPostgreSqlContainer = await baseMigrada();
  const variables = variablesDe(contenedor, { PROXIES_DE_CONFIANZA: '127.0.0.1', ...cambios });
  const base: BaseDeDatos = baseDeDatosDe(contenedor);
  const { api, url, lineas } = await levantarApi(variables);
  const configuracion = leerConfiguracion('servidor', variables);
  const servicios = montarAcceso(configuracion, base);
  const registro = crearRegistro('prueba', { write: (l) => void lineas.push(l) });
  const cartero = new Cartero(
    base,
    servicios.cifrador,
    crearProveedor(configuracion, base),
    registro,
  );
  const hash = await hashear(CONTRASENA);
  let numero = 0;

  const e = {
    base,
    url,
    lineas,
    variables,
    contenedor,
    servicios,
    ejecutar: (consulta: ReturnType<typeof sql>) => base.consultas.execute(consulta),
    navegador: (app: App) => new Navegador(url, app),

    /** Una cuenta activa con su master o su punto de venta. La central, con TOTP activo. */
    async cuenta(
      tipo: 'cliente' | 'agente' | 'master' | 'central',
      rol = 'gestor',
      masterId?: string,
    ): Promise<CuentaDePrueba & { readonly masterId?: string; readonly agenciaId?: string }> {
      const n = String(++numero).padStart(4, '0');
      const telefono = `+24022210${n}`;
      const nombreUsuario = tipo === 'central' ? `persona${n}` : null;
      const { rows } = await base.consultas.execute<{ id: string }>(sql`
        INSERT INTO usuario (tipo, nombre, telefono_acceso, nombre_usuario, rol, contrasena_hash, estado)
        VALUES (${tipo}, ${`Persona ${n}`}, ${telefono}, ${nombreUsuario},
          ${tipo === 'central' ? rol : null}, ${hash}, 'activa') RETURNING id`);
      const { id } = primera(rows);
      const cuenta = { id, telefono, identificador: nombreUsuario ?? telefono };
      const nuevoMaster = async (usuarioId: string | null) => {
        const { rows: masters } = await base.consultas.execute<{ id: string }>(sql`
          INSERT INTO master (nombre, usuario_id, estado, limite_puntos)
          VALUES (${`Master ${n}`}, ${usuarioId}, 'activa', 10) RETURNING id`);
        return primera(masters).id;
      };
      if (tipo === 'master') return { ...cuenta, masterId: await nuevoMaster(id) };
      if (tipo === 'agente') {
        const suyo = masterId ?? (await nuevoMaster(null));
        const { rows: agencias } = await base.consultas.execute<{ id: string }>(sql`
          INSERT INTO agencia (master_id, nombre, estado, ciudad_id)
          SELECT ${suyo}, ${`Agencia ${n}`}, 'activa', id FROM ciudad WHERE nombre = 'Bata'
          RETURNING id`);
        const agenciaId = primera(agencias).id;
        await base.consultas.execute(
          sql`INSERT INTO agencia_usuario (agencia_id, usuario_id) VALUES (${agenciaId}, ${id})`,
        );
        return { ...cuenta, masterId: suyo, agenciaId };
      }
      if (tipo === 'central') {
        const { uri } = await base.transaccion((tx) =>
          servicios.segundoFactor.iniciar(tx, { id, nombreUsuario: nombreUsuario ?? '' }),
        );
        const secreto = secretoDe(uri);
        await base.transaccion((tx) =>
          servicios.segundoFactor.confirmar(tx, id, codigoTotp(secreto, pasoDe(new Date()))),
        );
        await e.olvidarTotp(id);
        return { ...cuenta, secreto };
      }
      return cuenta;
    },

    /** Como si hubieran pasado 30 segundos: el código actual vuelve a valer. */
    olvidarTotp: (id: string) =>
      base.consultas.execute(
        sql`UPDATE segundo_factor SET ultimo_paso = NULL WHERE usuario_id = ${id}`,
      ),

    /** El último SMS a un teléfono, ya repartido por el trabajador. */
    async sms(telefono: string): Promise<string> {
      await cartero.repartir();
      const { rows } = await base.consultas.execute<{ texto: string }>(sql`
        SELECT texto FROM sms_simulado WHERE telefono = ${telefono}
        ORDER BY enviado_en DESC LIMIT 1`);
      return primera(rows).texto;
    },
    async cuantosSms(telefono: string): Promise<number> {
      const { rows } = await base.consultas.execute(
        sql`SELECT 1 FROM mensaje_salida WHERE telefono = ${telefono}`,
      );
      return rows.length;
    },
    async codigo(telefono: string): Promise<string> {
      return /\b\d{6}\b/.exec(await e.sms(telefono))?.[0] ?? '';
    },
    /** Deja atrás los límites de envío de códigos. */
    pasarUnDia: () =>
      base.consultas.execute(
        sql`UPDATE codigo_verificacion SET creado_en = creado_en - interval '25 hours'`,
      ),

    /** Un navegador con la sesión abierta. */
    async dentro(cuenta: CuentaDePrueba, app: App, recordar = false): Promise<Navegador> {
      const n = e.navegador(app);
      const entrada = await n.entrar(cuenta.identificador);
      if (entrada.cuerpo.estado === 'segundo_factor') {
        const codigo = cuenta.secreto
          ? codigoTotp(cuenta.secreto, pasoDe(new Date()))
          : await e.codigo(cuenta.telefono);
        const paso = await n.post('/acceso/segundo-factor', {
          codigo,
          recordarDispositivo: recordar,
        });
        expect(paso.estado).toBe(200);
        if (cuenta.secreto) await e.olvidarTotp(cuenta.id);
      } else expect(entrada.estado).toBe(200);
      await e.pasarUnDia();
      return n;
    },

    async parar(): Promise<void> {
      await api.close();
      await base.onApplicationShutdown();
      await contenedor.stop();
    },
  };
  return e;
}

export type EscenarioDeAcceso = Awaited<ReturnType<typeof escenarioDeAcceso>>;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** El secreto que leería la app de autenticación en el código QR. */
export function secretoDe(uri: string): Buffer {
  const texto = new URL(uri).searchParams.get('secret') ?? '';
  const bits = Array.from(texto, (c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => Number.parseInt(b, 2)));
}

export const totpDe = (secreto: Buffer): string => codigoTotp(secreto, pasoDe(new Date()));
export const nuevaClave = (): string => randomUUID();
