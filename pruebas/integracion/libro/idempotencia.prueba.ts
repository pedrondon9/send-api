import { randomUUID } from 'node:crypto';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { BaseDeDatos, Consultas } from '../../../src/infra/base-de-datos/base-de-datos.js';
import { Cifrador } from '../../../src/infra/cifrado/cifrado.js';
import { ErrorDeAplicacion } from '../../../src/infra/errores/error-de-aplicacion.js';
import {
  borrarClavesCaducadas,
  Idempotencia,
  type PeticionIdempotente,
  type RespuestaGuardada,
} from '../../../src/infra/idempotencia/servicio.js';
import * as libro from '../../../src/modulos/libro/index.js';
import { baseDeDatosDe, baseMigrada, Escenario, primera, x } from '../../apoyo/libro.js';

let contenedor: StartedPostgreSqlContainer;
let base: BaseDeDatos;
let e: Escenario;
let usuario: string;
let agencia: string;

const CLAVE_1 = { id: 1, clave: Buffer.alloc(32, 1) };
const cifrador = new Cifrador({ actual: CLAVE_1, anteriores: [] });
const PLAZO_MS = 1_000;

beforeAll(async () => {
  contenedor = await baseMigrada();
  base = baseDeDatosDe(contenedor, { BD_POOL_MAXIMO: '30' });
  e = new Escenario(base);
  usuario = await e.usuario();
  const m = await e.master('MI');
  agencia = await e.agencia('AI', m);
  await e.ingresoBancario(m, 1_000_000n);
});

afterEach(() => e.comprobarLibro());

afterAll(async () => {
  await base.onApplicationShutdown();
  await contenedor.stop();
});

const huella = (texto: string): string =>
  Buffer.from(texto.padEnd(32, '-')).toString('hex').slice(0, 64);

function peticion(cuerpo = 'recarga de 400'): PeticionIdempotente {
  return { usuarioId: usuario, clave: randomUUID(), huella: huella(cuerpo) };
}

/** Recarga 400 al punto de venta y responde 201 con el asiento. */
function recargar(espera = 0): (tx: Consultas) => Promise<RespuestaGuardada> {
  return async (tx) => {
    const op = await e.operacion('recarga_agente', tx);
    const resultado = await libro.recargaAgente(tx, {
      operacionId: op,
      agenciaId: agencia,
      importe: x(400n),
    });
    if (!resultado.ok) throw new ErrorDeAplicacion('SALDO_INSUFICIENTE');
    if (espera > 0) await new Promise((r) => setTimeout(r, espera));
    return { codigoHttp: 201, cuerpo: { operacion: op, asiento: resultado.valor, importe: '400' } };
  };
}

const codigoDe = (motivo: unknown): unknown =>
  motivo instanceof ErrorDeAplicacion ? motivo.codigo : motivo;

