import type { ClientConfig } from 'pg';
import type { ConfiguracionDeBase } from '../configuracion/configuracion.js';

/** Opciones comunes de toda conexión. Nunca se pasa la URL a `pg`: cambiaría el TLS. */
export function opcionesDeConexion(base: ConfiguracionDeBase): ClientConfig {
  const { conexion } = base;
  return {
    host: conexion.host,
    port: conexion.puerto,
    user: conexion.usuario,
    password: conexion.contrasena,
    database: conexion.baseDeDatos,
    connectionTimeoutMillis: base.esperaConexionMs,
    lock_timeout: base.esperaBloqueoMs,
    keepAlive: true,
    ssl: conexion.tls
      ? {
          // Explícito, para que NODE_TLS_REJECT_UNAUTHORIZED no pueda apagarlo.
          // Con él, Node comprueba también el nombre del servidor.
          rejectUnauthorized: true,
          minVersion: 'TLSv1.2',
          ...(base.ca ? { ca: [...base.ca] } : {}),
        }
      : false,
  };
}
