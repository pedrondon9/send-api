import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { BaseDeDatos } from '../../../src/infra/base-de-datos/base-de-datos.js';
import * as libro from '../../../src/modulos/libro/index.js';
import { baseDeDatosDe, baseMigrada, Escenario, exigir, x } from '../../apoyo/libro.js';

// Cada asiento de la tabla de docs/04, con los números de docs/04 y de docs/revision-inicial.md.
// Tarifa inicial: envío de 100.000 en agencia, C 2.000, e 700, p 700, v 300.

let contenedor: StartedPostgreSqlContainer;
let base: BaseDeDatos;
let e: Escenario;
/** Una agencia de otra red con mucho saldo, para preparar comisiones. */
let fuente: string;

beforeAll(async () => {
  contenedor = await baseMigrada();
  base = baseDeDatosDe(contenedor);
  e = new Escenario(base);
  const mf = await e.master('MF');
  fuente = await e.agencia('FUENTE', mf);
  await e.ingresoBancario(mf, 10_000_000n);
  await e.recargarAgencia(fuente, 9_000_000n);
});

afterEach(() => e.comprobarLibro());

afterAll(async () => {
  await base.onApplicationShutdown();
  await contenedor.stop();
});

/** Deja ingresos_send en al menos `minimo`, compensando desde una red con saldo. */
async function subirGanancias(minimo: bigint): Promise<void> {
  const actual = await e.saldo('ingresos_send');
  if (actual >= minimo) return;
  const m = await e.master(`G${crypto.randomUUID()}`);
  await e.ingresoBancario(m, minimo - actual);
  const op = await e.operacion('compensacion_reclamacion');
  exigir(
    await e.tx((tx) =>
      libro.compensacionReclamacion(tx, {
        operacionId: op,
        masterId: m,
        origen: { cuenta: 'master' },
        importe: x(minimo - actual),
      }),
    ),
  );
}

let contador = 0;
/** Un master y una agencia nuevos, con `saldo` en el agente. */
async function red(saldo = 0n): Promise<{ m: string; a: string; nm: string; na: string }> {
  contador++;
  const nm = `M${String(contador)}`;
  const na = `A${String(contador)}`;
  const m = await e.master(nm);
  const a = await e.agencia(na, m);
  if (saldo > 0n) {
    await e.ingresoBancario(m, saldo);
    await e.recargarAgencia(a, saldo);
  }
  return { m, a, nm, na };
}

describe('envíos', () => {
  it('envío en agencia y su pago, con los dos masters capital_propio', async () => {
    const origen = await red(102_000n);
    const pago = await red();
    const op = await e.operacion('envio_agencia');
    const envio = await e.cambios(() =>
      e.tx((tx) =>
        libro.envioAgencia(tx, {
          operacionId: op,
          agenciaId: origen.a,
          importe: x(100_000n),
          comision: x(2_000n),
          parteEnvia: x(700n),
        }),
      ),
    );
    exigir(envio.resultado);
    expect(envio.cambios).toEqual({
      [`agente:${origen.na}`]: -102_000n,
      envios_pendientes: 100_000n,
      [`comision_agencia:${origen.na}`]: 700n,
      por_repartir: 1_300n,
    });

    const pagado = await e.cambios(() =>
      e.tx((tx) =>
        libro.pagoEnvioAgencia(tx, {
          operacionId: op,
          agenciaPagoId: pago.a,
          partePaga: x(700n),
          iva: x(300n),
        }),
      ),
    );
    exigir(pagado.resultado);
    expect(pagado.cambios).toEqual({
      envios_pendientes: -100_000n,
      [`agente:${pago.na}`]: 100_000n,
      por_repartir: -1_300n,
      [`comision_agencia:${pago.na}`]: 700n,
      iva_por_pagar: 300n,
      ingresos_send: 300n,
    });
  });

  it('sin saldo en el agente, el envío no escribe nada', async () => {
    const origen = await red(1_000n);
    const op = await e.operacion('envio_agencia');
    const antes = await e.asientos();
    const { resultado, cambios } = await e.cambios(() =>
      e.tx((tx) =>
        libro.envioAgencia(tx, {
          operacionId: op,
          agenciaId: origen.a,
          importe: x(100_000n),
          comision: x(2_000n),
          parteEnvia: x(700n),
        }),
      ),
    );
    expect(resultado).toEqual({ ok: false, motivo: 'saldo_insuficiente' });
    expect(cambios).toEqual({});
    expect(await e.asientos()).toBe(antes);
  });

  it('F26: lo abonado nunca supera la comisión, ni una agencia de la empresa recibe comisión', async () => {
    const origen = await red(102_000n);
    const op = await e.envio(origen.a, 100_000n, 2_000n, 700n);
    const pago = await red();
    expect(
      await e.tx((tx) =>
        libro.pagoEnvioAgencia(tx, {
          operacionId: op,
          agenciaPagoId: pago.a,
          partePaga: x(1_100n),
          iva: x(300n),
        }),
      ),
    ).toEqual({ ok: false, motivo: 'estado_no_valido' });

    const empresa = await e.empresa();
    const propia = await e.agencia('PROPIA', empresa);
    await e.ingresoBancario(empresa, 102_000n);
    await e.recargarAgencia(propia, 102_000n);
    const opPropia = await e.operacion('envio_agencia');
    await expect(
      e.tx((tx) =>
        libro.envioAgencia(tx, {
          operacionId: opPropia,
          agenciaId: propia,
          importe: x(100_000n),
          comision: x(2_000n),
          parteEnvia: x(700n),
        }),
      ),
    ).rejects.toThrow(libro.ErrorDelLibro);
    // Con e = 0, lo que falta va a Send al pagar
    exigir(
      await e.tx((tx) =>
        libro.envioAgencia(tx, {
          operacionId: opPropia,
          agenciaId: propia,
          importe: x(100_000n),
          comision: x(2_000n),
          parteEnvia: x(0n),
        }),
      ),
    );
    const pagado = await e.cambios(() =>
      e.tx((tx) =>
        libro.pagoEnvioAgencia(tx, {
          operacionId: opPropia,
          agenciaPagoId: propia,
          partePaga: x(0n),
          iva: x(300n),
        }),
      ),
    );
    expect(pagado.cambios).toEqual({
      envios_pendientes: -100_000n,
      [`agente:PROPIA`]: 100_000n,
      por_repartir: -2_000n,
      iva_por_pagar: 300n,
      ingresos_send: 1_700n,
    });
  });

  it('envío desde la app y su pago: C 800, paga 400, IVA 120, Send 280', async () => {
    const cliente = await e.cliente('C1');
    const recarga = await red(200_000n);
    const opRecarga = await e.operacion('recarga_monedero');
    exigir(
      await e.tx((tx) =>
        libro.recargaMonedero(tx, {
          operacionId: opRecarga,
          agenciaId: recarga.a,
          clienteId: cliente,
          importe: x(150_000n),
          comision: x(0n),
          parteAgente: x(0n),
          iva: x(0n),
        }),
      ),
    );
    const op = await e.operacion('envio_app');
    const envio = await e.cambios(() =>
      e.tx((tx) =>
        libro.envioApp(tx, {
          operacionId: op,
          clienteId: cliente,
          importe: x(100_000n),
          comision: x(800n),
        }),
      ),
    );
    expect(envio.cambios).toEqual({
      'cliente:C1': -100_800n,
      envios_pendientes: 100_000n,
      por_repartir: 800n,
    });
    const pago = await red();
    const pagado = await e.cambios(() =>
      e.tx((tx) =>
        libro.pagoEnvioApp(tx, {
          operacionId: op,
          agenciaPagoId: pago.a,
          partePaga: x(400n),
          iva: x(120n),
        }),
      ),
    );
    expect(pagado.cambios).toEqual({
      envios_pendientes: -100_000n,
      [`agente:${pago.na}`]: 100_000n,
      por_repartir: -800n,
      [`comision_agencia:${pago.na}`]: 400n,
      iva_por_pagar: 120n,
      ingresos_send: 280n,
    });
  });
});

