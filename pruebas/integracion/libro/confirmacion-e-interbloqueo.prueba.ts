import { randomUUID } from 'node:crypto';
import { connect, createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { setTimeout as esperar } from 'node:timers/promises';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  BaseDeDatos,
  falloAlConfirmar,
  type Consultas,
} from '../../../src/infra/base-de-datos/base-de-datos.js';
import { bloquear } from '../../../src/infra/base-de-datos/bloqueos.js';
import { Cifrador } from '../../../src/infra/cifrado/cifrado.js';
import { leerConfiguracion } from '../../../src/infra/configuracion/configuracion.js';
import { esFalloDeDisponibilidad } from '../../../src/infra/base-de-datos/fallos.js';
import {
  Idempotencia,
  type PeticionIdempotente,
  type RespuestaGuardada,
} from '../../../src/infra/idempotencia/servicio.js';
import { crearRegistro } from '../../../src/infra/registros/registro.js';
import * as libro from '../../../src/modulos/libro/index.js';
import { baseDeDatosDe, baseMigrada, clienteDe, Escenario, primera, x } from '../../apoyo/libro.js';
import { urlDe, variablesDe } from '../../apoyo/postgres.js';

let contenedor: StartedPostgreSqlContainer;
let base: BaseDeDatos;
let e: Escenario;
let usuario: string;
let m: string;
let agencia: string;
const cifrador = new Cifrador({ actual: { id: 1, clave: Buffer.alloc(32, 1) }, anteriores: [] });

beforeAll(async () => {
  contenedor = await baseMigrada();
  base = baseDeDatosDe(contenedor);
  e = new Escenario(base);
  usuario = await e.usuario();
  m = await e.master('MR');
  agencia = await e.agencia('AR', m);
  await e.ingresoBancario(m, 1_000_000n);
});

afterAll(async () => {
  await base.onApplicationShutdown();
  await contenedor.stop();
});

const peticion = (): PeticionIdempotente => ({
  usuarioId: usuario,
  clave: randomUUID(),
  huella: 'ab'.repeat(32),
});

async function contar(tabla: 'operacion' | 'asiento'): Promise<number> {
  const { rows } = await base.consultas.execute<{ n: string }>(
    sql`SELECT count(*)::text AS n FROM ${sql.identifier(tabla)}`,
  );
  return Number(primera(rows).n);
}

async function estadoDeClave(p: PeticionIdempotente): Promise<string | undefined> {
  const { rows } = await base.consultas.execute<{ estado: string }>(
    sql`SELECT estado FROM idempotencia WHERE usuario_id = ${p.usuarioId} AND clave = ${p.clave}`,
  );
  return rows[0]?.estado;
}

const codigoDe = (error: unknown): string | undefined => {
  for (let c = error, n = 0; c instanceof Error && n < 8; c = c.cause, n++) {
    const codigo = (c as { code?: unknown }).code;
    if (typeof codigo === 'string') return codigo;
  }
  return undefined;
};

