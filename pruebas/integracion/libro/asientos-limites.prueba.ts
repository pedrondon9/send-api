import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Resultado } from '../../../src/dominio/resultado.js';
import type { BaseDeDatos, Consultas } from '../../../src/infra/base-de-datos/base-de-datos.js';
import * as libro from '../../../src/modulos/libro/index.js';
import { baseDeDatosDe, baseMigrada, Escenario, exigir, x } from '../../apoyo/libro.js';

// Lo que la revisión con mutaciones de asientos.ts encontró sin probar: a qué cuenta va cada parte,
// en qué orden se toma, los topes exactos y los pasos repetidos.

const NO_VALIDO = { ok: false, motivo: 'estado_no_valido' };
const SIN_SALDO = { ok: false, motivo: 'saldo_insuficiente' };

let contenedor: StartedPostgreSqlContainer;
let base: BaseDeDatos;
let e: Escenario;
/** Una agencia de otra red con mucho saldo, comisión y comisión recogida. */
let fuente: string;
let mFuente: string;
/** Una agencia del master de la empresa. */
let propia: string;

beforeAll(async () => {
  contenedor = await baseMigrada();
  base = baseDeDatosDe(contenedor);
  e = new Escenario(base);
  mFuente = await e.master('MF');
  fuente = await e.agencia('FUENTE', mFuente);
  await e.ingresoBancario(mFuente, 10_000_000n);
  await e.recargarAgencia(fuente, 5_000_000n);
  // Otra red con saldo en cada cuenta: si un asiento la tocara por error, no fallaría por saldo
  await e.envio(fuente, 1_000n, 20_000n, 20_000n);
  await e.recoger(fuente, 10_000n);
  const empresa = await e.empresa();
  propia = await e.agencia('PROPIA', empresa);
  await e.ingresoBancario(empresa, 1_000_000n);
  await e.recargarAgencia(propia, 1_000_000n);
});

afterEach(() => e.comprobarLibro());

afterAll(async () => {
  await base.onApplicationShutdown();
  await contenedor.stop();
});

let contador = 0;
/** Un master y una agencia nuevos, con `saldo` en el agente. */
async function red(saldo = 0n): Promise<{ m: string; a: string; nm: string; na: string }> {
  contador++;
  const [nm, na] = [`M${String(contador)}`, `A${String(contador)}`];
  const m = await e.master(nm);
  const a = await e.agencia(na, m);
  if (saldo > 0n) {
    await e.ingresoBancario(m, saldo);
    await e.recargarAgencia(a, saldo);
  }
  return { m, a, nm, na };
}

type Paso = (tx: Consultas) => Promise<Resultado<unknown, string>>;

/** Ejecuta un paso en su transacción y mide los saldos. */
const medir = (paso: Paso) => e.cambios(() => e.tx(paso));

/** Lo que cambia un paso que tiene que salir bien. */
async function cambiosDe(paso: Paso): Promise<Record<string, bigint>> {
  const { resultado, cambios } = await medir(paso);
  exigir(resultado);
  return cambios;
}

async function clienteCon(saldo: bigint): Promise<{ id: string; cuenta: string }> {
  contador++;
  const nombre = `C${String(contador)}`;
  const id = await e.cliente(nombre);
  const operacionId = await e.operacion('recarga_monedero');
  await cambiosDe((tx) =>
    libro.recargaMonedero(tx, {
      operacionId,
      agenciaId: fuente,
      clienteId: id,
      importe: x(saldo),
      comision: x(0n),
      parteAgente: x(0n),
      iva: x(0n),
    }),
  );
  return { id, cuenta: `cliente:${nombre}` };
}

async function envioApp(clienteId: string, importe: bigint, comision: bigint): Promise<string> {
  const operacionId = await e.operacion('envio_app');
  await cambiosDe((tx) =>
    libro.envioApp(tx, { operacionId, clienteId, importe: x(importe), comision: x(comision) }),
  );
  return operacionId;
}

async function reserva(clienteId: string, importe: bigint, comision: bigint): Promise<string> {
  const operacionId = await e.operacion('retiro_monedero');
  await cambiosDe((tx) =>
    libro.retiroReserva(tx, { operacionId, clienteId, importe: x(importe), comision: x(comision) }),
  );
  return operacionId;
}

