import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { Client } from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { BaseDeDatos } from '../../../src/infra/base-de-datos/base-de-datos.js';
import * as libro from '../../../src/modulos/libro/index.js';
import { ejecutar, variablesDe } from '../../apoyo/postgres.js';
import {
  baseDeDatosDe,
  baseMigrada,
  clienteDe,
  Escenario,
  exigir,
  primera,
  x,
} from '../../apoyo/libro.js';

// Los descuadres se introducen como administrador y con los disparadores apagados
// (session_replication_role = replica): es lo que podría hacer quien administra la base.

let contenedor: StartedPostgreSqlContainer;
let base: BaseDeDatos;
let e: Escenario;
let admin: Client;

beforeAll(async () => {
  contenedor = await baseMigrada();
  base = baseDeDatosDe(contenedor);
  e = new Escenario(base);
  admin = await clienteDe(contenedor, 'postgres');
});

afterAll(async () => {
  await admin.end();
  await base.onApplicationShutdown();
  await contenedor.stop();
});

const verificar = () => ejecutar('verificar-libro', variablesDe(contenedor));
const problemas = () => libro.verificarLibro(base.consultas);

async function sinDisparadores(sentencias: string, parametros: unknown[] = []): Promise<void> {
  await admin.query('BEGIN');
  await admin.query('SET LOCAL session_replication_role = replica');
  await admin.query(sentencias, parametros);
  await admin.query('COMMIT');
}

async function cuenta(tipo: string, titular?: string): Promise<string> {
  const { rows } = await admin.query<{ id: string }>(
    `SELECT id FROM cuenta WHERE tipo = $1
       AND coalesce(master_id, agencia_id, cliente_id)::text IS NOT DISTINCT FROM $2`,
    [tipo, titular ?? null],
  );
  return primera(rows).id;
}

it('con el libro limpio sale con 0, y detecta cada descuadre introducido a propósito', async () => {
  const m = await e.master('MV');
  const a = await e.agencia('AV', m);
  await e.ingresoBancario(m, 50_000n);
  await e.recargarAgencia(a, 20_000n);
  const limpio = await verificar();
  expect(limpio.codigo).toBe(0);
  expect(limpio.salida).toContain('El libro cuadra');

  // 2. Un saldo escrito a mano
  await sinDisparadores('UPDATE cuenta SET saldo = saldo + 1 WHERE id = $1', [
    await cuenta('master', m),
  ]);
  expect(await problemas()).toEqual([
    expect.objectContaining({
      invariante: 2,
      descripcion: expect.stringContaining('suma de sus movimientos') as unknown,
    }),
  ]);
  const descuadrado = await verificar();
  expect(descuadrado.codigo).toBe(1);
  expect(descuadrado.salida).toContain('El libro no cuadra');
  await sinDisparadores('UPDATE cuenta SET saldo = saldo - 1 WHERE id = $1', [
    await cuenta('master', m),
  ]);
  expect(await problemas()).toEqual([]);

  // 1. Un asiento que no suma cero
  const op = await e.operacion('recarga_master');
  await sinDisparadores(
    `WITH a AS (INSERT INTO asiento (operacion_id, tipo, clase) VALUES ($1, 'recarga_master_banco', 'apertura') RETURNING id)
     INSERT INTO movimiento (asiento_id, cuenta_id, importe)
     SELECT a.id, c, i FROM a, unnest($2::uuid[], $3::bigint[]) AS t(c, i)`,
    [op, [await cuenta('banco_respaldo'), await cuenta('master', m)], ['-100', '90']],
  );
  const invariantes = (await problemas()).map((p) => p.invariante);
  expect(invariantes).toContain(1);
  expect((await verificar()).codigo).toBe(1);
});