describe('monedero', () => {
  it('recarga de 20.000 con un 2 % al cliente y un 50 % al agente, y al 0 %', async () => {
    const r = await red(40_000n);
    const cliente = await e.cliente('C2');
    const op = await e.operacion('recarga_monedero');
    const con = await e.cambios(() =>
      e.tx((tx) =>
        libro.recargaMonedero(tx, {
          operacionId: op,
          agenciaId: r.a,
          clienteId: cliente,
          importe: x(20_000n),
          comision: x(400n),
          parteAgente: x(200n),
          iva: x(60n),
        }),
      ),
    );
    expect(con.cambios).toEqual({
      [`agente:${r.na}`]: -20_000n,
      'cliente:C2': 19_600n,
      [`comision_agencia:${r.na}`]: 200n,
      iva_por_pagar: 60n,
      ingresos_send: 140n,
    });
    const op0 = await e.operacion('recarga_monedero');
    const sin = await e.cambios(() =>
      e.tx((tx) =>
        libro.recargaMonedero(tx, {
          operacionId: op0,
          agenciaId: r.a,
          clienteId: cliente,
          importe: x(20_000n),
          comision: x(0n),
          parteAgente: x(0n),
          iva: x(0n),
        }),
      ),
    );
    expect(sin.cambios).toEqual({ [`agente:${r.na}`]: -20_000n, 'cliente:C2': 20_000n });
  });

  it('retiro de 10.000 al 0 %: reserva, pago, y anular otro con su inverso, una sola vez', async () => {
    const r = await red(50_000n);
    const cliente = await e.cliente('C3');
    const opRecarga = await e.operacion('recarga_monedero');
    exigir(
      await e.tx((tx) =>
        libro.recargaMonedero(tx, {
          operacionId: opRecarga,
          agenciaId: r.a,
          clienteId: cliente,
          importe: x(30_000n),
          comision: x(0n),
          parteAgente: x(0n),
          iva: x(0n),
        }),
      ),
    );
    const reservar = async () => {
      const op = await e.operacion('retiro_monedero');
      const reserva = await e.cambios(() =>
        e.tx((tx) =>
          libro.retiroReserva(tx, {
            operacionId: op,
            clienteId: cliente,
            importe: x(10_000n),
            comision: x(0n),
          }),
        ),
      );
      expect(reserva.cambios).toEqual({ 'cliente:C3': -10_000n, envios_pendientes: 10_000n });
      return op;
    };
    const pagar = (op: string) =>
      e.tx((tx) =>
        libro.retiroPago(tx, {
          operacionId: op,
          agenciaId: r.a,
          parteAgente: x(0n),
          iva: x(0n),
        }),
      );

    const pagado = await reservar();
    const pago = await e.cambios(() => pagar(pagado));
    expect(pago.cambios).toEqual({ envios_pendientes: -10_000n, [`agente:${r.na}`]: 10_000n });
    expect(await e.tx((tx) => libro.anularRetiro(tx, pagado))).toEqual({
      ok: false,
      motivo: 'estado_no_valido',
    });

    const anulado = await reservar();
    const anulacion = await e.cambios(() => e.tx((tx) => libro.anularRetiro(tx, anulado)));
    exigir(anulacion.resultado);
    expect(anulacion.cambios).toEqual({ 'cliente:C3': 10_000n, envios_pendientes: -10_000n });
    expect(await e.tx((tx) => libro.anularRetiro(tx, anulado))).toEqual({
      ok: false,
      motivo: 'estado_no_valido',
    });
    expect(await pagar(anulado)).toEqual({ ok: false, motivo: 'estado_no_valido' });
  });
});