/** Aparta para un reembolso lo que sobra en el master: la red queda sin ello. */
async function reembolso(masterId: string, origen: 'saldo' | 'comision', importe: bigint) {
  const operacionId = await e.operacion(
    origen === 'saldo' ? 'reembolso_master' : 'comision_efectivo',
  );
  await cambiosDe((tx) =>
    libro.reembolsoPeticion(tx, { operacionId, masterId, origen, importe: x(importe) }),
  );
  return operacionId;
}

describe('retiro con comisión', () => {
  it('10.000 con C 200: cada parte va a su cuenta, y la comisión a la agencia que paga', async () => {
    const pago = await red();
    const cliente = await clienteCon(30_000n);
    const operacionId = await e.operacion('retiro_monedero');
    const reservado = await cambiosDe((tx) =>
      libro.retiroReserva(tx, {
        operacionId,
        clienteId: cliente.id,
        importe: x(10_000n),
        comision: x(200n),
      }),
    );
    expect(reservado).toEqual({
      [cliente.cuenta]: -10_200n,
      envios_pendientes: 10_000n,
      por_repartir: 200n,
    });
    // g 100, v 30 y Send 70: tres importes distintos, para que no se puedan cambiar entre sí
    const pagado = await cambiosDe((tx) =>
      libro.retiroPago(tx, {
        operacionId,
        agenciaId: pago.a,
        parteAgente: x(100n),
        iva: x(30n),
      }),
    );
    expect(pagado).toEqual({
      envios_pendientes: -10_000n,
      [`agente:${pago.na}`]: 10_000n,
      por_repartir: -200n,
      [`comision_agencia:${pago.na}`]: 100n,
      iva_por_pagar: 30n,
      ingresos_send: 70n,
    });

    const anulado = await reserva(cliente.id, 10_000n, 200n);
    expect(await cambiosDe((tx) => libro.anularRetiro(tx, anulado))).toEqual({
      [cliente.cuenta]: 10_200n,
      envios_pendientes: -10_000n,
      por_repartir: -200n,
    });
  });
});

describe('devolver comisión tomando de las tres cuentas de la red', () => {
  // e 700: quedan 200 por recoger, 300 en la comisión del master y 1.200 en su saldo. La última
  // no se agota: si el orden fuera otro, los importes cambiarían
  async function redConLasTres() {
    const r = await red(12_000n);
    const operacionId = await e.envio(r.a, 10_000n, 2_000n, 700n);
    const despues = async () => {
      await e.recoger(r.a, 500n);
      const aSaldo = await e.operacion('comision_a_saldo');
      await cambiosDe((tx) =>
        libro.comisionASaldo(tx, { operacionId: aSaldo, masterId: r.m, importe: x(200n) }),
      );
      await e.ingresoBancario(r.m, 1_000n);
    };
    return { r, operacionId, despues };
  }
  const TOMADO = {
    deComisionPorRecoger: 200n,
    deComisionRecogidaMaster: 300n,
    deSaldoMaster: 200n,
    poneSend: 1_300n,
    redNoAlcanza: false,
  };
  const deLaRed = (r: { na: string; nm: string }) => ({
    [`comision_agencia:${r.na}`]: -200n,
    [`comision_master:${r.nm}`]: -300n,
    [`master:${r.nm}`]: -200n,
  });

  it('con el envío ya anulado, después de que el master recogiera', async () => {
    const { r, operacionId, despues } = await redConLasTres();
    await cambiosDe((tx) =>
      libro.anularEnvioAgencia(tx, {
        operacionId,
        iva: x(300n),
        quien: 'central',
        devolverComision: false,
      }),
    );
    await despues();
    const { resultado, cambios } = await e.cambios(() =>
      e.tx((tx) => libro.devolverComisionAgencia(tx, { operacionId })),
    );
    expect(exigir(resultado)).toMatchObject(TOMADO);
    expect(cambios).toEqual({
      ...deLaRed(r),
      ingresos_send: -1_300n,
      devoluciones_pendientes: 2_000n,
    });
  });

  it('con el envío pendiente, en la misma anulación', async () => {
    const { r, operacionId, despues } = await redConLasTres();
    await despues();
    const { resultado, cambios } = await e.cambios(() =>
      e.tx((tx) =>
        libro.anularEnvioAgencia(tx, {
          operacionId,
          iva: x(300n),
          quien: 'central',
          devolverComision: true,
        }),
      ),
    );
    expect(exigir(resultado).devolucion).toMatchObject(TOMADO);
    expect(cambios).toEqual({
      ...deLaRed(r),
      envios_pendientes: -10_000n,
      por_repartir: -1_300n,
      iva_por_pagar: 300n,
      ingresos_send: -300n,
      devoluciones_pendientes: 12_000n,
    });
  });
});