describe('interbloqueo provocado de verdad', () => {
  it('PostgreSQL lo detecta, se repite la operación entera una sola vez y el libro cuadra', async () => {
    const cuentaAgente = primera(
      (
        await base.consultas.execute<{ id: string }>(
          sql`SELECT id FROM cuenta WHERE tipo = 'agente' AND agencia_id = ${agencia}`,
        )
      ).rows,
    ).id;
    const servicio = new Idempotencia(base, cifrador, 60_000);
    const p = peticion();
    const [operaciones, asientos, saldoAntes] = [
      await contar('operacion'),
      await contar('asiento'),
      await e.saldo('agente:AR'),
    ];

    // La otra transacción, con SQL directo: tarda 10 s en buscar interbloqueos, así que es la
    // de la API (1 s por omisión) la que PostgreSQL elige como víctima
    const otra = await clienteDe(contenedor, 'postgres');
    await otra.query("SET deadlock_timeout = '10s'");
    const apiTieneMaster = Promise.withResolvers<undefined>();
    const otraTieneCuenta = Promise.withResolvers<undefined>();
    const fallos: unknown[] = [];
    let intentos = 0;

    const trabajo = async (tx: Consultas): Promise<RespuestaGuardada> => {
      intentos++;
      const op = await e.operacion('recarga_agente', tx);
      try {
        if (intentos === 1) {
          await bloquear(tx, 'master', [m]);
          apiTieneMaster.resolve(undefined);
          await otraTieneCuenta.promise;
        }
        const r = await libro.recargaAgente(tx, {
          operacionId: op,
          agenciaId: agencia,
          importe: x(700n),
        });
        if (!r.ok) throw new Error(r.motivo);
        return { codigoHttp: 201, cuerpo: { operacion: op, asiento: r.valor } };
      } catch (error) {
        fallos.push(error);
        throw error;
      }
    };

    const otraTermina = (async () => {
      await otra.query('BEGIN');
      await otra.query('SELECT id FROM cuenta WHERE id = $1 FOR UPDATE', [cuentaAgente]);
      otraTieneCuenta.resolve(undefined);
      await apiTieneMaster.promise;
      // Cierra el ciclo: la API espera la cuenta y esta espera al master
      await otra.query('SELECT id FROM master WHERE id = $1 FOR UPDATE', [m]);
      await esperar(300);
      await otra.query('COMMIT');
    })();

    try {
      const respuesta = await servicio.ejecutar(p, trabajo);
      await otraTermina;
      expect(fallos.map(codigoDe)).toEqual(['40P01']);
      expect(intentos).toBe(2);
      expect(await contar('operacion')).toBe(operaciones + 1);
      expect(await contar('asiento')).toBe(asientos + 1);
      expect(await e.saldo('agente:AR')).toBe(saldoAntes + 700n);
      expect(await estadoDeClave(p)).toBe('completada');
      // La repetición devuelve lo mismo y no ejecuta nada
      expect(await servicio.ejecutar(p, trabajo)).toEqual(respuesta);
      expect(intentos).toBe(2);
      await e.comprobarLibro();
    } finally {
      await otra.end();
    }
  });
});

/** Proxy TCP que, cuando se arma, corta la conexión al ver pasar el COMMIT. */
class ProxyQueCorta {
  private servidor!: Server;
  private readonly sockets = new Set<Socket>();
  armado: 'tras_llegar' | 'antes_de_llegar' | undefined;
  disparado = false;

  async abrir(): Promise<string> {
    this.servidor = createServer((cliente) => {
      const pg = connect(contenedor.getPort(), contenedor.getHost());
      let silenciar = false;
      this.sockets.add(cliente).add(pg);
      cliente.on('data', (datos) => {
        const esCommit = datos[0] === 0x51 && datos.includes('COMMIT\0');
        if (esCommit && this.armado !== undefined) {
          const modo = this.armado;
          this.armado = undefined;
          this.disparado = true;
          silenciar = true;
          if (modo === 'tras_llegar') {
            // El servidor confirma, pero su respuesta no llega nunca
            pg.write(datos);
            setTimeout(() => {
              cliente.destroy();
              pg.destroy();
            }, 500);
          } else {
            cliente.destroy();
            pg.destroy();
          }
          return;
        }
        pg.write(datos);
      });
      pg.on('data', (datos) => {
        if (!silenciar) cliente.write(datos);
      });
      for (const s of [cliente, pg]) {
        s.on('error', () => undefined);
        s.on('close', () => {
          cliente.destroy();
          pg.destroy();
        });
      }
    }).listen(0, '127.0.0.1');
    await new Promise((r) => this.servidor.once('listening', r));
    const destino = new URL(urlDe(contenedor, 'api_aplicacion'));
    destino.host = `127.0.0.1:${String((this.servidor.address() as AddressInfo).port)}`;
    return destino.toString();
  }

  cerrar(): void {
    for (const s of this.sockets) s.destroy();
    this.servidor.close();
  }
}

