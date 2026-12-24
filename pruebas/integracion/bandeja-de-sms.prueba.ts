import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BaseDeDatos } from '../../src/infra/base-de-datos/base-de-datos.js';
import { Cifrador } from '../../src/infra/cifrado/cifrado.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';
import {
  BandejaDeSms,
  Cartero,
  crearProveedor,
  SmsRechazado,
  type ProveedorSms,
  type Sms,
} from '../../src/modulos/mensajes/index.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { baseDeDatosDe, baseMigrada, primera } from '../apoyo/libro.js';
import { variablesDe } from '../apoyo/postgres.js';

const TELEFONO = '+240222000001';
const CODIGO = '918273';
const PLAZOS = { plazoMs: 150, intentos: 3, esperasS: [0], abandonoS: 60, simultaneos: 5 };

let contenedor: StartedPostgreSqlContainer;
let base: BaseDeDatos;
const cifrador = new Cifrador({ actual: { id: 1, clave: Buffer.alloc(32, 1) }, anteriores: [] });
const bandeja = new BandejaDeSms(cifrador, 'Marca');
const lineas: string[] = [];
const registro = crearRegistro('prueba', { write: (l) => void lineas.push(l) });

beforeAll(async () => {
  contenedor = await baseMigrada();
  base = baseDeDatosDe(contenedor);
});

afterAll(async () => {
  await base.onApplicationShutdown();
  await contenedor.stop();
});

beforeEach(async () => {
  lineas.length = 0;
  await base.consultas.execute(sql`DELETE FROM mensaje_salida`);
  await base.consultas.execute(sql`DELETE FROM sms_simulado`);
  await base.consultas.execute(
    sql`UPDATE alerta SET resuelta_en = now() WHERE resuelta_en IS NULL`,
  );
});

const dejar = (caducaEn?: Date) =>
  base.transaccion((tx) =>
    bandeja.dejar(tx, {
      telefono: TELEFONO,
      plantilla: 'codigo_entrada',
      datos: { codigo: CODIGO },
      ...(caducaEn ? { caducaEn } : {}),
    }),
  );

const cartero = (proveedor: ProveedorSms) =>
  new Cartero(base, cifrador, proveedor, registro, PLAZOS);

async function mensaje() {
  const { rows } = await base.consultas.execute<{
    estado: string;
    intentos: number;
    contenido: Buffer | null;
  }>(sql`SELECT estado, intentos, contenido FROM mensaje_salida`);
  return primera(rows);
}

async function alertasAbiertas(): Promise<number> {
  const { rows } = await base.consultas.execute(
    sql`SELECT 1 FROM alerta WHERE tipo = 'sms_fallido' AND resuelta_en IS NULL`,
  );
  return rows.length;
}

describe('bandeja de SMS', () => {
  it('guarda el texto cifrado, lo envía una vez y después lo borra', async () => {
    await dejar();
    const antes = await mensaje();
    expect(antes.estado).toBe('pendiente');
    expect(antes.contenido?.toString('latin1')).not.toContain(CODIGO);

    const enviados: Sms[] = [];
    const proveedor: ProveedorSms = {
      enviar: (sms) => {
        enviados.push(sms);
        return Promise.resolve({ referencia: 'r1' });
      },
    };
    // Tres trabajadores a la vez: ninguno repite el mensaje
    await Promise.all([1, 2, 3].map(() => cartero(proveedor).repartir()));
    expect(enviados).toHaveLength(1);
    expect(enviados[0]?.telefono).toBe(TELEFONO);
    expect(enviados[0]?.texto).toContain(`Marca: tu código para entrar es ${CODIGO}`);
    expect(await mensaje()).toEqual({ estado: 'enviado', intentos: 1, contenido: null });
  });

  it('si la transacción se revierte, no hay SMS', async () => {
    await expect(
      base.transaccion(async (tx) => {
        await bandeja.dejar(tx, { telefono: TELEFONO, plantilla: 'telefono_cambiado', datos: {} });
        throw new Error('no');
      }),
    ).rejects.toThrow('no');
    const { rows } = await base.consultas.execute(sql`SELECT 1 FROM mensaje_salida`);
    expect(rows).toHaveLength(0);
  });

  it.each<[string, ProveedorSms]>([
    ['caído', { enviar: () => Promise.reject(new Error('ECONNREFUSED')) }],
    ['lento', { enviar: () => new Promise(() => undefined) }],
  ])('F12: con el proveedor %s se reintenta y al final avisa una vez', async (_, proveedor) => {
    await dejar();
    const c = cartero(proveedor);
    const inicio = performance.now();
    await c.repartir();
    expect(performance.now() - inicio).toBeLessThan(3000);
    expect((await mensaje()).estado).toBe('fallido');
    expect((await mensaje()).intentos).toBe(3);
    expect(await alertasAbiertas()).toBe(1);

    await base.consultas.execute(sql`DELETE FROM mensaje_salida`);
    await dejar();
    await c.repartir();
    expect(await alertasAbiertas()).toBe(1);
    // Regla 11: ni el código ni el teléfono llegan a los registros
    expect(lineas.join('')).not.toMatch(new RegExp(`${CODIGO}|222000001`));
  });

  it('F12: si el proveedor rechaza el mensaje, no se reintenta', async () => {
    await dejar();
    await cartero({
      enviar: () => Promise.reject(new SmsRechazado('número no válido')),
    }).repartir();
    expect(await mensaje()).toEqual({ estado: 'fallido', intentos: 1, contenido: null });
    expect(await alertasAbiertas()).toBe(1);
  });

  it('un mensaje caducado no se envía', async () => {
    await dejar(new Date(Date.now() - 1000));
    let llamadas = 0;
    await cartero({
      enviar: () => {
        llamadas++;
        return Promise.resolve({ referencia: 'x' });
      },
    }).repartir();
    expect(llamadas).toBe(0);
    expect((await mensaje()).estado).toBe('caducado');
  });

  it('uno que quedó a medias se vuelve a tomar pasado el plazo', async () => {
    await dejar();
    await base.consultas.execute(sql`UPDATE mensaje_salida SET estado = 'enviando',
      intentos = 1, proximo_intento = now() + interval '1 minute'`);
    const c = cartero({ enviar: () => Promise.resolve({ referencia: 'x' }) });
    expect(await c.repartir()).toBe(0);
    await base.consultas.execute(sql`UPDATE mensaje_salida SET proximo_intento = now()`);
    expect(await c.repartir()).toBe(1);
    expect((await mensaje()).estado).toBe('enviado');
  });

  it('el proveedor simulado guarda el mensaje, y en producción no arranca', async () => {
    const leer = (cambios: Record<string, string>) =>
      leerConfiguracion('trabajador', variablesDe(contenedor, cambios));
    await dejar();
    await cartero(crearProveedor(leer({}), base)).repartir();
    const { rows } = await base.consultas.execute<{ texto: string }>(
      sql`SELECT texto FROM sms_simulado WHERE telefono = ${TELEFONO}`,
    );
    expect(primera(rows).texto).toContain(CODIGO);
    expect(() => crearProveedor({ ...leer({}), entorno: 'produccion' }, base)).toThrow();
    expect(() => crearProveedor(leer({ SMS_PROVEEDOR: 'twilio' }), base)).toThrow();
  });
});