describe('incidencias', () => {
  const COBRO: libro.Reclamado = { tipo: 'cobro' };

  /** Un envío de 1.000 pagado en la agencia, que se queda con `queda` de ellos. */
  async function cobroDeMil(r: { a: string }, queda: bigint): Promise<string> {
    const operacionId = await e.envio(fuente, 1_000n, 0n, 0n);
    await cambiosDe((tx) =>
      libro.pagoEnvioAgencia(tx, {
        operacionId,
        agenciaPagoId: r.a,
        partePaga: x(0n),
        iva: x(0n),
      }),
    );
    if (queda < 1_000n) await e.retirarDeAgencia(r.a, 1_000n - queda);
    return operacionId;
  }

  // Lo que el agente no conserva pasa al saldo del master. En cada caso, la última cuenta de la
  // que se toma no se agota, y las siguientes tienen saldo que no se toca
  it.each([
    { hasta: 'comision_agencia', agente: 900n, tomado: [900n, 100n, 0n, 0n] },
    { hasta: 'comision_master', agente: 700n, tomado: [700n, 200n, 100n, 0n] },
    { hasta: 'master', agente: 100n, tomado: [100n, 200n, 300n, 400n] },
  ])('aparta en orden hasta $hasta, y cada cuenta recupera lo suyo', async (caso) => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, {
      agente: 0n,
      comisionAgencia: 200n,
      comisionMaster: 300n,
      master: 0n,
    });
    const operacionId = await cobroDeMil(r, caso.agente);
    const datos = { operacionId, incidenciaId: crypto.randomUUID(), reclamado: COBRO };
    const cuentas = [
      `agente:${r.na}`,
      `comision_agencia:${r.na}`,
      `comision_master:${r.nm}`,
      `master:${r.nm}`,
    ];
    const esperado = (signo: bigint) =>
      Object.fromEntries(
        cuentas.map((c, i) => [c, signo * (caso.tomado[i] ?? 0n)]).filter(([, v]) => v !== 0n),
      ) as Record<string, bigint>;
    expect(await cambiosDe((tx) => libro.abrirIncidencia(tx, datos))).toEqual({
      ...esperado(-1n),
      [`incidencias_reservadas:${r.na}`]: 1_000n,
    });
    expect(
      await cambiosDe((tx) => libro.resolverIncidencia(tx, { ...datos, aFavorDe: 'agencia' })),
    ).toEqual({ ...esperado(1n), [`incidencias_reservadas:${r.na}`]: -1_000n });
  });

  it('al completar descuenta lo ya apartado, e informa de la suma de las dos veces', async () => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, {
      agente: 0n,
      comisionAgencia: 200n,
      comisionMaster: 0n,
      master: 0n,
    });
    const operacionId = await cobroDeMil(r, 100n);
    await reembolso(r.m, 'saldo', 900n);
    const datos = { operacionId, incidenciaId: crypto.randomUUID(), reclamado: COBRO };
    const abierta = await e.tx((tx) => libro.abrirIncidencia(tx, datos));
    expect(exigir(abierta)).toMatchObject({ total: 300n, falta: 700n });

    // Entra más de lo que falta: solo se toman los 700
    await e.ingresoBancario(r.m, 5_000n);
    await e.recargarAgencia(r.a, 300n);
    const { resultado, cambios } = await e.cambios(() =>
      e.tx((tx) => libro.resolverIncidencia(tx, { ...datos, aFavorDe: 'quien_reclama' })),
    );
    expect(exigir(resultado)).toMatchObject({
      completado: { total: 700n, falta: 0n },
      apartado: { agente: 400n, comisionAgencia: 200n, comisionMaster: 0n, master: 400n },
      poneSend: 0n,
    });
    expect(cambios).toEqual({
      [`agente:${r.na}`]: -300n,
      [`master:${r.nm}`]: -400n,
      [`incidencias_reservadas:${r.na}`]: -300n,
      devoluciones_pendientes: 1_000n,
    });
  });

  it('se reclama el cobro de un envío de la app, no el de un retiro', async () => {
    const r = await red();
    const cliente = await clienteCon(20_000n);
    const app = await envioApp(cliente.id, 1_000n, 0n);
    const pago = { partePaga: x(0n), iva: x(0n) };
    await cambiosDe((tx) =>
      libro.pagoEnvioApp(tx, { ...pago, operacionId: app, agenciaPagoId: r.a }),
    );
    const incidenciaId = crypto.randomUUID();
    expect(
      await cambiosDe((tx) =>
        libro.abrirIncidencia(tx, { operacionId: app, incidenciaId, reclamado: COBRO }),
      ),
    ).toEqual({ [`agente:${r.na}`]: -1_000n, [`incidencias_reservadas:${r.na}`]: 1_000n });

    const retiro = await reserva(cliente.id, 1_000n, 0n);
    await cambiosDe((tx) =>
      libro.retiroPago(tx, {
        operacionId: retiro,
        agenciaId: r.a,
        parteAgente: x(0n),
        iva: x(0n),
      }),
    );
    const delRetiro = {
      operacionId: retiro,
      incidenciaId: crypto.randomUUID(),
      reclamado: COBRO,
    };
    const nada = { resultado: NO_VALIDO, cambios: {} };
    expect(await medir((tx) => libro.abrirIncidencia(tx, delRetiro))).toEqual(nada);
    expect(
      await medir((tx) =>
        libro.resolverIncidencia(tx, { ...delRetiro, aFavorDe: 'quien_reclama' }),
      ),
    ).toEqual(nada);
  });
});

