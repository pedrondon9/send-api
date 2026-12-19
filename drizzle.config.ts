import { defineConfig } from 'drizzle-kit';

// Solo genera archivos: no se conecta a ninguna base. Las migraciones las aplica `pnpm migrar`.
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/infra/base-de-datos/esquema.ts',
  out: './migraciones',
});