describe('anulación y devolver comisión', () => {
  const anular = (
    op: string,
    d: { quien: 'agente'; agenciaId: string } | { quien: 'central'; devolverComision: boolean },
  ) => e.tx((tx) => libro.anularEnvioAgencia(tx, { operacionId: op, iva: x(300n), ...d }));

  it('anula el agente: el importe vuelve a su saldo y comision_agencia conserva los 700', async () => {
    const r = await red(102_000n);
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);
    const { resultado, cambios } = await e.cambios(() =>
      anular(op, { quien: 'agente', agenciaId: r.a }),
    );
    expect(exigir(resultado).devolucion).toBeNull();
    expect(cambios).toEqual({
      envios_pendientes: -100_000n,
      [`agente:${r.na}`]: 100_000n,
      por_repartir: -1_300n,
      iva_por_pagar: 300n,
      ingresos_send: 1_000n,
    });
    expect(await e.saldo(`comision_agencia:${r.na}`)).toBe(700n);
    // Una sola anulación, y ya no se paga
    expect(await anular(op, { quien: 'central', devolverComision: false })).toEqual({
      ok: false,
      motivo: 'estado_no_valido',
    });
  });

  it('anula la central: el importe espera en devoluciones_pendientes y solo llega a quien entrega', async () => {
    const r = await red(102_000n);
    const entrega = await red();
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);
    const anulada = await e.cambios(() =>
      anular(op, { quien: 'central', devolverComision: false }),
    );
    expect(anulada.cambios).toEqual({
      envios_pendientes: -100_000n,
      devoluciones_pendientes: 100_000n,
      por_repartir: -1_300n,
      iva_por_pagar: 300n,
      ingresos_send: 1_000n,
    });
    const entregada = await e.cambios(() =>
      e.tx((tx) =>
        libro.entregarDevolucion(tx, {
          operacionId: op,
          devolucionId: crypto.randomUUID(),
          agenciaId: entrega.a,
          importe: x(100_000n),
        }),
      ),
    );
    expect(entregada.cambios).toEqual({
      devoluciones_pendientes: -100_000n,
      [`agente:${entrega.na}`]: 100_000n,
    });
  });

  it('anular después de recoger y cobrar su comisión: cuadra y no falla', async () => {
    const r = await red(102_000n);
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);
    await e.recoger(r.a, 700n);
    const opSaldo = await e.operacion('comision_a_saldo');
    exigir(
      await e.tx((tx) =>
        libro.comisionASaldo(tx, { operacionId: opSaldo, masterId: r.m, importe: x(700n) }),
      ),
    );
    const opReembolso = await e.operacion('reembolso_master');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: opReembolso,
          masterId: r.m,
          origen: 'saldo',
          importe: x(700n),
        }),
      ),
    );
    exigir(await e.tx((tx) => libro.reembolsoAprobacion(tx, opReembolso)));
    const { cambios } = await e.cambios(() =>
      anular(op, { quien: 'central', devolverComision: false }),
    );
    expect(cambios).toEqual({
      envios_pendientes: -100_000n,
      devoluciones_pendientes: 100_000n,
      por_repartir: -1_300n,
      iva_por_pagar: 300n,
      ingresos_send: 1_000n,
    });
  });

  it.each([
    {
      caso: 'de una cuenta',
      red: { agente: 102_000n, comisionAgencia: 0n, comisionMaster: 0n, master: 0n },
      antes: (): Promise<void> => Promise.resolve(),
      toma: { ca: 700n, cm: 0n, ms: 0n, send: 1_300n, noAlcanza: false },
    },
    {
      caso: 'de dos cuentas',
      red: { agente: 102_000n, comisionAgencia: 0n, comisionMaster: 0n, master: 0n },
      antes: (a: string) => e.recoger(a, 500n),
      toma: { ca: 200n, cm: 500n, ms: 0n, send: 1_300n, noAlcanza: false },
    },
    {
      caso: 'de las tres cuentas',
      red: { agente: 102_000n, comisionAgencia: 0n, comisionMaster: 0n, master: 300n },
      antes: (a: string) => e.recoger(a, 700n),
      toma: { ca: 0n, cm: 700n, ms: 0n, send: 1_300n, noAlcanza: false },
    },
    {
      caso: 'sin saldo suficiente: Send pone lo que falta',
      red: { agente: 102_000n, comisionAgencia: 0n, comisionMaster: 0n, master: 0n },
      antes: async (a: string) => {
        await e.recoger(a, 700n);
      },
      toma: { ca: 0n, cm: 200n, ms: 0n, send: 1_800n, noAlcanza: true },
      reservar: 500n,
    },
  ])('devolver comisión con el envío pendiente, $caso', async (caso) => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, caso.red);
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);
    await caso.antes(r.a);
    if (caso.reservar !== undefined) {
      // Lo apartado para un cobro de comisión no se toca
      const cobro = await e.operacion('comision_efectivo');
      exigir(
        await e.tx((tx) =>
          libro.reembolsoPeticion(tx, {
            operacionId: cobro,
            masterId: r.m,
            origen: 'comision',
            importe: x(caso.reservar),
          }),
        ),
      );
    }
    if (caso.caso === 'de las tres cuentas') {
      // Deja 100 en la comisión del master y 600 más en su saldo
      const opSaldo = await e.operacion('comision_a_saldo');
      exigir(
        await e.tx((tx) =>
          libro.comisionASaldo(tx, { operacionId: opSaldo, masterId: r.m, importe: x(600n) }),
        ),
      );
      caso.toma = { ca: 0n, cm: 100n, ms: 600n, send: 1_300n, noAlcanza: false };
    }
    const { resultado, cambios } = await e.cambios(() =>
      anular(op, { quien: 'central', devolverComision: true }),
    );
    const { devolucion } = exigir(resultado);
    expect(devolucion).toMatchObject({
      deComisionPorRecoger: caso.toma.ca,
      deComisionRecogidaMaster: caso.toma.cm,
      deSaldoMaster: caso.toma.ms,
      poneSend: caso.toma.send,
      redNoAlcanza: caso.toma.noAlcanza,
    });
    // Las dos partes forman una sola devolución de A + C
    expect(cambios).toMatchObject({
      envios_pendientes: -100_000n,
      devoluciones_pendientes: 102_000n,
      por_repartir: -1_300n,
      iva_por_pagar: 300n,
      ingresos_send: 1_000n - caso.toma.send,
    });
    expect(cambios[`reembolsos_reservados:${r.nm}`]).toBeUndefined();
  });

  it('devolver comisión de un envío ya anulado crea una devolución de C, una sola vez', async () => {
    const r = await red(102_000n);
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);
    exigir(await anular(op, { quien: 'agente', agenciaId: r.a }));
    const devolver = () => e.tx((tx) => libro.devolverComisionAgencia(tx, { operacionId: op }));
    const { cambios } = await e.cambios(devolver);
    expect(cambios).toEqual({
      [`comision_agencia:${r.na}`]: -700n,
      ingresos_send: -1_300n,
      devoluciones_pendientes: 2_000n,
    });
    expect(await devolver()).toEqual({ ok: false, motivo: 'estado_no_valido' });
  });

  it('devolver la comisión de un envío no anulado, pendiente o pagado, da estado_no_valido', async () => {
    const r = await red(204_000n);
    const cliente = await e.cliente('SINANULAR');
    const recarga = await e.operacion('recarga_monedero');
    exigir(
      await e.tx((tx) =>
        libro.recargaMonedero(tx, {
          operacionId: recarga,
          agenciaId: r.a,
          clienteId: cliente,
          importe: x(100_800n),
          comision: x(0n),
          parteAgente: x(0n),
          iva: x(0n),
        }),
      ),
    );
    const enAgencia = await e.envio(r.a, 100_000n, 2_000n, 700n);
    const app = await e.operacion('envio_app');
    exigir(
      await e.tx((tx) =>
        libro.envioApp(tx, {
          operacionId: app,
          clienteId: cliente,
          importe: x(100_000n),
          comision: x(800n),
        }),
      ),
    );
    const devolver = [
      () => e.tx((tx) => libro.devolverComisionAgencia(tx, { operacionId: enAgencia })),
      () => e.tx((tx) => libro.devolverComisionApp(tx, { operacionId: app })),
    ];
    const nada = { resultado: { ok: false, motivo: 'estado_no_valido' }, cambios: {} };
    for (const d of devolver) expect(await e.cambios<unknown>(d)).toEqual(nada);
    const pago = { agenciaPagoId: r.a, partePaga: x(400n), iva: x(120n) };
    exigir(await e.tx((tx) => libro.pagoEnvioAgencia(tx, { ...pago, operacionId: enAgencia })));
    exigir(await e.tx((tx) => libro.pagoEnvioApp(tx, { ...pago, operacionId: app })));
    for (const d of devolver) expect(await e.cambios<unknown>(d)).toEqual(nada);
  });

  it('comisión 0: anular con «devolver comisión» devuelve el importe y no mueve comisión', async () => {
    const r = await red(200_000n);
    const cliente = await e.cliente('GRATIS');
    const recarga = await e.operacion('recarga_monedero');
    exigir(
      await e.tx((tx) =>
        libro.recargaMonedero(tx, {
          operacionId: recarga,
          agenciaId: r.a,
          clienteId: cliente,
          importe: x(100_000n),
          comision: x(0n),
          parteAgente: x(0n),
          iva: x(0n),
        }),
      ),
    );
    const enAgencia = await e.envio(r.a, 100_000n, 0n, 0n);
    const app = await e.operacion('envio_app');
    exigir(
      await e.tx((tx) =>
        libro.envioApp(tx, {
          operacionId: app,
          clienteId: cliente,
          importe: x(100_000n),
          comision: x(0n),
        }),
      ),
    );
    const central = { iva: x(0n), quien: 'central', devolverComision: true } as const;
    const deAgencia = await e.cambios(() =>
      e.tx((tx) => libro.anularEnvioAgencia(tx, { ...central, operacionId: enAgencia })),
    );
    expect(exigir(deAgencia.resultado).devolucion).toBeNull();
    expect(deAgencia.cambios).toEqual({
      envios_pendientes: -100_000n,
      devoluciones_pendientes: 100_000n,
    });
    const deApp = await e.cambios(() =>
      e.tx((tx) => libro.anularEnvioApp(tx, { ...central, operacionId: app })),
    );
    expect(exigir(deApp.resultado).devolucionAsientoId).toBeNull();
    expect(deApp.cambios).toEqual({ envios_pendientes: -100_000n, 'cliente:GRATIS': 100_000n });
    // Pedirla después tampoco: no hay nada que devolver
    const nada = { ok: false, motivo: 'estado_no_valido' };
    expect(
      await e.tx((tx) => libro.devolverComisionAgencia(tx, { operacionId: enAgencia })),
    ).toEqual(nada);
    expect(await e.tx((tx) => libro.devolverComisionApp(tx, { operacionId: app }))).toEqual(nada);
  });

  it('anular un envío de la app, con y sin devolver la comisión', async () => {
    const cliente = await e.cliente('C4');
    const r = await red(300_000n);
    const opRecarga = await e.operacion('recarga_monedero');
    exigir(
      await e.tx((tx) =>
        libro.recargaMonedero(tx, {
          operacionId: opRecarga,
          agenciaId: r.a,
          clienteId: cliente,
          importe: x(250_000n),
          comision: x(0n),
          parteAgente: x(0n),
          iva: x(0n),
        }),
      ),
    );
    const enviar = async () => {
      const op = await e.operacion('envio_app');
      exigir(
        await e.tx((tx) =>
          libro.envioApp(tx, {
            operacionId: op,
            clienteId: cliente,
            importe: x(100_000n),
            comision: x(800n),
          }),
        ),
      );
      return op;
    };
    const anularApp = (op: string, devolverComision: boolean) =>
      e.tx((tx) =>
        libro.anularEnvioApp(tx, {
          operacionId: op,
          iva: x(120n),
          quien: 'central',
          devolverComision,
        }),
      );
    const sin = await e.cambios(async () => anularApp(await enviar(), false));
    expect(sin.cambios).toEqual({
      'cliente:C4': -800n,
      iva_por_pagar: 120n,
      ingresos_send: 680n,
    });
    const op = await enviar();
    const con = await e.cambios(() => anularApp(op, true));
    expect(con.cambios).toEqual({
      'cliente:C4': 100_800n,
      envios_pendientes: -100_000n,
      por_repartir: -800n,
      iva_por_pagar: 120n,
      ingresos_send: -120n,
    });
    expect(await e.tx((tx) => libro.devolverComisionApp(tx, { operacionId: op }))).toEqual({
      ok: false,
      motivo: 'estado_no_valido',
    });
  });
});

