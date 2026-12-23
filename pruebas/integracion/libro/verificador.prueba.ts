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

it('detecta una salida que no sale de la cuenta de su tipo de operación', async () => {
  const m = await e.master('MSAL');
  await e.ingresoBancario(m, 1_000n);
  const op = await e.operacion('reembolso_master');
  const peticion = exigir(
    await e.tx((tx) =>
      libro.reembolsoPeticion(tx, {
        operacionId: op,
        masterId: m,
        origen: 'saldo',
        importe: x(1_000n),
      }),
    ),
  );
  const [saldo, comision] = [await cuenta('master', m), await cuenta('comision_master', m)];
  const mover = 'UPDATE movimiento SET cuenta_id = $3 WHERE asiento_id = $1 AND cuenta_id = $2';
  await sinDisparadores(mover, [peticion, saldo, comision]);
  expect(await problemas()).toContainEqual({
    invariante: null,
    descripcion: 'Una salida no sale de la cuenta de su tipo de operación',
    detalle: { asiento: peticion, operacion: 'reembolso_master', origen: 'comision_master' },
  });
  await sinDisparadores(mover, [peticion, comision, saldo]);
});

it('detecta un asiento que mueve dinero entre dos redes', async () => {
  const [m1, m2] = [await e.master('MR1'), await e.master('MR2')];
  const agencia = await e.agencia('AR1', m1);
  await e.ingresoBancario(m1, 1_000n);
  const op = await e.operacion('recarga_agente');
  const recarga = exigir(
    await e.tx((tx) =>
      libro.recargaAgente(tx, { operacionId: op, agenciaId: agencia, importe: x(1_000n) }),
    ),
  );
  const [propia, ajena] = [await cuenta('master', m1), await cuenta('master', m2)];
  const mover = 'UPDATE movimiento SET cuenta_id = $3 WHERE asiento_id = $1 AND cuenta_id = $2';
  await sinDisparadores(mover, [recarga, propia, ajena]);
  expect(await problemas()).toContainEqual({
    invariante: 8,
    descripcion: 'Un asiento mueve dinero entre dos redes distintas',
    detalle: { asiento: recarga, tipo: 'recarga_agente', redes: '2' },
  });
  await sinDisparadores(mover, [recarga, ajena, propia]);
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

it('detecta un cierre que no va a las cuentas ni con los importes de su apertura', async () => {
  const [m1, m2] = [await e.master('MA1'), await e.master('MA2')];
  const [a1, a2] = [await e.agencia('A1', m1), await e.agencia('A2', m2)];
  const [ana, eva] = [await e.cliente('ANA'), await e.cliente('EVA')];
  await e.ingresoBancario(m1, 900_000n);
  await e.recargarAgencia(a1, 800_000n);
  const recarga = await e.operacion('recarga_monedero');
  exigir(
    await e.tx((tx) =>
      libro.recargaMonedero(tx, {
        operacionId: recarga,
        agenciaId: a1,
        clienteId: ana,
        importe: x(200_000n),
        comision: x(0n),
        parteAgente: x(0n),
        iva: x(0n),
      }),
    ),
  );
  const app = await e.operacion('envio_app');
  exigir(
    await e.tx((tx) =>
      libro.envioApp(tx, {
        operacionId: app,
        clienteId: ana,
        importe: x(100_000n),
        comision: x(800n),
      }),
    ),
  );
  const anuladaApp = exigir(
    await e.tx((tx) =>
      libro.anularEnvioApp(tx, {
        operacionId: app,
        iva: x(120n),
        quien: 'central',
        devolverComision: true,
      }),
    ),
  );
  const porAgente = await e.envio(a1, 100_000n, 2_000n, 700n);
  const anulada = exigir(
    await e.tx((tx) =>
      libro.anularEnvioAgencia(tx, {
        operacionId: porAgente,
        iva: x(300n),
        quien: 'agente',
        agenciaId: a1,
      }),
    ),
  );
  const devuelta = exigir(
    await e.tx((tx) => libro.devolverComisionAgencia(tx, { operacionId: porAgente })),
  );
  const pagado = await e.envio(a1, 100_000n, 2_000n, 700n);
  const pago = exigir(
    await e.tx((tx) =>
      libro.pagoEnvioAgencia(tx, {
        operacionId: pagado,
        agenciaPagoId: a2,
        partePaga: x(700n),
        iva: x(300n),
      }),
    ),
  );
  const reembolso = await e.operacion('reembolso_master');
  exigir(
    await e.tx((tx) =>
      libro.reembolsoPeticion(tx, {
        operacionId: reembolso,
        masterId: m1,
        origen: 'saldo',
        importe: x(5_000n),
      }),
    ),
  );
  const aprobado = exigir(await e.tx((tx) => libro.reembolsoAprobacion(tx, reembolso)));
  const transferencia = exigir(await e.tx((tx) => libro.transferenciaDevuelta(tx, reembolso)));

  const AJENO = 'Un cierre mueve la cuenta de alguien ajeno a su apertura';
  const DISTINTO = 'Un cierre no usa el importe y la comisión de su apertura';
  const SALIDA = 'Una salida no se cierra con las cuentas de su petición';
  const casos: [string, string, string, string][] = [
    [AJENO, anuladaApp.asientoId, await cuenta('cliente', ana), await cuenta('cliente', eva)],
    [
      AJENO,
      anuladaApp.devolucionAsientoId ?? '',
      await cuenta('cliente', ana),
      await cuenta('cliente', eva),
    ],
    [AJENO, anulada.asientoId, await cuenta('agente', a1), await cuenta('agente', a2)],
    [
      AJENO,
      devuelta.asientoId,
      await cuenta('comision_agencia', a1),
      await cuenta('comision_agencia', a2),
    ],
    [AJENO, devuelta.asientoId, await cuenta('comision_agencia', a1), await cuenta('master', m2)],
    [
      SALIDA,
      aprobado,
      await cuenta('reembolsos_reservados', m1),
      await cuenta('reembolsos_reservados', m2),
    ],
    [SALIDA, transferencia, await cuenta('master', m1), await cuenta('master', m2)],
  ];
  const senalados = async (descripcion: string) =>
    (await problemas())
      .filter((p) => p.descripcion === descripcion)
      .map((p) => p.detalle['asiento']);
  const mover = 'UPDATE movimiento SET cuenta_id = $3 WHERE asiento_id = $1 AND cuenta_id = $2';
  for (const [descripcion, asiento, buena, mala] of casos) {
    expect(await senalados(descripcion)).toEqual([]);
    await sinDisparadores(mover, [asiento, buena, mala]);
    expect(await senalados(descripcion)).toEqual([asiento]);
    await sinDisparadores(mover, [asiento, mala, buena]);
  }

  // Los importes: un pago de más, y una comisión devuelta de 12.000 en vez de 2.000
  const cambiar =
    'UPDATE movimiento SET importe = importe + $3 WHERE asiento_id = $1 AND cuenta_id = $2';
  for (const [asiento, tipo, cambio] of [
    [pago, 'envios_pendientes', '-1'],
    [pago, 'por_repartir', '-1'],
    [devuelta.asientoId, 'devoluciones_pendientes', '10000'],
  ] as const) {
    const id = await cuenta(tipo);
    await sinDisparadores(cambiar, [asiento, id, cambio]);
    expect(await senalados(DISTINTO)).toEqual([asiento]);
    await sinDisparadores(cambiar, [asiento, id, (-BigInt(cambio)).toString()]);
  }
  expect(await senalados(DISTINTO)).toEqual([]);

  // Una incidencia resuelta contra otra agencia que la de su apertura
  const incidencia = {
    operacionId: pagado,
    incidenciaId: crypto.randomUUID(),
    reclamado: { tipo: 'cobro' },
  } as const;
  exigir(await e.tx((tx) => libro.abrirIncidencia(tx, incidencia)));
  const resuelta = exigir(
    await e.tx((tx) => libro.resolverIncidencia(tx, { ...incidencia, aFavorDe: 'agencia' })),
  );
  const [reserva, ajena] = [
    await cuenta('incidencias_reservadas', a2),
    await cuenta('incidencias_reservadas', a1),
  ];
  await sinDisparadores(mover, [resuelta.asientoId, reserva, ajena]);
  expect(await problemas()).toContainEqual(
    expect.objectContaining({
      invariante: 14,
      detalle: { incidencia: incidencia.incidenciaId },
    }),
  );
  await sinDisparadores(mover, [resuelta.asientoId, ajena, reserva]);

  // Una entrega de más de lo que debía su operación
  const entrega = exigir(
    await e.tx((tx) =>
      libro.entregarDevolucion(tx, {
        operacionId: porAgente,
        devolucionId: crypto.randomUUID(),
        agenciaId: a1,
        importe: x(2_000n),
      }),
    ),
  );
  await sinDisparadores(cambiar, [entrega, await cuenta('devoluciones_pendientes'), '-1']);
  expect(await problemas()).toContainEqual(
    expect.objectContaining({
      invariante: 13,
      detalle: { operacion: porAgente, por_entregar: '-1' },
    }),
  );
});
