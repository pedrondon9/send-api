import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import type { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { BaseDeDatos, Consultas } from '../../../src/infra/base-de-datos/base-de-datos.js';
import type { Resultado } from '../../../src/dominio/resultado.js';
import * as libro from '../../../src/modulos/libro/index.js';
import { baseDeDatosDe, baseMigrada, clienteDe, Escenario, exigir, x } from '../../apoyo/libro.js';

// Estas funciones y la liquidación de un master bloquean su fila (docs/04). Aquí otra transacción
// la retiene, como haría la liquidación, y la función tiene que esperar a que termine.

let contenedor: StartedPostgreSqlContainer;
let base: BaseDeDatos;
let e: Escenario;
let otra: Client;
let m: string;
let a: string;

beforeAll(async () => {
  contenedor = await baseMigrada();
  base = baseDeDatosDe(contenedor);
  e = new Escenario(base);
  otra = await clienteDe(contenedor, 'postgres');
  m = await e.master('M');
  a = await e.agencia('A', m);
  await e.ingresoBancario(m, 3_000_000n);
  await e.recargarAgencia(a, 2_000_000n);
});

afterEach(() => e.comprobarLibro());

afterAll(async () => {
  await otra.end();
  await base.onApplicationShutdown();
  await contenedor.stop();
});

type Operacion = (tx: Consultas) => Promise<Resultado<unknown, string>>;

const envio = () => e.envio(a, 100_000n, 2_000n, 700n);

const anular =
  (operacionId: string): Operacion =>
  (tx) =>
    libro.anularEnvioAgencia(tx, { operacionId, iva: x(300n), quien: 'agente', agenciaId: a });

async function reembolsoAprobado(): Promise<string> {
  const operacionId = await e.operacion('reembolso_master');
  exigir(
    await e.tx((tx) =>
      libro.reembolsoPeticion(tx, { operacionId, masterId: m, origen: 'saldo', importe: x(500n) }),
    ),
  );
  exigir(await e.tx((tx) => libro.reembolsoAprobacion(tx, operacionId)));
  return operacionId;
}

/** Un envío anulado por el agente, y una incidencia para reclamarlo, abierta o no. */
async function incidencia(abierta: boolean) {
  const operacionId = await envio();
  exigir(await e.tx(anular(operacionId)));
  const datos = {
    operacionId,
    incidenciaId: crypto.randomUUID(),
    reclamado: { tipo: 'anulacion' },
  } as const;
  if (abierta) exigir(await e.tx((tx) => libro.abrirIncidencia(tx, datos)));
  return datos;
}

const casos: readonly {
  readonly nombre: string;
  readonly preparar: () => Promise<Operacion>;
}[] = [
  { nombre: 'anularEnvioAgencia', preparar: async () => anular(await envio()) },
  {
    nombre: 'devolverComisionAgencia',
    preparar: async () => {
      const operacionId = await envio();
      exigir(await e.tx(anular(operacionId)));
      return (tx) => libro.devolverComisionAgencia(tx, { operacionId });
    },
  },
  {
    nombre: 'abrirIncidencia',
    preparar: async () => {
      const datos = await incidencia(false);
      return (tx) => libro.abrirIncidencia(tx, datos);
    },
  },
  {
    nombre: 'resolverIncidencia',
    preparar: async () => {
      const datos = await incidencia(true);
      return (tx) => libro.resolverIncidencia(tx, { ...datos, aFavorDe: 'agencia' });
    },
  },
  {
    nombre: 'reembolsoPeticion',
    preparar: async () => {
      const operacionId = await e.operacion('reembolso_master');
      return (tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId,
          masterId: m,
          origen: 'saldo',
          importe: x(500n),
        });
    },
  },
  {
    nombre: 'transferenciaDevuelta',
    preparar: async () => {
      const operacionId = await reembolsoAprobado();
      return (tx) => libro.transferenciaDevuelta(tx, operacionId);
    },
  },
  {
    nombre: 'compensacionReclamacion',
    preparar: async () => {
      const operacionId = await e.operacion('compensacion_reclamacion');
      return (tx) =>
        libro.compensacionReclamacion(tx, {
          operacionId,
          masterId: m,
          origen: { cuenta: 'master' },
          importe: x(500n),
        });
    },
  },
];

/** Retiene la fila del master, lanza `operacion` y comprueba que espera justo por esa fila. */
async function esperaAlMaster(masterId: string, operacion: Operacion): Promise<void> {
  await otra.query('BEGIN');
  let enMarcha: Promise<unknown> | undefined;
  try {
    await otra.query('SELECT id FROM master WHERE id = $1 FOR UPDATE', [masterId]);
    let terminada = false as boolean;
    const resultado = e.tx(operacion).finally(() => {
      terminada = true;
    });
    enMarcha = resultado.catch(() => undefined);
    // Hasta que espera al bloquear el master, o hasta que acaba sin haberlo hecho: si esperase por
    // otra cosa, la cortaría BD_ESPERA_BLOQUEO_MS. Se busca la consulta entera, porque
    // pg_stat_activity puede dar la espera de ahora con el texto de la consulta anterior
    let espera = false;
    while (!terminada && !espera) {
      const { rows } = await base.consultas.execute(
        sql`SELECT 1 FROM pg_stat_activity
            WHERE application_name = 'prueba' AND wait_event_type = 'Lock'
              AND query ~ 'FROM "master" .* FOR UPDATE'`,
      );
      espera = rows.length > 0;
    }
    expect({ espera, terminada }).toEqual({ espera: true, terminada: false });
    await otra.query('COMMIT');
    exigir(await resultado);
  } finally {
    // Si algo falló antes, suelta la fila; si no, no hace nada
    await otra.query('ROLLBACK');
    await enMarcha;
  }
}

describe('espera a quien tiene la fila del master', () => {
  it.each(casos)('$nombre', async ({ preparar }) => {
    await esperaAlMaster(m, await preparar());
  });

  it('salidaCentralPeticion desde fondos_por_devolver', async () => {
    const baja = await e.master('BAJA');
    await e.ingresoBancario(baja, 9_000n);
    const reembolso = await e.operacion('reembolso_master');
    exigir(
      await e.tx((tx) =>
        libro.reembolsoPeticion(tx, {
          operacionId: reembolso,
          masterId: baja,
          origen: 'saldo',
          importe: x(9_000n),
        }),
      ),
    );
    exigir(await e.tx((tx) => libro.reembolsoAprobacion(tx, reembolso)));
    await e.estadoDelMaster(baja, 'en_liquidacion', 'desactivada');
    exigir(await e.tx((tx) => libro.transferenciaDevuelta(tx, reembolso)));
    const operacionId = await e.operacion('devolucion_fondos');
    await esperaAlMaster(baja, (tx) =>
      libro.salidaCentralPeticion(tx, {
        operacionId,
        origen: { cuenta: 'fondos_por_devolver', masterId: baja },
        importe: x(9_000n),
      }),
    );
  });
});