describe('transferencia devuelta según el estado del master', () => {
  /** Una red a cero salvo lo ya transferido: 900 de saldo y 600 de comisión. */
  async function conDosTransferencias() {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, {
      agente: 0n,
      comisionAgencia: 0n,
      comisionMaster: 600n,
      master: 900n,
    });
    const saldo = await reembolso(r.m, 'saldo', 900n);
    const comision = await reembolso(r.m, 'comision', 600n);
    for (const op of [saldo, comision]) {
      await cambiosDe((tx) => libro.reembolsoAprobacion(tx, op));
    }
    return { r, saldo, comision };
  }

  it.each(['bloqueada', 'en_liquidacion'])('%s: cada una vuelve a su origen', async (estado) => {
    const { r, saldo, comision } = await conDosTransferencias();
    await e.estadoDelMaster(r.m, estado);
    expect(await cambiosDe((tx) => libro.transferenciaDevuelta(tx, saldo))).toEqual({
      banco_respaldo: -900n,
      [`master:${r.nm}`]: 900n,
    });
    expect(await cambiosDe((tx) => libro.transferenciaDevuelta(tx, comision))).toEqual({
      banco_respaldo: -600n,
      [`comision_master:${r.nm}`]: 600n,
    });
  });

  it('desactivada: las dos van a fondos_por_devolver, también el cobro de comisión', async () => {
    const { r, saldo, comision } = await conDosTransferencias();
    await e.estadoDelMaster(r.m, 'en_liquidacion', 'desactivada');
    for (const [op, importe] of [
      [saldo, 900n],
      [comision, 600n],
    ] as const) {
      expect(await cambiosDe((tx) => libro.transferenciaDevuelta(tx, op))).toEqual({
        banco_respaldo: -importe,
        [`fondos_por_devolver:${r.nm}`]: importe,
      });
    }
  });
});