describe('corte de la conexión durante el COMMIT', () => {
  async function conProxy(
    trabajo: (otra: BaseDeDatos, proxy: ProxyQueCorta) => Promise<void>,
  ): Promise<void> {
    const proxy = new ProxyQueCorta();
    const variables = variablesDe(contenedor, { BD_URL_APLICACION: await proxy.abrir() });
    const otra = new BaseDeDatos({
      proceso: 'prueba-corte',
      base: leerConfiguracion('api', variables).base,
      registro: crearRegistro('prueba', { write: () => undefined }),
    });
    try {
      await trabajo(otra, proxy);
    } finally {
      await otra.onApplicationShutdown();
      proxy.cerrar();
    }
  }

  function recargar(contador: { n: number }) {
    return async (tx: Consultas): Promise<RespuestaGuardada> => {
      contador.n++;
      const op = await e.operacion('recarga_agente', tx);
      const r = await libro.recargaAgente(tx, {
        operacionId: op,
        agenciaId: agencia,
        importe: x(300n),
      });
      if (!r.ok) throw new Error(r.motivo);
      return { codigoHttp: 201, cuerpo: { operacion: op, asiento: r.valor } };
    };
  }

  it('el COMMIT llega y la respuesta se pierde: dudoso, sin reintento, clave sin liberar, y la repetición devuelve lo guardado', async () => {
    await conProxy(async (otra, proxy) => {
      const servicio = new Idempotencia(otra, cifrador, 60_000);
      const p = peticion();
      const contador = { n: 0 };
      const [asientos, saldo] = [await contar('asiento'), await e.saldo('agente:AR')];
      proxy.armado = 'tras_llegar';
      const error = await servicio.ejecutar(p, recargar(contador)).then(
        () => undefined,
        (err: unknown) => err,
      );
      expect(proxy.disparado).toBe(true);
      expect(error).toBeInstanceOf(Error);
      expect(falloAlConfirmar(error)).toBe(true);
      // Para la capa HTTP: 503 NO_DISPONIBLE, que no afirma que fallara
      expect(esFalloDeDisponibilidad(error)).toBe(true);
      expect(contador.n).toBe(1);
      // Se guardó: el dinero y la clave, juntos
      expect(await contar('asiento')).toBe(asientos + 1);
      expect(await e.saldo('agente:AR')).toBe(saldo + 300n);
      expect(await estadoDeClave(p)).toBe('completada');
      // El cliente reenvía con la misma clave: recibe el resultado y no se ejecuta otra vez
      const repetida = await servicio.ejecutar(p, recargar(contador));
      expect(repetida.codigoHttp).toBe(201);
      expect(contador.n).toBe(1);
      expect(await contar('asiento')).toBe(asientos + 1);
      await e.comprobarLibro();
    });
  });

  it('el COMMIT no llega: dudoso, sin reintento ni liberación; pasado el plazo se ejecuta una vez', async () => {
    await conProxy(async (otra, proxy) => {
      const PLAZO = 1_500;
      const servicio = new Idempotencia(otra, cifrador, PLAZO);
      const p = peticion();
      const contador = { n: 0 };
      const [asientos, saldo] = [await contar('asiento'), await e.saldo('agente:AR')];
      proxy.armado = 'antes_de_llegar';
      const error = await servicio.ejecutar(p, recargar(contador)).then(
        () => undefined,
        (err: unknown) => err,
      );
      expect(proxy.disparado).toBe(true);
      expect(falloAlConfirmar(error)).toBe(true);
      expect(contador.n).toBe(1);
      // No se guardó nada, pero la API no lo sabe: la clave sigue en curso
      expect(await contar('asiento')).toBe(asientos);
      expect(await e.saldo('agente:AR')).toBe(saldo);
      expect(await estadoDeClave(p)).toBe('en_curso');
      await expect(servicio.ejecutar(p, recargar(contador))).rejects.toMatchObject({
        codigo: 'OPERACION_EN_CURSO',
      });
      expect(contador.n).toBe(1);
      await esperar(PLAZO + 300);
      await servicio.ejecutar(p, recargar(contador));
      await servicio.ejecutar(p, recargar(contador));
      expect(contador.n).toBe(2);
      expect(await contar('asiento')).toBe(asientos + 1);
      await e.comprobarLibro();
    });
  });
});