describe('idempotencia', () => {
  it('la misma clave 20 veces a la vez produce un asiento; al repetir, 20 respuestas iguales', async () => {
    const servicio = new Idempotencia(base, cifrador, PLAZO_MS * 60);
    const p = peticion();
    const antes = await e.asientos();
    const resultados = await Promise.allSettled(
      Array.from({ length: 20 }, () => servicio.ejecutar(p, recargar(300))),
    );
    expect(await e.asientos()).toBe(antes + 1);
    const hechas = resultados.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    const rechazos = resultados.flatMap((r) =>
      r.status === 'rejected' ? [codigoDe(r.reason)] : [],
    );
    // Mientras la primera sigue en curso, las demás reciben 409 sin esperar (docs/03)
    expect(hechas.length).toBeGreaterThanOrEqual(1);
    expect(new Set(rechazos)).toEqual(new Set(rechazos.length > 0 ? ['OPERACION_EN_CURSO'] : []));
    const primeraRespuesta = hechas[0];
    for (const h of hechas) expect(h).toEqual(primeraRespuesta);

    const repetidas = await Promise.all(
      Array.from({ length: 20 }, () => servicio.ejecutar(p, recargar())),
    );
    expect(repetidas).toEqual(Array.from({ length: 20 }, () => primeraRespuesta));
    expect(await e.asientos()).toBe(antes + 1);
  });

  it('la misma clave con otro contenido: 409 IDEMPOTENCIA_DISTINTA, en curso o completada', async () => {
    const servicio = new Idempotencia(base, cifrador, PLAZO_MS * 60);
    const p = peticion();
    const enCurso = servicio.ejecutar(p, recargar(300));
    await new Promise((r) => setTimeout(r, 100));
    const otra = { ...p, huella: huella('otra cosa') };
    await expect(servicio.ejecutar(otra, recargar())).rejects.toMatchObject({
      codigo: 'IDEMPOTENCIA_DISTINTA',
    });
    await enCurso;
    await expect(servicio.ejecutar(otra, recargar())).rejects.toMatchObject({
      codigo: 'IDEMPOTENCIA_DISTINTA',
    });
  });

  it('un error deja la clave libre: la misma petición se ejecuta después, una vez', async () => {
    const servicio = new Idempotencia(base, cifrador, PLAZO_MS * 60);
    const p = peticion();
    const antes = await e.asientos();
    await expect(
      servicio.ejecutar(p, async (tx) => {
        await recargar()(tx);
        throw new ErrorDeAplicacion('PIN_INCORRECTO');
      }),
    ).rejects.toMatchObject({ codigo: 'PIN_INCORRECTO' });
    expect(await e.asientos()).toBe(antes);
    const { rows } = await base.consultas.execute(
      sql`SELECT 1 FROM idempotencia WHERE usuario_id = ${p.usuarioId} AND clave = ${p.clave}`,
    );
    expect(rows).toEqual([]);
    await servicio.ejecutar(p, recargar());
    await servicio.ejecutar(p, recargar());
    expect(await e.asientos()).toBe(antes + 1);
  });

  it('una clave abandonada se recupera pasado el plazo, y el intento antiguo ya no confirma', async () => {
    const servicio = new Idempotencia(base, cifrador, PLAZO_MS);
    const p = peticion();
    const antes = await e.asientos();
    // El intento antiguo se queda colgado dentro de su transacción
    const antiguo = servicio.ejecutar(p, recargar(2_500)).catch((error: unknown) => error);
    await new Promise((r) => setTimeout(r, 200));
    await expect(servicio.ejecutar(p, recargar())).rejects.toMatchObject({
      codigo: 'OPERACION_EN_CURSO',
    });
    await new Promise((r) => setTimeout(r, PLAZO_MS + 200));
    // Con otro contenido sigue siendo otra petición
    await expect(
      servicio.ejecutar({ ...p, huella: huella('otra') }, recargar()),
    ).rejects.toMatchObject({
      codigo: 'IDEMPOTENCIA_DISTINTA',
    });
    const nuevo = await servicio.ejecutar(p, recargar());
    expect(codigoDe(await antiguo)).toBe('OPERACION_EN_CURSO');
    expect(await e.asientos()).toBe(antes + 1);
    expect(await servicio.ejecutar(p, recargar())).toEqual(nuevo);
  });

  it('una clave caducada cuenta como inexistente, y la limpieza la borra', async () => {
    const servicio = new Idempotencia(base, cifrador, PLAZO_MS * 60);
    const p = peticion();
    const primeraVez = await servicio.ejecutar(p, recargar());
    await base.consultas.execute(sql`
      UPDATE idempotencia SET completada_en = now() - interval '25 hours',
        caduca_en = now() - interval '1 hour'
      WHERE usuario_id = ${p.usuarioId} AND clave = ${p.clave}`);
    const segundaVez = await servicio.ejecutar(p, recargar());
    expect(segundaVez).not.toEqual(primeraVez);

    const caducada = peticion();
    await servicio.ejecutar(caducada, recargar());
    await base.consultas.execute(sql`
      UPDATE idempotencia SET caduca_en = now() - interval '1 second'
      WHERE usuario_id = ${caducada.usuarioId} AND clave = ${caducada.clave}`);
    expect(await borrarClavesCaducadas(base.consultas)).toBeGreaterThanOrEqual(1);
    const { rows } = await base.consultas.execute(
      sql`SELECT 1 FROM idempotencia WHERE usuario_id = ${caducada.usuarioId} AND clave = ${caducada.clave}`,
    );
    expect(rows).toEqual([]);
  });

  it('la respuesta se guarda cifrada y se sigue leyendo tras cambiar la clave', async () => {
    const p = peticion();
    const guardada = await new Idempotencia(base, cifrador, PLAZO_MS * 60).ejecutar(p, recargar());
    const { rows } = await base.consultas.execute<{ respuesta: Buffer; clave_cifrado_id: number }>(
      sql`SELECT respuesta, clave_cifrado_id FROM idempotencia WHERE usuario_id = ${p.usuarioId} AND clave = ${p.clave}`,
    );
    const fila = primera(rows);
    expect(fila.clave_cifrado_id).toBe(1);
    expect(fila.respuesta.toString('latin1')).not.toContain('"importe"');

    const rotado = new Cifrador({
      actual: { id: 2, clave: Buffer.alloc(32, 2) },
      anteriores: [CLAVE_1],
    });
    expect(await new Idempotencia(base, rotado, PLAZO_MS * 60).ejecutar(p, recargar())).toEqual(
      guardada,
    );
    // Sin la clave antigua no se puede leer, y no se ejecuta otra vez
    const sinLaAntigua = new Cifrador({
      actual: { id: 2, clave: Buffer.alloc(32, 2) },
      anteriores: [],
    });
    const antes = await e.asientos();
    await expect(
      new Idempotencia(base, sinLaAntigua, PLAZO_MS * 60).ejecutar(p, recargar()),
    ).rejects.toThrow();
    expect(await e.asientos()).toBe(antes);
  });

  it('una respuesta vacía (204) se guarda, y al repetir no se ejecuta otra vez', async () => {
    const servicio = new Idempotencia(base, cifrador, PLAZO_MS * 60);
    const p = peticion();
    const antes = await e.asientos();
    const sinCuerpo = async (tx: Consultas): Promise<RespuestaGuardada> => {
      await recargar()(tx);
      return { codigoHttp: 204 };
    };
    expect(await servicio.ejecutar(p, sinCuerpo)).toEqual({ codigoHttp: 204 });
    expect(await servicio.ejecutar(p, sinCuerpo)).toEqual({ codigoHttp: 204 });
    expect(await e.asientos()).toBe(antes + 1);
    // Un cuerpo null no es lo mismo que no tener cuerpo
    const conNull = peticion();
    const nulo = () => Promise.resolve({ codigoHttp: 200, cuerpo: null });
    expect((await servicio.ejecutar(conNull, nulo)).cuerpo).toBeNull();
    expect((await servicio.ejecutar(conNull, nulo)).cuerpo).toBeNull();
  });

  it('solo una respuesta 2xx consume la clave', async () => {
    const servicio = new Idempotencia(base, cifrador, PLAZO_MS * 60);
    const p = peticion();
    await expect(
      servicio.ejecutar(p, () => Promise.resolve({ codigoHttp: 409, cuerpo: {} })),
    ).rejects.toThrow('2xx');
    await servicio.ejecutar(p, recargar());
  });
});