describe('el reparto no pasa de la comisión', () => {
  interface Cierre {
    readonly nombre: string;
    /** Lo que queda de C por repartir al cerrar. */
    readonly queda: bigint;
    readonly abrir: () => Promise<string>;
    readonly pagar: (op: string, agenciaId: string, parte: bigint, iva: bigint) => Paso;
  }
  const PAGOS: readonly Cierre[] = [
    {
      nombre: 'pago de un envío en agencia',
      queda: 1_300n,
      abrir: () => e.envio(fuente, 10_000n, 2_000n, 700n),
      pagar: (operacionId, agenciaPagoId, parte, iva) => (tx) =>
        libro.pagoEnvioAgencia(tx, {
          operacionId,
          agenciaPagoId,
          partePaga: x(parte),
          iva: x(iva),
        }),
    },
    {
      nombre: 'pago de un envío de la app',
      queda: 800n,
      abrir: async () => envioApp((await clienteCon(10_800n)).id, 10_000n, 800n),
      pagar: (operacionId, agenciaPagoId, parte, iva) => (tx) =>
        libro.pagoEnvioApp(tx, { operacionId, agenciaPagoId, partePaga: x(parte), iva: x(iva) }),
    },
    {
      nombre: 'pago de un retiro',
      queda: 200n,
      abrir: async () => reserva((await clienteCon(10_200n)).id, 10_000n, 200n),
      pagar: (operacionId, agenciaId, parte, iva) => (tx) =>
        libro.retiroPago(tx, { operacionId, agenciaId, parteAgente: x(parte), iva: x(iva) }),
    },
  ];

  it.each(PAGOS)('$nombre: cabe justo, y con 1 XAF de más no', async (c) => {
    const r = await red();
    const op = await c.abrir();
    const nada = { resultado: NO_VALIDO, cambios: {} };
    // Cada parte cabe sola: es la suma con el IVA la que pasa
    expect(await medir(c.pagar(op, r.a, c.queda - 30n, 31n))).toEqual(nada);
    expect(await medir(c.pagar(op, r.a, c.queda + 1n, 0n))).toEqual(nada);
    expect(await medir(c.pagar(op, r.a, 0n, c.queda + 1n))).toEqual(nada);
    expect(await cambiosDe(c.pagar(op, r.a, c.queda - 30n, 30n))).toEqual({
      envios_pendientes: -10_000n,
      [`agente:${r.na}`]: 10_000n,
      por_repartir: -c.queda,
      [`comision_agencia:${r.na}`]: c.queda - 30n,
      iva_por_pagar: 30n,
    });
  });

  it.each(PAGOS)('$nombre: la agencia de la empresa no recibe comisión', async (c) => {
    const op = await c.abrir();
    await expect(e.tx(c.pagar(op, propia, 1n, 30n))).rejects.toThrow(
      'Una agencia del master de la empresa no recibe comisión',
    );
    expect(await cambiosDe(c.pagar(op, propia, 0n, 30n))).toEqual({
      envios_pendientes: -10_000n,
      'agente:PROPIA': 10_000n,
      por_repartir: -c.queda,
      iva_por_pagar: 30n,
      ingresos_send: c.queda - 30n,
    });
  });

  it.each(PAGOS)('$nombre: ni la parte ni el IVA pueden ser negativos', async (c) => {
    const op = await c.abrir();
    // Las dos cuentas tienen saldo: no lo impide la falta de dinero
    for (const [parte, iva] of [
      [-1n, 30n],
      [30n, -1n],
    ] as const) {
      await expect(e.tx(c.pagar(op, fuente, parte, iva))).rejects.toThrow('no puede ser negativo');
    }
    exigir(await e.tx(c.pagar(op, fuente, 30n, 30n)));
  });

  const ANULACIONES: readonly {
    readonly nombre: string;
    readonly queda: bigint;
    readonly abrir: () => Promise<{
      destino: string;
      anular: (iva: bigint) => Paso;
    }>;
  }[] = [
    {
      nombre: 'el agente, un envío en agencia',
      queda: 1_300n,
      abrir: async () => {
        const op = await e.envio(fuente, 10_000n, 2_000n, 700n);
        const quien = { quien: 'agente', agenciaId: fuente } as const;
        return {
          destino: 'agente:FUENTE',
          anular: (iva) => (tx) =>
            libro.anularEnvioAgencia(tx, { operacionId: op, iva: x(iva), ...quien }),
        };
      },
    },
    {
      nombre: 'la central, un envío en agencia',
      queda: 1_300n,
      abrir: async () => {
        const op = await e.envio(fuente, 10_000n, 2_000n, 700n);
        const quien = { quien: 'central', devolverComision: false } as const;
        return {
          destino: 'devoluciones_pendientes',
          anular: (iva) => (tx) =>
            libro.anularEnvioAgencia(tx, { operacionId: op, iva: x(iva), ...quien }),
        };
      },
    },
    {
      nombre: 'el cliente, un envío de la app',
      queda: 800n,
      abrir: async () => {
        const cliente = await clienteCon(10_800n);
        const op = await envioApp(cliente.id, 10_000n, 800n);
        const quien = { quien: 'cliente', clienteId: cliente.id } as const;
        return {
          destino: cliente.cuenta,
          anular: (iva) => (tx) =>
            libro.anularEnvioApp(tx, { operacionId: op, iva: x(iva), ...quien }),
        };
      },
    },
  ];

  it.each(ANULACIONES)('anula $nombre: el IVA cabe justo, ni 1 XAF más ni negativo', async (c) => {
    const { destino, anular } = await c.abrir();
    await expect(e.tx(anular(-1n))).rejects.toThrow('no puede ser negativo');
    expect(await medir(anular(c.queda + 1n))).toEqual({ resultado: NO_VALIDO, cambios: {} });
    expect(await cambiosDe(anular(c.queda))).toEqual({
      envios_pendientes: -10_000n,
      [destino]: 10_000n,
      por_repartir: -c.queda,
      iva_por_pagar: c.queda,
    });
  });

  it('envío en agencia: e llega a C, y con 1 XAF de más no', async () => {
    const r = await red(20_400n);
    const operacionId = await e.operacion('envio_agencia');
    const enviar =
      (parteEnvia: bigint): Paso =>
      (tx) =>
        libro.envioAgencia(tx, {
          operacionId,
          agenciaId: r.a,
          importe: x(10_000n),
          comision: x(200n),
          parteEnvia: x(parteEnvia),
        });
    await expect(e.tx(enviar(201n))).rejects.toThrow('supera la comisión cobrada');
    expect(await cambiosDe(enviar(200n))).toEqual({
      [`agente:${r.na}`]: -10_200n,
      envios_pendientes: 10_000n,
      [`comision_agencia:${r.na}`]: 200n,
    });
  });

  it('recarga de monedero: g más el IVA llegan a C, C no llega a A, y la empresa no recibe g', async () => {
    const r = await red(20_000n);
    const cliente = await clienteCon(1n);
    const operacionId = await e.operacion('recarga_monedero');
    const recargar =
      (agenciaId: string, comision: bigint, parteAgente: bigint, iva: bigint): Paso =>
      (tx) =>
        libro.recargaMonedero(tx, {
          operacionId,
          agenciaId,
          clienteId: cliente.id,
          importe: x(10_000n),
          comision: x(comision),
          parteAgente: x(parteAgente),
          iva: x(iva),
        });
    await expect(e.tx(recargar(r.a, 200n, 170n, 31n))).rejects.toThrow(
      'supera la comisión cobrada',
    );
    await expect(e.tx(recargar(r.a, 10_000n, 100n, 30n))).rejects.toThrow(
      'La comisión no puede llegar al importe',
    );
    await expect(e.tx(recargar(propia, 200n, 1n, 30n))).rejects.toThrow(
      'Una agencia del master de la empresa no recibe comisión',
    );
    expect(await cambiosDe(recargar(r.a, 200n, 170n, 30n))).toEqual({
      [`agente:${r.na}`]: -10_000n,
      [cliente.cuenta]: 9_800n,
      [`comision_agencia:${r.na}`]: 170n,
      iva_por_pagar: 30n,
    });
  });
});

