import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { crearTrabajador, type Senal } from '../../src/crear-trabajador.js';
import { leerConfiguracion } from '../../src/infra/configuracion/configuracion.js';
import { crearRegistro } from '../../src/infra/registros/registro.js';
import { conCliente, contenedorDePostgres, ejecutar, variablesDe } from '../apoyo/postgres.js';

let contenedor: StartedPostgreSqlContainer;

beforeAll(async () => {
  contenedor = await contenedorDePostgres().start();
  await ejecutar('migrar', variablesDe(contenedor));
});

afterAll(() => contenedor.stop());

async function conexionesAbiertas(): Promise<number> {
  const { rows } = await conCliente(contenedor, 'postgres', (c) =>
    c.query("SELECT 1 FROM pg_stat_activity WHERE usename = 'api_aplicacion'"),
  );
  return rows.length;
}

it.each<Senal>(['SIGTERM', 'SIGINT'])(
  'con %s para el latido y cierra sus conexiones',
  async (senal) => {
    const lineas: string[] = [];
    const registro = crearRegistro('prueba', { write: (l) => void lineas.push(l) });
    const senales = new EventEmitter();
    const intervalos = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout');

    const antes = intervalos().length;
    const { parado } = await crearTrabajador(
      leerConfiguracion('trabajador', variablesDe(contenedor)),
      registro,
      senales,
    );
    expect(intervalos().length).toBe(antes + 1);

    senales.emit(senal);
    senales.emit(senal);
    await parado;
    expect(intervalos().length).toBe(antes);
    expect(lineas.filter((l) => l.includes('Trabajador parado'))).toHaveLength(1);
    await expect.poll(conexionesAbiertas).toBe(0);
  },
);

// En Windows, enviar una señal a otro proceso lo termina sin avisarle
it.skipIf(process.platform === 'win32')(
  'el programa compilado sale con 0 al recibir SIGTERM',
  async () => {
    const proceso = spawn(process.execPath, ['dist/trabajador.js'], {
      env: variablesDe(contenedor),
    });
    let salida = '';
    const enMarcha = Promise.withResolvers<undefined>();
    const leer = (trozo: Buffer): void => {
      salida += trozo.toString();
      if (salida.includes('Trabajador en marcha')) enMarcha.resolve(undefined);
    };
    proceso.stdout.on('data', leer);
    proceso.stderr.on('data', leer);
    const fin = new Promise<{ codigo: number | null; senal: string | null }>((resolver) => {
      proceso.once('close', (codigo, senal) => {
        resolver({ codigo, senal });
      });
    });

    await enMarcha.promise;
    const inicio = performance.now();
    proceso.kill('SIGTERM');
    expect(await fin).toEqual({ codigo: 0, senal: null });
    expect(performance.now() - inicio).toBeLessThan(5000);
    expect(salida).toContain('Trabajador parado');
    expect(salida).not.toContain('"nivel":"error"');
  },
);