// Los casos de la revisión de la fase 04. Los datos llevan también lo que antes decidía quien
// llama (cliente, agencia, C y e): con un valor equivocado, el dinero no puede acabar en otro sitio
describe('un cierre solo mueve las cuentas de su apertura', () => {
  const NO_VALIDO = { ok: false, motivo: 'estado_no_valido' };

  async function clienteCon(nombre: string, saldo: bigint): Promise<string> {
    const r = await red(saldo);
    const cliente = await e.cliente(nombre);
    const op = await e.operacion('recarga_monedero');
    exigir(
      await e.tx((tx) =>
        libro.recargaMonedero(tx, {
          operacionId: op,
          agenciaId: r.a,
          clienteId: cliente,
          importe: x(saldo),
          comision: x(0n),
          parteAgente: x(0n),
          iva: x(0n),
        }),
      ),
    );
    return cliente;
  }

  it('Ana y Eva: anular y devolver la comisión de un envío de Ana nunca paga a Eva', async () => {
    const ana = await clienteCon('ANA', 300_000n);
    const eva = await e.cliente('EVA');
    const enviar = async () => {
      const op = await e.operacion('envio_app');
      exigir(
        await e.tx((tx) =>
          libro.envioApp(tx, {
            operacionId: op,
            clienteId: ana,
            importe: x(100_000n),
            comision: x(800n),
          }),
        ),
      );
      return op;
    };
    const equivocado = {
      clienteId: eva,
      importe: x(100_000n),
      comision: x(800n),
      iva: x(120n),
      devolverComision: false,
    };
    const op = await enviar();
    // Eva no anula lo de Ana
    const deEva = { ...equivocado, operacionId: op, quien: 'cliente' as const };
    const ajena = await e.cambios(() => e.tx((tx) => libro.anularEnvioApp(tx, deEva)));
    expect(ajena).toEqual({ resultado: NO_VALIDO, cambios: {} });
    // La central sí, y el dinero va a Ana diga lo que diga quien llama
    const central = { ...equivocado, operacionId: op, quien: 'central' as const };
    const anulada = await e.cambios(() => e.tx((tx) => libro.anularEnvioApp(tx, central)));
    expect(anulada.cambios).toEqual({
      'cliente:ANA': 100_000n,
      envios_pendientes: -100_000n,
      por_repartir: -800n,
      iva_por_pagar: 120n,
      ingresos_send: 680n,
    });
    const devuelta = await e.cambios(() =>
      e.tx((tx) => libro.devolverComisionApp(tx, { ...equivocado, operacionId: op })),
    );
    expect(devuelta.cambios).toEqual({ 'cliente:ANA': 800n, ingresos_send: -800n });
    // Y Ana anula lo suyo
    const deAna = {
      operacionId: await enviar(),
      iva: x(120n),
      quien: 'cliente',
      clienteId: ana,
    } as const;
    const suya = await e.cambios(() => e.tx((tx) => libro.anularEnvioApp(tx, deAna)));
    expect(suya.cambios['cliente:ANA']).toBe(100_000n);
  });

  it('A1 y A2: el agente de A2 no anula un envío de A1, ni recibe su importe', async () => {
    const [a1, a2] = [await red(102_000n), await red()];
    const op = await e.envio(a1.a, 100_000n, 2_000n, 700n);
    const datos = {
      operacionId: op,
      agenciaOrigenId: a2.a,
      agenciaId: a2.a,
      importe: x(100_000n),
      comision: x(2_000n),
      parteEnvia: x(700n),
      iva: x(300n),
      quien: 'agente' as const,
    };
    const ajena = await e.cambios(() => e.tx((tx) => libro.anularEnvioAgencia(tx, datos)));
    expect(ajena).toEqual({ resultado: NO_VALIDO, cambios: {} });
    const propia = { ...datos, agenciaId: a1.a };
    const suya = await e.cambios(() => e.tx((tx) => libro.anularEnvioAgencia(tx, propia)));
    expect(suya.cambios[`agente:${a1.na}`]).toBe(100_000n);
    expect(suya.cambios[`agente:${a2.na}`]).toBeUndefined();
  });

  it('C 12.000 y e 10.700: se devuelven los 2.000 cobrados, y la red pone sus 700', async () => {
    const r = await red(102_000n);
    await e.ingresoBancario(r.m, 50_000n);
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);
    exigir(
      await e.tx((tx) =>
        libro.anularEnvioAgencia(tx, {
          operacionId: op,
          iva: x(300n),
          quien: 'central',
          devolverComision: false,
        }),
      ),
    );
    const inflado = {
      operacionId: op,
      agenciaOrigenId: r.a,
      comision: x(12_000n),
      parteEnvia: x(10_700n),
    };
    const { cambios } = await e.cambios(() =>
      e.tx((tx) => libro.devolverComisionAgencia(tx, inflado)),
    );
    expect(cambios).toEqual({
      [`comision_agencia:${r.na}`]: -700n,
      ingresos_send: -1_300n,
      devoluciones_pendientes: 2_000n,
    });
  });

  it('una entrega no pasa de lo que su operación debe devolver, ni se repite', async () => {
    const r = await red(204_000n);
    const [una, otra] = [
      await e.envio(r.a, 100_000n, 2_000n, 700n),
      await e.envio(r.a, 100_000n, 2_000n, 700n),
    ];
    for (const op of [una, otra]) {
      exigir(
        await e.tx((tx) =>
          libro.anularEnvioAgencia(tx, {
            operacionId: op,
            iva: x(300n),
            quien: 'central',
            devolverComision: op === otra,
          }),
        ),
      );
    }
    const devolucionId = crypto.randomUUID();
    const entregar = (importe: bigint, id = devolucionId) =>
      e.tx((tx) =>
        libro.entregarDevolucion(tx, {
          operacionId: una,
          devolucionId: id,
          agenciaId: r.a,
          importe: x(importe),
        }),
      );
    expect(await entregar(100_001n)).toEqual(NO_VALIDO);
    exigir(await entregar(60_000n));
    expect(await entregar(40_000n)).toEqual(NO_VALIDO);
    // Dos a la vez por lo que queda: solo cabe una
    const dos = await Promise.all([
      entregar(40_000n, crypto.randomUUID()),
      entregar(40_000n, crypto.randomUUID()),
    ]);
    expect(dos.filter((d) => d.ok)).toHaveLength(1);
    expect(dos.filter((d) => !d.ok)).toEqual([NO_VALIDO]);
  });

  it('repetir el pago de un envío o de un retiro responde estado_no_valido', async () => {
    const r = await red(102_000n);
    const enAgencia = await e.envio(r.a, 100_000n, 2_000n, 700n);
    const cliente = await clienteCon('REP', 200_000n);
    const app = await e.operacion('envio_app');
    const retiro = await e.operacion('retiro_monedero');
    exigir(
      await e.tx((tx) =>
        libro.envioApp(tx, {
          operacionId: app,
          clienteId: cliente,
          importe: x(100_000n),
          comision: x(800n),
        }),
      ),
    );
    exigir(
      await e.tx((tx) =>
        libro.retiroReserva(tx, {
          operacionId: retiro,
          clienteId: cliente,
          importe: x(5_000n),
          comision: x(100n),
        }),
      ),
    );
    const pagos = [
      () =>
        e.tx((tx) =>
          libro.pagoEnvioAgencia(tx, {
            operacionId: enAgencia,
            agenciaPagoId: r.a,
            partePaga: x(700n),
            iva: x(300n),
          }),
        ),
      () =>
        e.tx((tx) =>
          libro.pagoEnvioApp(tx, {
            operacionId: app,
            agenciaPagoId: r.a,
            partePaga: x(400n),
            iva: x(120n),
          }),
        ),
      () =>
        e.tx((tx) =>
          libro.retiroPago(tx, {
            operacionId: retiro,
            agenciaId: r.a,
            parteAgente: x(50n),
            iva: x(15n),
          }),
        ),
    ];
    for (const pagar of pagos) {
      exigir(await pagar());
      expect(await e.cambios(pagar)).toEqual({ resultado: NO_VALIDO, cambios: {} });
    }
  });
});