it('retirar ganancias: justo las que hay, y con 1 XAF de más no', async () => {
  // Deja ingresos_send en 1.000 exactos, venga de donde venga
  const falta = 1_000n - (await e.saldo('ingresos_send'));
  if (falta > 0n) {
    const operacionId = await e.operacion('compensacion_reclamacion');
    await cambiosDe((tx) =>
      libro.compensacionReclamacion(tx, {
        operacionId,
        masterId: mFuente,
        origen: { cuenta: 'master' },
        importe: x(falta),
      }),
    );
  }
  const ganancias = await e.saldo('ingresos_send');
  const operacionId = await e.operacion('retirada_ganancias');
  const pedir =
    (importe: bigint): Paso =>
    (tx) =>
      libro.salidaCentralPeticion(tx, {
        operacionId,
        origen: { cuenta: 'ingresos_send' },
        importe: x(importe),
      });
  expect(await medir(pedir(ganancias + 1n))).toEqual({ resultado: SIN_SALDO, cambios: {} });
  expect(await cambiosDe(pedir(ganancias))).toEqual({
    ingresos_send: -ganancias,
    salidas_reservadas: ganancias,
  });
});

it('dos entregas simultáneas se serializan: la segunda espera y ve lo que entregó la primera', async () => {
  const r = await red();
  const anulado = async () => {
    const operacionId = await e.envio(fuente, 10_000n, 0n, 0n);
    await cambiosDe((tx) =>
      libro.anularEnvioAgencia(tx, {
        operacionId,
        iva: x(0n),
        quien: 'central',
        devolverComision: false,
      }),
    );
    return operacionId;
  };
  const operacionId = await anulado();
  // Otra devolución por entregar: la cuenta tiene saldo de sobra y no es él quien lo impide
  await anulado();
  const entregar: Paso = (tx) =>
    libro.entregarDevolucion(tx, {
      operacionId,
      devolucionId: crypto.randomUUID(),
      agenciaId: r.a,
      importe: x(6_000n),
    });
  let segunda: Promise<Resultado<unknown, string>> | undefined;
  const { cambios } = await e.cambios(async () => {
    await e.tx(async (tx) => {
      exigir(await entregar(tx));
      // La primera sigue sin confirmar mientras la segunda llega a esperar
      let terminada = false as boolean;
      segunda = e.tx(entregar).finally(() => {
        terminada = true;
      });
      segunda.catch(() => undefined);
      let espera = false;
      while (!espera && !terminada) {
        const { rows } = await base.consultas.execute(
          sql`SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        espera = rows.length > 0;
      }
      expect({ espera, terminada }).toEqual({ espera: true, terminada: false });
    });
    expect(await segunda).toEqual(NO_VALIDO);
  });
  expect(cambios).toEqual({ devoluciones_pendientes: -6_000n, [`agente:${r.na}`]: 6_000n });
});

describe('repetir un cierre responde estado_no_valido, no un error de la base', () => {
  async function dosVeces(paso: Paso): Promise<void> {
    exigir(await e.tx(paso));
    expect(await medir(paso)).toEqual({ resultado: NO_VALIDO, cambios: {} });
  }

  it('anular un envío de la app', async () => {
    const cliente = await clienteCon(10_800n);
    const operacionId = await envioApp(cliente.id, 10_000n, 800n);
    await dosVeces((tx) =>
      libro.anularEnvioApp(tx, {
        operacionId,
        iva: x(120n),
        quien: 'cliente',
        clienteId: cliente.id,
      }),
    );
  });

  it('aprobar un reembolso', async () => {
    const r = await red();
    await e.ingresoBancario(r.m, 1_000n);
    // Otro reembolso apartado: repetir la aprobación no fallaría por saldo
    const op = await reembolso(r.m, 'saldo', 500n);
    await reembolso(r.m, 'saldo', 500n);
    await dosVeces((tx) => libro.reembolsoAprobacion(tx, op));
  });

  it('transferir una salida de la central', async () => {
    const aportacion = await e.operacion('aportacion_capital');
    await cambiosDe((tx) =>
      libro.aportacionCapital(tx, { operacionId: aportacion, importe: x(1_000n) }),
    );
    const pedir = async () => {
      const operacionId = await e.operacion('devolucion_capital');
      await cambiosDe((tx) =>
        libro.salidaCentralPeticion(tx, {
          operacionId,
          origen: { cuenta: 'tesoreria_central' },
          importe: x(500n),
        }),
      );
      return operacionId;
    };
    const op = await pedir();
    // Otra salida reservada: repetir la transferencia no fallaría por saldo
    await pedir();
    await dosVeces((tx) => libro.salidaCentralTransferencia(tx, op));
  });
});
