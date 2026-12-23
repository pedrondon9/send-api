import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BaseDeDatos } from '../../src/infra/base-de-datos/base-de-datos.js';
import { crearCertificados } from '../apoyo/certificados.js';
import { contenedorDePostgres, ejecutar, levantarApi, urlDe } from '../apoyo/postgres.js';
import { CLAVES_DE_PRUEBA } from '../apoyo/claves.js';

// El script corre como el usuario postgres, así que la clave queda a su nombre.
// Sin `hostssl`, una conexión sin cifrar también entraría y la prueba no demostraría nada.
const ACTIVAR_TLS = `
cp /tls/servidor.pem /tls/servidor.key "$PGDATA"
chmod 600 "$PGDATA/servidor.key"
cat >> "$PGDATA/postgresql.conf" <<FIN
ssl = on
ssl_cert_file = 'servidor.pem'
ssl_key_file = 'servidor.key'
FIN
sed -i 's/^host all all all/hostssl all all all/' "$PGDATA/pg_hba.conf"
`;

let conTls: StartedPostgreSqlContainer;
let carpeta: string;
let caBuena: string;
let caAjena: string;

beforeAll(async () => {
  const certificados = await crearCertificados('localhost');
  carpeta = mkdtempSync(join(tmpdir(), 'tls-'));
  caBuena = join(carpeta, 'ca.pem');
  caAjena = join(carpeta, 'otra-ca.pem');
  writeFileSync(caBuena, certificados.ca);
  writeFileSync(caAjena, (await crearCertificados('localhost')).ca);
  conTls = await contenedorDePostgres()
    .withCopyContentToContainer([
      { content: certificados.certificado, target: '/tls/servidor.pem' },
      { content: certificados.clave, target: '/tls/servidor.key' },
      { content: ACTIVAR_TLS, target: '/docker-entrypoint-initdb.d/20-tls.sh' },
    ])
    .start();
});

afterAll(async () => {
  await conTls.stop();
  rmSync(carpeta, { recursive: true, force: true });
});

function variables(
  proceso: 'api' | 'migracion',
  ca: string | undefined,
  servidor = 'localhost',
  contenedor = conTls,
): Record<string, string> {
  const url = new URL(
    urlDe(contenedor, proceso === 'migracion' ? 'api_migracion' : 'api_aplicacion'),
  );
  url.hostname = servidor;
  url.searchParams.set('sslmode', 'verify-full');
  return {
    APP_NAME: 'Prueba',
    ENTORNO: 'ensayo',
    [proceso === 'migracion' ? 'BD_URL_MIGRACION' : 'BD_URL_APLICACION']: url.href,
    ...(ca === undefined ? {} : { BD_CA_ARCHIVO: ca }),
    ...CLAVES_DE_PRUEBA,
  };
}

it('con la CA correcta migra, conecta cifrado y está lista', async () => {
  const { codigo, salida } = await ejecutar('migrar', variables('migracion', caBuena));
  expect(salida).toContain('Migraciones al día');
  expect(codigo).toBe(0);

  const { api, url } = await levantarApi(variables('api', caBuena));
  try {
    expect((await fetch(`${url}/listo`)).status).toBe(200);
    const { rows } = await api
      .get(BaseDeDatos)
      .consultas.execute(sql`SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()`);
    expect(rows).toEqual([{ ssl: true }]);
  } finally {
    await api.close();
  }
});

describe('no conecta', () => {
  it.each([
    ['con otra CA', () => caAjena, 'localhost', 'CERT_SIGNATURE_FAILURE'],
    ['con las CA del sistema', () => undefined, 'localhost', 'UNABLE_TO_|SELF_SIGNED'],
    ['con otro nombre de servidor', () => caBuena, '127.0.0.1', 'ERR_TLS_CERT_ALTNAME_INVALID'],
  ])('%s, ni siquiera con NODE_TLS_REJECT_UNAUTHORIZED=0', async (_, ca, servidor, motivo) => {
    for (const extra of [{}, { NODE_TLS_REJECT_UNAUTHORIZED: '0' }]) {
      const migracion = await ejecutar('migrar', {
        ...variables('migracion', ca(), servidor),
        ...extra,
      });
      expect(migracion.codigo).toBe(1);
      expect(migracion.salida).toMatch(new RegExp(motivo));
      expect(migracion.salida).not.toContain('solo-pruebas');
    }

    const { api, url, lineas } = await levantarApi(variables('api', ca(), servidor));
    try {
      expect((await fetch(`${url}/listo`)).status).toBe(503);
      expect(lineas.join('')).toMatch(new RegExp(motivo));
      expect(lineas.join('')).not.toContain('solo-pruebas');
    } finally {
      await api.close();
    }
  });

  it('con un servidor que no ofrece TLS', async () => {
    const sinTls = await contenedorDePostgres().start();
    try {
      const { codigo, salida } = await ejecutar(
        'migrar',
        variables('migracion', caBuena, 'localhost', sinTls),
      );
      expect(codigo).toBe(1);
      expect(salida).toContain('does not support SSL');
    } finally {
      await sinTls.stop();
    }
  });
});
