import { customType, timestamp } from 'drizzle-orm/pg-core';

/** Tipos de columna que repiten varias tablas. */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});

export const inet = customType<{ data: string; driverData: string }>({ dataType: () => 'inet' });

export const momento = (nombre: string) => timestamp(nombre, { withTimezone: true });
