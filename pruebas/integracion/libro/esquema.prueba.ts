import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { baseMigrada, clienteDe, codigoDeFallo, primera } from '../../apoyo/libro.js';

const PROHIBIDO = '23001';
const SIN_PERMISO = '42501';
const NO_CUADRA = '23514';

/**
 * Columnas uuid que aún no tienen clave foránea, con la fase que la añade. Están también en
 * docs/ESTADO.md. Una nueva sin clave foránea hace fallar la prueba hasta que se anote aquí.
 */
const SIN_CLAVE_FORANEA_PENDIENTE: Readonly<Record<string, string>> = {
  'asiento.devolucion_id': '07: devolucion_efectivo',
  'asiento.incidencia_id': '07: incidencia',
  'cuenta.cliente_id': '06: cliente',
};

/** Columnas uuid que no apuntan a otra fila. */
const NO_SON_REFERENCIAS = [
  'idempotencia.clave',
  'idempotencia.intento',
  'credencial_pin.bloqueado_por_intento',
  // Con su tipo al lado: apuntan a tablas distintas
  'alerta.objeto_id',
  'auditoria.objeto_id',
];

let contenedor: StartedPostgreSqlContainer;
let admin: Client;
let app: Client;
let migracion: Client;

beforeAll(async () => {
  contenedor = await baseMigrada();
  [admin, app, migracion] = await Promise.all([
    clienteDe(contenedor, 'postgres'),
    clienteDe(contenedor, 'api_aplicacion'),
    clienteDe(contenedor, 'api_migracion'),
  ]);
});

afterAll(async () => {
  await Promise.all([admin.end(), app.end(), migracion.end()]);
  await contenedor.stop();
});

async function nuevoMaster(esEmpresa = false): Promise<string> {
  const { rows } = await app.query<{ id: string }>(
    'INSERT INTO master (nombre, es_empresa, limite_puntos) VALUES ($1, $2, 5) RETURNING id',
    [`M ${randomUUID()}`, esEmpresa],
  );
  return primera(rows).id;
}

async function nuevaAgencia(masterId: string): Promise<string> {
  const { rows } = await app.query<{ id: string }>(
    "INSERT INTO agencia (master_id, nombre, ciudad_id) SELECT $1, 'A', id FROM ciudad WHERE nombre = 'Bata' RETURNING id",
    [masterId],
  );
  return primera(rows).id;
}

async function cuenta(tipo: string, titular?: string): Promise<string> {
  const { rows } = await admin.query<{ id: string }>(
    `SELECT id FROM cuenta WHERE tipo = $1
       AND coalesce(master_id, agencia_id, cliente_id)::text IS NOT DISTINCT FROM $2`,
    [tipo, titular ?? null],
  );
  return primera(rows).id;
}

describe('claves foráneas pendientes', () => {
  it('solo faltan las anotadas, con su fase', async () => {
    const { rows } = await admin.query<{ columna: string }>(`
      SELECT c.table_name || '.' || c.column_name AS columna
      FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.data_type = 'uuid'
        AND NOT EXISTS (
          SELECT 1 FROM information_schema.key_column_usage k
          JOIN information_schema.table_constraints t
            ON t.constraint_name = k.constraint_name AND t.table_schema = k.table_schema
          WHERE k.table_schema = 'public' AND k.table_name = c.table_name
            AND k.column_name = c.column_name
            AND (t.constraint_type = 'FOREIGN KEY'
              OR (t.constraint_type = 'PRIMARY KEY' AND c.column_name = 'id'))
        )
      ORDER BY 1`);
    expect(rows.map((r) => r.columna).sort()).toEqual(
      [...Object.keys(SIN_CLAVE_FORANEA_PENDIENTE), ...NO_SON_REFERENCIAS].sort(),
    );
  });
});