describe('incidencias', () => {
  const COBRO: libro.Reclamado = { tipo: 'cobro' };
  const NO_VALIDO = { ok: false, motivo: 'estado_no_valido' };

  async function abrir(op: string, incidenciaId: string, reclamado: libro.Reclamado) {
    return e.cambios(() =>
      e.tx((tx) => libro.abrirIncidencia(tx, { operacionId: op, incidenciaId, reclamado })),
    );
  }

  async function resolver(
    op: string,
    incidenciaId: string,
    reclamado: libro.Reclamado,
    aFavorDe: 'quien_reclama' | 'agencia',
  ) {
    return e.cambios(() =>
      e.tx((tx) =>
        libro.resolverIncidencia(tx, { operacionId: op, incidenciaId, reclamado, aFavorDe }),
      ),
    );
  }

  /** Lo mismo, y los 100.000 del pago salen de la red: queda con los saldos que tenía. */
  async function envioPagadoSinDejarSaldo(r: { a: string; m: string }): Promise<string> {
    const op = await envioPagadoEn(r.a);
    await e.retirarDeAgencia(r.a, 100_000n);
    const sobra = await e.operacion('reembolso_master');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: sobra,
          masterId: r.m,
          origen: 'saldo',
          importe: x(100_000n),
        }),
      ),
    );
    return op;
  }

  /** Entrega `importe` de lo que debe la operación, en `agencia`. Devuelve la devolución. */
  async function entregar(op: string, agencia: string, importe: bigint): Promise<string> {
    const devolucionId = crypto.randomUUID();
    exigir(
      await e.tx((tx) =>
        libro.entregarDevolucion(tx, {
          operacionId: op,
          devolucionId,
          agenciaId: agencia,
          importe: x(importe),
        }),
      ),
    );
    return devolucionId;
  }

  async function anuladoPorLaCentral(devolverComision: boolean): Promise<string> {
    const op = await e.envio(fuente, 100_000n, 2_000n, 700n);
    exigir(
      await e.tx((tx) =>
        libro.anularEnvioAgencia(tx, {
          operacionId: op,
          iva: x(300n),
          quien: 'central',
          devolverComision,
        }),
      ),
    );
    return op;
  }

  /** Un envío ya pagado en `agencia`, para reclamar su cobro. */
  async function envioPagadoEn(agencia: string): Promise<string> {
    const op = await e.envio(fuente, 100_000n, 2_000n, 700n);
    exigir(
      await e.tx((tx) =>
        libro.pagoEnvioAgencia(tx, {
          operacionId: op,
          agenciaPagoId: agencia,
          partePaga: x(0n),
          iva: x(300n),
        }),
      ),
    );
    return op;
  }

  it('el ejemplo de docs/04: aparta 73.000 y Send adelanta 27.000', async () => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, {
      agente: 0n,
      comisionAgencia: 700n,
      comisionMaster: 2_300n,
      master: 40_000n,
    });
    // El pago del envío deja 100.000 en el agente: se quedan 30.000
    const op = await envioPagadoEn(r.a);
    await e.retirarDeAgencia(r.a, 70_000n);
    // Lo retirado va al master: se aparta para un reembolso, que la incidencia no toca
    const opSobra = await e.operacion('reembolso_master');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: opSobra,
          masterId: r.m,
          origen: 'saldo',
          importe: x(70_000n),
        }),
      ),
    );
    const incidencia = crypto.randomUUID();
    const abierta = await abrir(op, incidencia, COBRO);
    expect(exigir(abierta.resultado)).toMatchObject({ total: 73_000n, falta: 27_000n });
    expect(abierta.cambios).toEqual({
      [`agente:${r.na}`]: -30_000n,
      [`comision_agencia:${r.na}`]: -700n,
      [`comision_master:${r.nm}`]: -2_300n,
      [`master:${r.nm}`]: -40_000n,
      [`incidencias_reservadas:${r.na}`]: 73_000n,
    });
    const resuelta = await resolver(op, incidencia, COBRO, 'quien_reclama');
    expect(exigir(resuelta.resultado)).toMatchObject({ completado: null, poneSend: 27_000n });
    expect(resuelta.cambios).toEqual({
      [`incidencias_reservadas:${r.na}`]: -73_000n,
      ingresos_send: -27_000n,
      devoluciones_pendientes: 100_000n,
    });
  });

  it('incidencia de cobro: la agencia que pagó tiene 60.000 y su red 700; Send pone 39.300', async () => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, {
      agente: 0n,
      comisionAgencia: 700n,
      comisionMaster: 0n,
      master: 0n,
    });
    const op = await envioPagadoEn(r.a);
    await e.retirarDeAgencia(r.a, 40_000n);
    const opSobra = await e.operacion('reembolso_master');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: opSobra,
          masterId: r.m,
          origen: 'saldo',
          importe: x(40_000n),
        }),
      ),
    );
    const incidencia = crypto.randomUUID();
    const abierta = await abrir(op, incidencia, COBRO);
    expect(abierta.cambios).toEqual({
      [`agente:${r.na}`]: -60_000n,
      [`comision_agencia:${r.na}`]: -700n,
      [`incidencias_reservadas:${r.na}`]: 60_700n,
    });
    const resuelta = await resolver(op, incidencia, COBRO, 'quien_reclama');
    expect(resuelta.cambios).toEqual({
      [`incidencias_reservadas:${r.na}`]: -60_700n,
      ingresos_send: -39_300n,
      devoluciones_pendientes: 100_000n,
    });
  });

  it('con el master de baja no se aparta nada y paga Send', async () => {
    const r = await red(102_000n);
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);
    exigir(
      await e.tx((tx) =>
        libro.anularEnvioAgencia(tx, {
          operacionId: op,
          iva: x(300n),
          quien: 'agente',
          agenciaId: r.a,
        }),
      ),
    );
    // Liquidación: todo vuelve al banco antes de la baja
    await e.recoger(r.a, 700n);
    const opSaldo = await e.operacion('comision_a_saldo');
    exigir(
      await e.tx((tx) =>
        libro.comisionASaldo(tx, { operacionId: opSaldo, masterId: r.m, importe: x(700n) }),
      ),
    );
    await e.retirarDeAgencia(r.a, 100_000n);
    const opReembolso = await e.operacion('reembolso_master');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: opReembolso,
          masterId: r.m,
          origen: 'saldo',
          importe: x(100_700n),
        }),
      ),
    );
    exigir(await e.tx((tx) => libro.reembolsoAprobacion(tx, opReembolso)));
    await e.estadoDelMaster(r.m, 'en_liquidacion', 'desactivada');

    const incidencia = crypto.randomUUID();
    const abierta = await abrir(op, incidencia, { tipo: 'anulacion' });
    expect(exigir(abierta.resultado)).toMatchObject({
      asientoId: null,
      total: 0n,
      falta: 100_000n,
    });
    expect(abierta.cambios).toEqual({});
    const resuelta = await resolver(op, incidencia, { tipo: 'anulacion' }, 'quien_reclama');
    expect(resuelta.cambios).toEqual({
      ingresos_send: -100_000n,
      devoluciones_pendientes: 100_000n,
    });
  });

  it('la de una entrega usa el importe de la devolución: A, A + C o C', async () => {
    const conComision = await anuladoPorLaCentral(true);
    const sinComision = await anuladoPorLaCentral(false);
    const r = await red();
    const casos = [
      [sinComision, 100_000n],
      [conComision, 102_000n],
    ] as [string, bigint][];
    // C: la comisión se devuelve después, en otra devolución de la misma operación
    const soloComision = await anuladoPorLaCentral(false);
    exigir(await e.tx((tx) => libro.devolverComisionAgencia(tx, { operacionId: soloComision })));
    await entregar(soloComision, fuente, 100_000n);
    casos.push([soloComision, 2_000n]);
    for (const [op, importe] of casos) {
      const devolucionId = await entregar(op, r.a, importe);
      const reclamado = { tipo: 'entrega', devolucionId } as const;
      const incidencia = crypto.randomUUID();
      const abierta = await abrir(op, incidencia, reclamado);
      expect(abierta.cambios).toEqual({
        [`agente:${r.na}`]: -importe,
        [`incidencias_reservadas:${r.na}`]: importe,
      });
      const resuelta = await resolver(op, incidencia, reclamado, 'quien_reclama');
      expect(resuelta.cambios).toEqual({
        [`incidencias_reservadas:${r.na}`]: -importe,
        devoluciones_pendientes: importe,
      });
    }
  });

  it('A1 y A2: se resuelve siempre contra la agencia de su apertura', async () => {
    const [a1, a2] = [await red(), await red(500_000n)];
    const op = await envioPagadoEn(a1.a);
    const incidenciaId = crypto.randomUUID();
    // Con lo que antes decidía quien llama: aunque diga A2, paga A1
    const datos = {
      operacionId: op,
      incidenciaId,
      reclamado: COBRO,
      agenciaId: a1.a,
      importe: x(100_000n),
      aFavorDe: 'quien_reclama' as const,
    };
    await e.tx((tx) => libro.abrirIncidencia(tx, datos));
    const deA2 = { ...datos, agenciaId: a2.a };
    const resuelta = await e.cambios(() => e.tx((tx) => libro.resolverIncidencia(tx, deA2)));
    expect(resuelta.cambios).toEqual({
      [`incidencias_reservadas:${a1.na}`]: -100_000n,
      devoluciones_pendientes: 100_000n,
    });

    // Dos entregas de una operación, en dos agencias: la abierta por una no se resuelve con la otra
    const dos = await anuladoPorLaCentral(false);
    const enA1 = { tipo: 'entrega', devolucionId: await entregar(dos, a1.a, 60_000n) } as const;
    const enA2 = { tipo: 'entrega', devolucionId: await entregar(dos, a2.a, 40_000n) } as const;
    const incidencia = crypto.randomUUID();
    exigir((await abrir(dos, incidencia, enA1)).resultado);
    for (const lado of ['quien_reclama', 'agencia'] as const) {
      expect(await resolver(dos, incidencia, enA2, lado)).toEqual({
        resultado: NO_VALIDO,
        cambios: {},
      });
    }
    exigir((await resolver(dos, incidencia, enA1, 'agencia')).resultado);
  });

  it('no se reclama un paso que no ocurrió', async () => {
    const pendiente = await e.envio(fuente, 100_000n, 2_000n, 700n);
    const central = await anuladoPorLaCentral(false);
    const casos = [
      [pendiente, COBRO],
      [central, { tipo: 'anulacion' }],
      [central, { tipo: 'entrega', devolucionId: crypto.randomUUID() }],
    ] as [string, libro.Reclamado][];
    for (const [op, reclamado] of casos) {
      const id = crypto.randomUUID();
      expect((await abrir(op, id, reclamado)).resultado).toEqual(NO_VALIDO);
      expect((await resolver(op, id, reclamado, 'quien_reclama')).resultado).toEqual(NO_VALIDO);
    }
  });

  it.each([
    ['de una cuenta', { agente: 5_000n, comisionAgencia: 0n, comisionMaster: 0n, master: 0n }],
    ['de varias', { agente: 3_000n, comisionAgencia: 400n, comisionMaster: 600n, master: 1_000n }],
    ['de ninguna', { agente: 0n, comisionAgencia: 0n, comisionMaster: 0n, master: 0n }],
  ])('a favor de la agencia, tomando %s: cada cuenta recupera lo suyo', async (_caso, saldos) => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, saldos);
    const op = await envioPagadoSinDejarSaldo(r);
    const antes = await e.saldos();
    const incidencia = crypto.randomUUID();
    await abrir(op, incidencia, COBRO);
    const resuelta = await resolver(op, incidencia, COBRO, 'agencia');
    expect(exigir(resuelta.resultado).poneSend).toBe(0n);
    expect(await e.saldos()).toEqual(antes);
  });

  it('a favor de quien reclama completa lo apartado una vez, con lo que entró después', async () => {
    const r = await red(10_000n);
    const op = await envioPagadoSinDejarSaldo(r);
    const incidencia = crypto.randomUUID();
    await abrir(op, incidencia, COBRO);
    await e.ingresoBancario(r.m, 15_000n);
    const resuelta = await resolver(op, incidencia, COBRO, 'quien_reclama');
    const valor = exigir(resuelta.resultado);
    expect(valor.completado).toMatchObject({ total: 15_000n });
    expect(valor.poneSend).toBe(75_000n);
    expect(resuelta.cambios).toEqual({
      [`master:${r.nm}`]: -15_000n,
      [`incidencias_reservadas:${r.na}`]: -10_000n,
      ingresos_send: -75_000n,
      devoluciones_pendientes: 100_000n,
    });
  });

  it('dos incidencias del mismo envío: ningún índice lo impide, y repetir un paso sí falla', async () => {
    const r = await red();
    const op = await anuladoPorLaCentral(false);
    exigir(await e.tx((tx) => libro.devolverComisionAgencia(tx, { operacionId: op })));
    const casos = [];
    for (const importe of [100_000n, 2_000n]) {
      const devolucionId = await entregar(op, r.a, importe);
      casos.push({
        id: crypto.randomUUID(),
        reclamado: { tipo: 'entrega', devolucionId } as const,
      });
    }
    for (const { id, reclamado } of casos) exigir((await abrir(op, id, reclamado)).resultado);
    for (const { id, reclamado } of casos) {
      expect((await abrir(op, id, reclamado)).resultado).toEqual(NO_VALIDO);
    }
    for (const [i, { id, reclamado }] of casos.entries()) {
      const lado = i === 0 ? 'quien_reclama' : 'agencia';
      exigir((await resolver(op, id, reclamado, lado)).resultado);
    }
    for (const { id, reclamado } of casos) {
      for (const lado of ['quien_reclama', 'agencia'] as const) {
        expect((await resolver(op, id, reclamado, lado)).resultado).toEqual(NO_VALIDO);
      }
    }
  });

  it('una incidencia reabierta aparta y resuelve otra vez, con sus propios asientos', async () => {
    const r = await red();
    const op = await envioPagadoEn(r.a);
    const primera = crypto.randomUUID();
    await abrir(op, primera, COBRO);
    exigir((await resolver(op, primera, COBRO, 'agencia')).resultado);
    const reabierta = crypto.randomUUID();
    const abierta = await abrir(op, reabierta, COBRO);
    expect(abierta.cambios[`incidencias_reservadas:${r.na}`]).toBe(100_000n);
    const resuelta = await resolver(op, reabierta, COBRO, 'quien_reclama');
    expect(resuelta.cambios).toEqual({
      [`incidencias_reservadas:${r.na}`]: -100_000n,
      devoluciones_pendientes: 100_000n,
    });
  });
});