it('F27: detecta dinero nuevo en la tesorería que no viene del banco ni de las ganancias', async () => {
  const otra = await baseMigrada();
  const b = baseDeDatosDe(otra);
  const esc = new Escenario(b);
  const raiz = await clienteDe(otra, 'postgres');
  try {
    const m = await esc.master('MT');
    await esc.ingresoBancario(m, 1_000n);
    // Un asiento cuadrado, pero de un tipo que no puede llevar dinero de un master a la tesorería
    const op = await esc.operacion('reinversion');
    const ids = await raiz.query<{ tipo: string; id: string }>(
      `SELECT tipo, id FROM cuenta WHERE tipo = 'tesoreria_central' OR (tipo = 'master' AND master_id = $1)`,
      [m],
    );
    const id = (t: string) => primera(ids.rows.filter((r) => r.tipo === t)).id;
    await raiz.query('BEGIN');
    await raiz.query('SET LOCAL session_replication_role = replica');
    await raiz.query(
      `WITH a AS (INSERT INTO asiento (operacion_id, tipo, clase) VALUES ($1, 'reinversion', 'apertura') RETURNING id)
       INSERT INTO movimiento (asiento_id, cuenta_id, importe)
       SELECT a.id, c, i FROM a, unnest($2::uuid[], $3::bigint[]) AS t(c, i)`,
      [op, [id('master'), id('tesoreria_central')], ['-1000', '1000']],
    );
    await raiz.query(
      `UPDATE cuenta SET saldo = saldo + CASE tipo WHEN 'master' THEN -1000 ELSE 1000 END,
         version = version + 1 WHERE id = ANY($1::uuid[])`,
      [[id('master'), id('tesoreria_central')]],
    );
    await raiz.query('COMMIT');
    const encontrados = await libro.verificarLibro(b.consultas);
    expect(encontrados).toEqual([
      expect.objectContaining({
        invariante: null,
        descripcion: 'Una cuenta se mueve en un asiento que no la admite',
        detalle: expect.objectContaining({
          tipo_cuenta: 'master',
          flujo: 'reinversion',
        }) as unknown,
      }),
    ]);

    // 12. Un master dado de baja con saldo en su red
    const baja = await esc.master('MBAJA');
    await esc.ingresoBancario(baja, 500n);
    await esc.estadoDelMaster(baja, 'en_liquidacion', 'desactivada');
    expect((await libro.verificarLibro(b.consultas)).map((p) => p.invariante)).toContain(12);

    // 8. Comisión abonada en la red del master de la empresa
    const empresa = await esc.empresa();
    const propia = await esc.agencia('PV', empresa);
    const envio = await esc.operacion('envio_agencia');
    const comision = (
      await raiz.query<{ id: string }>(
        `SELECT id FROM cuenta WHERE tipo = 'comision_agencia' AND agencia_id = $1`,
        [propia],
      )
    ).rows;
    const pendientes = (
      await raiz.query<{ id: string }>(`SELECT id FROM cuenta WHERE tipo = 'por_repartir'`)
    ).rows;
    await raiz.query('BEGIN');
    await raiz.query('SET LOCAL session_replication_role = replica');
    await raiz.query(
      `WITH a AS (INSERT INTO asiento (operacion_id, tipo, clase) VALUES ($1, 'envio_agencia', 'apertura') RETURNING id)
       INSERT INTO movimiento (asiento_id, cuenta_id, importe)
       SELECT a.id, c, i FROM a, unnest($2::uuid[], $3::bigint[]) AS t(c, i)`,
      [envio, [primera(comision).id, primera(pendientes).id], ['700', '-700']],
    );
    await raiz.query('COMMIT');
    expect((await libro.verificarLibro(b.consultas)).map((p) => p.invariante)).toContain(8);
  } finally {
    await raiz.end();
    await b.onApplicationShutdown();
    await otra.stop();
  }
});

it('un inverso alterado se detecta', async () => {
  const m = await e.master('MI2');
  const op = await e.operacion('recarga_master');
  exigir(
    await e.tx((tx) =>
      libro.recargaMasterBanco(tx, { operacionId: op, masterId: m, importe: x(700n) }),
    ),
  );
  const inverso = exigir(await e.tx((tx) => libro.anularRecargaMaster(tx, op)));
  await sinDisparadores(`UPDATE movimiento SET importe = importe * 2 WHERE asiento_id = $1`, [
    inverso,
  ]);
  const descripciones = (await problemas()).map((p) => p.descripcion);
  expect(descripciones).toContain('Un inverso no es exactamente el asiento que invierte');
});