describe('master y agencia', () => {
  it('cada master y cada agencia nacen con sus cuentas a cero', async () => {
    const m = await nuevoMaster();
    const a = await nuevaAgencia(m);
    const { rows } = await admin.query<{ tipo: string; saldo: string }>(
      'SELECT tipo, saldo::text FROM cuenta WHERE master_id = $1 OR agencia_id = $2 ORDER BY tipo',
      [m, a],
    );
    expect(rows).toEqual(
      [
        'agente',
        'comision_agencia',
        'comision_master',
        'fondos_por_devolver',
        'incidencias_reservadas',
        'master',
        'reembolsos_reservados',
      ].map((tipo) => ({ tipo, saldo: '0' })),
    );
  });

  it('cambiar el master de una agencia falla, también con SQL directo', async () => {
    const [m1, m2] = [await nuevoMaster(), await nuevoMaster()];
    const a = await nuevaAgencia(m1);
    const sql = 'UPDATE agencia SET master_id = $1 WHERE id = $2';
    expect(await codigoDeFallo(app.query(sql, [m2, a]))).toBe(SIN_PERMISO);
    expect(await codigoDeFallo(migracion.query(sql, [m2, a]))).toBe(PROHIBIDO);
    expect(await codigoDeFallo(admin.query(sql, [m2, a]))).toBe(PROHIBIDO);
    const { rows } = await admin.query('SELECT master_id FROM agencia WHERE id = $1', [a]);
    expect(rows[0]).toEqual({ master_id: m1 });
  });

  it('cambiar es_empresa falla, también con SQL directo, y solo hay un master de la empresa', async () => {
    const m = await nuevoMaster();
    for (const cliente of [app, migracion, admin]) {
      const codigo = await codigoDeFallo(
        cliente.query('UPDATE master SET es_empresa = true WHERE id = $1', [m]),
      );
      expect(codigo).toBe(cliente === app ? SIN_PERMISO : PROHIBIDO);
    }
    const empresa = await nuevoMaster(true);
    expect(
      await codigoDeFallo(
        admin.query('UPDATE master SET es_empresa = false WHERE id = $1', [empresa]),
      ),
    ).toBe(PROHIBIDO);
    expect(await codigoDeFallo(nuevoMaster(true))).toBe('23505');
  });

  it('la liquidación no tiene vuelta atrás y la empresa no se liquida', async () => {
    const m = await nuevoMaster();
    const estado = (e: string, id = m) =>
      app.query('UPDATE master SET estado = $1 WHERE id = $2', [e, id]);
    await estado('activa');
    await estado('bloqueada');
    await estado('en_liquidacion');
    expect(await codigoDeFallo(estado('activa'))).toBe(PROHIBIDO);
    await estado('desactivada');
    for (const e of ['activa', 'en_liquidacion', 'invitada']) {
      expect(await codigoDeFallo(estado(e))).toBe(PROHIBIDO);
    }
    const { rows } = await admin.query<{ id: string }>('SELECT id FROM master WHERE es_empresa');
    const empresa = primera(rows).id;
    for (const e of ['en_liquidacion', 'desactivada']) {
      expect(await codigoDeFallo(estado(e, empresa))).toBe(PROHIBIDO);
    }
  });

  it('no se borran', async () => {
    const m = await nuevoMaster();
    const a = await nuevaAgencia(m);
    expect(await codigoDeFallo(app.query('DELETE FROM agencia WHERE id = $1', [a]))).toBe(
      SIN_PERMISO,
    );
    expect(await codigoDeFallo(admin.query('DELETE FROM agencia WHERE id = $1', [a]))).toBe(
      PROHIBIDO,
    );
    expect(await codigoDeFallo(admin.query('DELETE FROM master WHERE id = $1', [m]))).toBe(
      PROHIBIDO,
    );
  });
});

describe('cuentas', () => {
  it('el saldo no se escribe directamente, ni al crear la cuenta', async () => {
    const banco = await cuenta('banco_respaldo');
    for (const cliente of [app, migracion, admin]) {
      const codigo = await codigoDeFallo(
        cliente.query('UPDATE cuenta SET saldo = 1000, version = version + 1 WHERE id = $1', [
          banco,
        ]),
      );
      expect([PROHIBIDO, SIN_PERMISO]).toContain(codigo);
    }
    expect(
      await codigoDeFallo(
        app.query(
          "INSERT INTO cuenta (tipo, cliente_id, saldo) VALUES ('cliente', gen_random_uuid(), 5)",
        ),
      ),
    ).toBe(SIN_PERMISO);
    expect(
      await codigoDeFallo(
        admin.query(
          "INSERT INTO cuenta (tipo, cliente_id, saldo) VALUES ('cliente', gen_random_uuid(), 5)",
        ),
      ),
    ).toBe(PROHIBIDO);
    expect(await codigoDeFallo(admin.query('DELETE FROM cuenta WHERE id = $1', [banco]))).toBe(
      PROHIBIDO,
    );
  });

  it('las cuentas únicas existen una sola vez y el titular corresponde al tipo', async () => {
    const { rows } = await admin.query<{ tipo: string; n: string }>(
      'SELECT tipo, count(*)::text AS n FROM cuenta WHERE num_nonnulls(master_id, agencia_id, cliente_id) = 0 GROUP BY tipo ORDER BY tipo',
    );
    expect(rows).toHaveLength(8);
    expect(rows.every((r) => r.n === '1')).toBe(true);
    expect(
      await codigoDeFallo(app.query("INSERT INTO cuenta (tipo) VALUES ('ingresos_send')")),
    ).toBe('23505');
    expect(await codigoDeFallo(app.query("INSERT INTO cuenta (tipo) VALUES ('master')"))).toBe(
      '23514',
    );
  });
});