describe('dinero del master', () => {
  it('recarga por ingreso, a un punto de venta, retirada, recogida y comisión a saldo', async () => {
    const r = await red();
    const op = await e.operacion('recarga_master');
    const ingreso = await e.cambios(() =>
      e.tx((tx) =>
        libro.recargaMasterBanco(tx, { operacionId: op, masterId: r.m, importe: x(300_000n) }),
      ),
    );
    expect(ingreso.cambios).toEqual({ banco_respaldo: -300_000n, [`master:${r.nm}`]: 300_000n });
    const recarga = await e.cambios(() => e.recargarAgencia(r.a, 200_000n));
    expect(recarga.cambios).toEqual({
      [`master:${r.nm}`]: -200_000n,
      [`agente:${r.na}`]: 200_000n,
    });
    const retirada = await e.cambios(() => e.retirarDeAgencia(r.a, 50_000n));
    expect(retirada.cambios).toEqual({ [`agente:${r.na}`]: -50_000n, [`master:${r.nm}`]: 50_000n });

    await e.envio(r.a, 100_000n, 2_000n, 700n);
    const otro = await red();
    const recogida = await e.cambios(() => e.recoger(r.a, 700n));
    // F26: la comisión de una agencia solo va a su master, nunca a otro
    expect(recogida.cambios).toEqual({
      [`comision_agencia:${r.na}`]: -700n,
      [`comision_master:${r.nm}`]: 700n,
    });
    expect(await e.saldo(`comision_master:${otro.nm}`)).toBe(0n);
    const opSaldo = await e.operacion('comision_a_saldo');
    const aSaldo = await e.cambios(() =>
      e.tx((tx) =>
        libro.comisionASaldo(tx, { operacionId: opSaldo, masterId: r.m, importe: x(700n) }),
      ),
    );
    expect(aSaldo.cambios).toEqual({
      [`comision_master:${r.nm}`]: -700n,
      [`master:${r.nm}`]: 700n,
    });
    // Recoger más de lo que hay no escribe nada
    const opDeMas = await e.operacion('recogida_comision');
    expect(
      await e.tx((tx) =>
        libro.recogidaComision(tx, { operacionId: opDeMas, agenciaId: r.a, importe: x(1n) }),
      ),
    ).toEqual({ ok: false, motivo: 'saldo_insuficiente' });
  });

  it('anular una recarga aceptada: su inverso, una sola vez, y sin saldo no cambia nada', async () => {
    const r = await red();
    const op = await e.operacion('recarga_master');
    exigir(
      await e.tx((tx) =>
        libro.recargaMasterBanco(tx, { operacionId: op, masterId: r.m, importe: x(80_000n) }),
      ),
    );
    const anulada = await e.cambios(() => e.tx((tx) => libro.anularRecargaMaster(tx, op)));
    exigir(anulada.resultado);
    expect(anulada.cambios).toEqual({ banco_respaldo: 80_000n, [`master:${r.nm}`]: -80_000n });
    expect(await e.tx((tx) => libro.anularRecargaMaster(tx, op))).toEqual({
      ok: false,
      motivo: 'estado_no_valido',
    });

    const gastada = await e.operacion('recarga_master');
    exigir(
      await e.tx((tx) =>
        libro.recargaMasterBanco(tx, { operacionId: gastada, masterId: r.m, importe: x(80_000n) }),
      ),
    );
    await e.recargarAgencia(r.a, 50_000n);
    const sinSaldo = await e.cambios(() => e.tx((tx) => libro.anularRecargaMaster(tx, gastada)));
    expect(sinSaldo.resultado).toEqual({ ok: false, motivo: 'saldo_insuficiente' });
    expect(sinSaldo.cambios).toEqual({});
  });

  it('F27: la tesorería sube con capital o ganancias y solo recarga al master de la empresa', async () => {
    const empresa = await e.empresa();
    const aportacion = await e.operacion('aportacion_capital');
    const capital = await e.cambios(() =>
      e.tx((tx) => libro.aportacionCapital(tx, { operacionId: aportacion, importe: x(500_000n) })),
    );
    expect(capital.cambios).toEqual({ banco_respaldo: -500_000n, tesoreria_central: 500_000n });
    const op = await e.operacion('recarga_interna');
    const recarga = await e.cambios(() =>
      e.tx((tx) => libro.recargaTesoreria(tx, { operacionId: op, importe: x(200_000n) })),
    );
    expect(recarga.cambios).toEqual({ tesoreria_central: -200_000n, 'master:EMPRESA': 200_000n });
    const anulada = await e.cambios(() => e.tx((tx) => libro.anularRecargaMaster(tx, op)));
    expect(anulada.cambios).toEqual({ tesoreria_central: 200_000n, 'master:EMPRESA': -200_000n });
    expect(empresa).toBeDefined();
    // Sin saldo en la tesorería, no hay recarga
    const deMas = await e.operacion('recarga_interna');
    const saldo = await e.saldo('tesoreria_central');
    expect(
      await e.tx((tx) =>
        libro.recargaTesoreria(tx, { operacionId: deMas, importe: x(saldo + 1n) }),
      ),
    ).toEqual({ ok: false, motivo: 'saldo_insuficiente' });
  });

  it('reinversión, solo hasta las ganancias', async () => {
    const r = await red(102_000n);
    const pago = await red();
    const op = await e.envio(r.a, 100_000n, 2_000n, 700n);
    exigir(
      await e.tx((tx) =>
        libro.pagoEnvioAgencia(tx, {
          operacionId: op,
          agenciaPagoId: pago.a,
          partePaga: x(700n),
          iva: x(300n),
        }),
      ),
    );
    await subirGanancias(1_000n);
    const ganancias = await e.saldo('ingresos_send');
    const deMas = await e.operacion('reinversion');
    expect(
      await e.tx((tx) =>
        libro.reinversion(tx, {
          operacionId: deMas,
          importe: x((ganancias > 0n ? ganancias : 0n) + 1n),
        }),
      ),
    ).toEqual({ ok: false, motivo: 'saldo_insuficiente' });
    if (ganancias > 0n) {
      const opBien = await e.operacion('reinversion');
      const { cambios } = await e.cambios(() =>
        e.tx((tx) => libro.reinversion(tx, { operacionId: opBien, importe: x(ganancias) })),
      );
      expect(cambios).toEqual({ ingresos_send: -ganancias, tesoreria_central: ganancias });
    }
  });
});

