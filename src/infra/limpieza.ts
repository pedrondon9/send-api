import { sql } from 'drizzle-orm';
import type { BaseDeDatos } from './base-de-datos/base-de-datos.js';
import { borrarClavesCaducadas } from './idempotencia/servicio.js';

/**
 * Borra lo que ya no sirve: claves de idempotencia y códigos caducados, contadores viejos y
 * sesiones cerradas. Nada financiero ni de auditoría. Se ejecuta cada hora.
 */
export async function limpiar(base: BaseDeDatos): Promise<void> {
  await borrarClavesCaducadas(base.consultas);
  const sentencias = [
    sql`DELETE FROM entrada_pendiente WHERE caduca_en <= now() - interval '1 day'`,
    // Los límites diarios de SMS cuentan las últimas 24 horas
    sql`DELETE FROM codigo_verificacion c WHERE c.creado_en <= now() - interval '2 days'
      AND NOT EXISTS (SELECT 1 FROM entrada_pendiente e WHERE e.codigo_id = c.id)`,
    // Un bloqueo se olvida a las 24 horas sin fallos desde que terminó, y dura 24 como mucho
    sql`DELETE FROM intento_acceso WHERE ultimo_fallo <= now() - interval '3 days'`,
    sql`DELETE FROM dispositivo WHERE reconocido_hasta <= now()`,
    sql`DELETE FROM sesion WHERE least(cerrada_en, inactiva_desde, caduca_en) <= now() - interval '30 days'`,
    sql`DELETE FROM mensaje_salida WHERE terminado_en <= now() - interval '30 days'`,
    sql`DELETE FROM sms_simulado WHERE enviado_en <= now() - interval '7 days'`,
  ];
  for (const sentencia of sentencias) await base.consultas.execute(sentencia);
}