describe('asientos y movimientos', () => {
  async function operacion(tipo = 'recarga_agente'): Promise<string> {
    const { rows } = await app.query<{ id: string }>(
      'INSERT INTO operacion (tipo) VALUES ($1) RETURNING id',
      [tipo],
    );
    return primera(rows).id;
  }

  async function asientoDirecto(
    movimientos: readonly [string, bigint][],
    tipo = 'recarga_agente',
  ): Promise<string | undefined> {
    const op = await operacion(tipo);
    await app.query('BEGIN');
    try {
      const { rows } = await app.query<{ id: string }>(
        "INSERT INTO asiento (operacion_id, tipo, clase) VALUES ($1, $2, 'apertura') RETURNING id",
        [op, tipo],
      );
      for (const [c, importe] of movimientos) {
        await app.query(
          'INSERT INTO movimiento (asiento_id, cuenta_id, importe) VALUES ($1, $2, $3)',
          [primera(rows).id, c, importe.toString()],
        );
      }
      await app.query('COMMIT');
      return primera(rows).id;
    } catch (error) {
      await app.query('ROLLBACK');
      throw error;
    }
  }

  it('un asiento descuadrado, o de un solo movimiento, falla al confirmar y no deja nada', async () => {
    const m = await nuevoMaster();
    const a = await nuevaAgencia(m);
    const [cm, ca] = [await cuenta('master', m), await cuenta('agente', a)];
    const antes = await admin.query('SELECT count(*) FROM asiento');
    // Falla en COMMIT, no antes: el disparador es diferido
    expect(
      await codigoDeFallo(
        asientoDirecto([
          [cm, -5n],
          [ca, 4n],
        ]),
      ),
    ).toBe(NO_CUADRA);
    expect(await codigoDeFallo(asientoDirecto([]))).toBe(NO_CUADRA);
    const despues = await admin.query('SELECT count(*) FROM asiento');
    expect(despues.rows).toEqual(antes.rows);
  });

  it('un movimiento que deja una cuenta en negativo falla', async () => {
    const m = await nuevoMaster();
    const a = await nuevaAgencia(m);
    const [cm, ca] = [await cuenta('master', m), await cuenta('agente', a)];
    expect(
      await codigoDeFallo(
        asientoDirecto([
          [cm, -5n],
          [ca, 5n],
        ]),
      ),
    ).toBe('23514');
  });

  it('un asiento cuadrado mueve los saldos, y después no se edita, no se borra ni crece', async () => {
    const m = await nuevoMaster();
    const a = await nuevaAgencia(m);
    const [banco, cm, ca, cc] = [
      await cuenta('banco_respaldo'),
      await cuenta('master', m),
      await cuenta('agente', a),
      await cuenta('comision_agencia', a),
    ];
    const op = await operacion('recarga_master');
    await app.query('BEGIN');
    const { rows } = await app.query<{ id: string }>(
      "INSERT INTO asiento (operacion_id, tipo, clase) VALUES ($1, 'recarga_master_banco', 'apertura') RETURNING id",
      [op],
    );
    const id = primera(rows).id;
    await app.query(
      'INSERT INTO movimiento (asiento_id, cuenta_id, importe) VALUES ($1, $2, -900), ($1, $3, 900)',
      [id, banco, cm],
    );
    await app.query('COMMIT');
    const saldo = await admin.query('SELECT saldo::text, version::text FROM cuenta WHERE id = $1', [
      cm,
    ]);
    expect(saldo.rows[0]).toEqual({ saldo: '900', version: '1' });

    for (const cliente of [app, admin]) {
      for (const sql of [
        `UPDATE asiento SET tipo = 'reinversion' WHERE id = '${id}'`,
        `DELETE FROM asiento WHERE id = '${id}'`,
        `UPDATE movimiento SET importe = 1 WHERE asiento_id = '${id}'`,
        `DELETE FROM movimiento WHERE asiento_id = '${id}'`,
        'TRUNCATE movimiento, asiento',
      ]) {
        expect([PROHIBIDO, SIN_PERMISO]).toContain(await codigoDeFallo(cliente.query(sql)));
      }
    }
    // Un asiento ya confirmado no recibe más movimientos, aunque cuadren
    await app.query('BEGIN');
    const codigo = await codigoDeFallo(
      app.query(
        'INSERT INTO movimiento (asiento_id, cuenta_id, importe) VALUES ($1, $2, -1), ($1, $3, 1)',
        [id, ca, cc],
      ),
    );
    await app.query('ROLLBACK');
    expect(codigo).toBe(PROHIBIDO);
  });

  it('la clase y la operación de un asiento son las de su tipo', async () => {
    const op = await operacion('recarga_agente');
    const insertar = (tipo: string, clase: string, operacionId = op) =>
      app.query('INSERT INTO asiento (operacion_id, tipo, clase) VALUES ($1, $2, $3)', [
        operacionId,
        tipo,
        clase,
      ]);
    expect(await codigoDeFallo(insertar('recarga_agente', 'cierre'))).toBe(PROHIBIDO);
    expect(await codigoDeFallo(insertar('reinversion', 'apertura'))).toBe(PROHIBIDO);
    // Un pago sin el envío, y devolver la comisión sin anulación
    const envio = await operacion('envio_agencia');
    expect(await codigoDeFallo(insertar('pago_envio_agencia', 'cierre', envio))).toBe(PROHIBIDO);
    expect(
      await codigoDeFallo(insertar('devolver_comision_agencia', 'devolver_comision', envio)),
    ).toBe(PROHIBIDO);
    const reembolso = await operacion('reembolso_master');
    expect(await codigoDeFallo(insertar('transferencia_devuelta', 'devuelta', reembolso))).toBe(
      PROHIBIDO,
    );
  });
});