describe('reembolsos, salidas y transferencias devueltas', () => {
  async function reembolsoAprobado(
    masterId: string,
    origen: 'saldo' | 'comision',
    importe: bigint,
  ) {
    const op = await e.operacion(origen === 'saldo' ? 'reembolso_master' : 'comision_efectivo');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, { operacionId: op, masterId, origen, importe: x(importe) }),
      ),
    );
    const aprobado = await e.cambios(() => e.tx((tx) => libro.reembolsoAprobacion(tx, op)));
    exigir(aprobado.resultado);
    return { op, cambios: aprobado.cambios };
  }

  it('reembolso: petición, aprobación y transferencia devuelta al saldo, una sola vez', async () => {
    const r = await red();
    await e.ingresoBancario(r.m, 300_000n);
    const op = await e.operacion('reembolso_master');
    const pedido = await e.cambios(() =>
      e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: op,
          masterId: r.m,
          origen: 'saldo',
          importe: x(300_000n),
        }),
      ),
    );
    expect(pedido.cambios).toEqual({
      [`master:${r.nm}`]: -300_000n,
      [`reembolsos_reservados:${r.nm}`]: 300_000n,
    });
    const aprobado = await e.cambios(() => e.tx((tx) => libro.reembolsoAprobacion(tx, op)));
    expect(aprobado.cambios).toEqual({
      [`reembolsos_reservados:${r.nm}`]: -300_000n,
      banco_respaldo: 300_000n,
    });
    expect(await e.tx((tx) => libro.reembolsoRechazo(tx, op))).toEqual({
      ok: false,
      motivo: 'estado_no_valido',
    });
    const devuelta = await e.cambios(() => e.tx((tx) => libro.transferenciaDevuelta(tx, op)));
    expect(devuelta.cambios).toEqual({ banco_respaldo: -300_000n, [`master:${r.nm}`]: 300_000n });
    expect(await e.tx((tx) => libro.transferenciaDevuelta(tx, op))).toEqual({
      ok: false,
      motivo: 'estado_no_valido',
    });
  });

  it('reembolso rechazado: vuelve a su origen y ya no se aprueba', async () => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, {
      agente: 0n,
      comisionAgencia: 0n,
      comisionMaster: 900n,
      master: 0n,
    });
    const op = await e.operacion('comision_efectivo');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: op,
          masterId: r.m,
          origen: 'comision',
          importe: x(900n),
        }),
      ),
    );
    const rechazo = await e.cambios(() => e.tx((tx) => libro.reembolsoRechazo(tx, op)));
    expect(rechazo.cambios).toEqual({
      [`comision_master:${r.nm}`]: 900n,
      [`reembolsos_reservados:${r.nm}`]: -900n,
    });
    expect(await e.tx((tx) => libro.reembolsoAprobacion(tx, op))).toEqual({
      ok: false,
      motivo: 'estado_no_valido',
    });
  });

  it('transferencia devuelta a la comisión del master, y a fondos_por_devolver con el master de baja', async () => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, {
      agente: 0n,
      comisionAgencia: 0n,
      comisionMaster: 900n,
      master: 0n,
    });
    const cobro = await reembolsoAprobado(r.m, 'comision', 900n);
    const devuelta = await e.cambios(() => e.tx((tx) => libro.transferenciaDevuelta(tx, cobro.op)));
    expect(devuelta.cambios).toEqual({ banco_respaldo: -900n, [`comision_master:${r.nm}`]: 900n });

    const baja = await red();
    await e.ingresoBancario(baja.m, 300_000n);
    const reembolso = await reembolsoAprobado(baja.m, 'saldo', 300_000n);
    await e.estadoDelMaster(baja.m, 'en_liquidacion', 'desactivada');
    const aFondos = await e.cambios(() =>
      e.tx((tx) => libro.transferenciaDevuelta(tx, reembolso.op)),
    );
    expect(aFondos.cambios).toEqual({
      banco_respaldo: -300_000n,
      [`fondos_por_devolver:${baja.nm}`]: 300_000n,
    });

    // De ahí solo sale hacia el banco, y si vuelve, vuelve a fondos_por_devolver
    const salida = await e.operacion('devolucion_fondos');
    const pedida = await e.cambios(() =>
      e.tx((tx) =>
        libro.salidaCentralPeticion(tx, {
          operacionId: salida,
          origen: { cuenta: 'fondos_por_devolver', masterId: baja.m },
          importe: x(300_000n),
        }),
      ),
    );
    expect(pedida.cambios).toEqual({
      [`fondos_por_devolver:${baja.nm}`]: -300_000n,
      salidas_reservadas: 300_000n,
    });
    const transferida = await e.cambios(() =>
      e.tx((tx) => libro.salidaCentralTransferencia(tx, salida)),
    );
    expect(transferida.cambios).toEqual({
      salidas_reservadas: -300_000n,
      banco_respaldo: 300_000n,
    });
    const otraVez = await e.cambios(() => e.tx((tx) => libro.transferenciaDevuelta(tx, salida)));
    expect(otraVez.cambios).toEqual({
      banco_respaldo: -300_000n,
      [`fondos_por_devolver:${baja.nm}`]: 300_000n,
    });
  });

  it.each(['ingresos_send', 'iva_por_pagar', 'tesoreria_central'] as const)(
    'salida de la central desde %s: petición, transferencia, devuelta, y rechazo de otra',
    async (cuenta) => {
      // Llena las tres cuentas
      const r = await red(102_000n);
      const pago = await red();
      const op = await e.envio(r.a, 100_000n, 2_000n, 0n);
      exigir(
        await e.tx((tx) =>
          libro.pagoEnvioAgencia(tx, {
            operacionId: op,
            agenciaPagoId: pago.a,
            partePaga: x(0n),
            iva: x(1_000n),
          }),
        ),
      );
      const aportacion = await e.operacion('aportacion_capital');
      exigir(
        await e.tx((tx) =>
          libro.aportacionCapital(tx, { operacionId: aportacion, importe: x(1_000n) }),
        ),
      );
      await subirGanancias(1_000n);
      const tipo = {
        ingresos_send: 'retirada_ganancias',
        iva_por_pagar: 'pago_iva',
        tesoreria_central: 'devolucion_capital',
      }[cuenta];
      const pedir = async () => {
        const salida = await e.operacion(tipo);
        exigir(
          await e.tx((tx) =>
            libro.salidaCentralPeticion(tx, {
              operacionId: salida,
              origen: { cuenta },
              importe: x(500n),
            }),
          ),
        );
        return salida;
      };
      const salida = await pedir();
      exigir(await e.tx((tx) => libro.salidaCentralTransferencia(tx, salida)));
      const devuelta = await e.cambios(() => e.tx((tx) => libro.transferenciaDevuelta(tx, salida)));
      expect(devuelta.cambios).toEqual({ banco_respaldo: -500n, [cuenta]: 500n });

      const rechazada = await pedir();
      const rechazo = await e.cambios(() =>
        e.tx((tx) => libro.salidaCentralRechazo(tx, rechazada)),
      );
      expect(rechazo.cambios).toEqual({ [cuenta]: 500n, salidas_reservadas: -500n });
      expect(await e.tx((tx) => libro.salidaCentralTransferencia(tx, rechazada))).toEqual({
        ok: false,
        motivo: 'estado_no_valido',
      });
    },
  );
});

it('el tipo de la operación fija el origen de la salida: con otro, estado_no_valido', async () => {
  const NO_VALIDO = { ok: false, motivo: 'estado_no_valido' };
  // Todas las cuentas tienen saldo: solo el origen puede impedirlo
  const r = await red();
  await e.fijarRed(r.a, r.m, fuente, {
    agente: 0n,
    comisionAgencia: 0n,
    comisionMaster: 900n,
    master: 900n,
  });
  const envio = await e.envio(fuente, 100_000n, 2_000n, 0n);
  exigir(
    await e.tx((tx) =>
      libro.pagoEnvioAgencia(tx, {
        operacionId: envio,
        agenciaPagoId: fuente,
        partePaga: x(0n),
        iva: x(1_000n),
      }),
    ),
  );
  const aportacion = await e.operacion('aportacion_capital');
  exigir(
    await e.tx((tx) => libro.aportacionCapital(tx, { operacionId: aportacion, importe: x(500n) })),
  );
  await subirGanancias(500n);
  const baja = await red();
  await e.ingresoBancario(baja.m, 500n);
  const devuelto = await e.operacion('reembolso_master');
  exigir(
    await e.tx((tx) =>
      libro.reembolsoPeticion(tx, {
        operacionId: devuelto,
        masterId: baja.m,
        origen: 'saldo',
        importe: x(500n),
      }),
    ),
  );
  exigir(await e.tx((tx) => libro.reembolsoAprobacion(tx, devuelto)));
  await e.estadoDelMaster(baja.m, 'en_liquidacion', 'desactivada');
  exigir(await e.tx((tx) => libro.transferenciaDevuelta(tx, devuelto)));

  const origenes: Record<string, libro.OrigenDeSalida> = {
    retirada_ganancias: { cuenta: 'ingresos_send' },
    pago_iva: { cuenta: 'iva_por_pagar' },
    devolucion_capital: { cuenta: 'tesoreria_central' },
    devolucion_fondos: { cuenta: 'fondos_por_devolver', masterId: baja.m },
  };
  for (const tipo of Object.keys(origenes)) {
    for (const [suyo, origen] of Object.entries(origenes)) {
      const operacionId = await e.operacion(tipo);
      const pedida = await e.cambios(() =>
        e.tx((tx) => libro.salidaCentralPeticion(tx, { operacionId, origen, importe: x(1n) })),
      );
      if (suyo === tipo) exigir(pedida.resultado);
      else expect(pedida).toEqual({ resultado: NO_VALIDO, cambios: {} });
    }
  }
  for (const [tipo, suyo] of [
    ['reembolso_master', 'saldo'],
    ['comision_efectivo', 'comision'],
  ] as const) {
    for (const origen of ['saldo', 'comision'] as const) {
      const operacionId = await e.operacion(tipo);
      const pedida = await e.cambios(() =>
        e.tx((tx) =>
          libro.reembolsoPeticion(tx, { operacionId, masterId: r.m, origen, importe: x(1n) }),
        ),
      );
      if (origen === suyo) exigir(pedida.resultado);
      else expect(pedida).toEqual({ resultado: NO_VALIDO, cambios: {} });
    }
  }
});

describe('compensación de una reclamación', () => {
  it('desde cada origen, parcial y total, y sin saldo no cambia nada', async () => {
    const r = await red();
    await e.fijarRed(r.a, r.m, fuente, {
      agente: 4_000n,
      comisionAgencia: 300n,
      comisionMaster: 600n,
      master: 5_000n,
    });
    const compensar = async (origen: libro.OrigenDeCompensacion, importe: bigint) => {
      const op = await e.operacion('compensacion_reclamacion');
      return e.cambios(() =>
        e.tx((tx) =>
          libro.compensacionReclamacion(tx, {
            operacionId: op,
            masterId: r.m,
            origen,
            importe: x(importe),
          }),
        ),
      );
    };
    expect((await compensar({ cuenta: 'master' }, 2_000n)).cambios).toEqual({
      [`master:${r.nm}`]: -2_000n,
      ingresos_send: 2_000n,
    });
    expect((await compensar({ cuenta: 'master' }, 3_000n)).cambios).toEqual({
      [`master:${r.nm}`]: -3_000n,
      ingresos_send: 3_000n,
    });
    expect((await compensar({ cuenta: 'comision_master' }, 600n)).cambios).toEqual({
      [`comision_master:${r.nm}`]: -600n,
      ingresos_send: 600n,
    });
    expect((await compensar({ cuenta: 'agente', agenciaId: r.a }, 4_000n)).cambios).toEqual({
      [`agente:${r.na}`]: -4_000n,
      ingresos_send: 4_000n,
    });
    expect((await compensar({ cuenta: 'comision_agencia', agenciaId: r.a }, 100n)).cambios).toEqual(
      {
        [`comision_agencia:${r.na}`]: -100n,
        ingresos_send: 100n,
      },
    );
    const sinSaldo = await compensar({ cuenta: 'comision_agencia', agenciaId: r.a }, 201n);
    expect(sinSaldo.resultado).toEqual({ ok: false, motivo: 'saldo_insuficiente' });
    expect(sinSaldo.cambios).toEqual({});
    expect((await compensar({ cuenta: 'fondos_por_devolver' }, 1n)).resultado).toEqual({
      ok: false,
      motivo: 'saldo_insuficiente',
    });
  });

  it('nunca desde un punto de venta de otra red, ni contra la empresa', async () => {
    const r = await red();
    const otra = await red(10_000n);
    const op = await e.operacion('compensacion_reclamacion');
    await expect(
      e.tx((tx) =>
        libro.compensacionReclamacion(tx, {
          operacionId: op,
          masterId: r.m,
          origen: { cuenta: 'agente', agenciaId: otra.a },
          importe: x(1_000n),
        }),
      ),
    ).rejects.toThrow(libro.ErrorDelLibro);
    const empresa = await e.empresa();
    await expect(
      e.tx((tx) =>
        libro.compensacionReclamacion(tx, {
          operacionId: op,
          masterId: empresa,
          origen: { cuenta: 'master' },
          importe: x(1n),
        }),
      ),
    ).rejects.toThrow(libro.ErrorDelLibro);
  });

  it('compensa desde fondos_por_devolver de un master de baja', async () => {
    const r = await red();
    await e.ingresoBancario(r.m, 9_000n);
    const op = await e.operacion('reembolso_master');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: op,
          masterId: r.m,
          origen: 'saldo',
          importe: x(9_000n),
        }),
      ),
    );
    exigir(await e.tx((tx) => libro.reembolsoAprobacion(tx, op)));
    await e.estadoDelMaster(r.m, 'en_liquidacion', 'desactivada');
    exigir(await e.tx((tx) => libro.transferenciaDevuelta(tx, op)));
    const compensacion = await e.operacion('compensacion_reclamacion');
    const { cambios } = await e.cambios(() =>
      e.tx((tx) =>
        libro.compensacionReclamacion(tx, {
          operacionId: compensacion,
          masterId: r.m,
          origen: { cuenta: 'fondos_por_devolver' },
          importe: x(9_000n),
        }),
      ),
    );
    expect(cambios).toEqual({ [`fondos_por_devolver:${r.nm}`]: -9_000n, ingresos_send: 9_000n });
  });
});
