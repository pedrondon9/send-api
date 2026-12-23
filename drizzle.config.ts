import { defineConfig } from 'drizzle-kit';

// Solo genera archivos: no se conecta a ninguna base. Las migraciones las aplica `pnpm migrar`.
export default defineConfig({
  dialect: 'postgresql',
  // Cada módulo define sus tablas en `tablas.ts`; infra, solo las que no son de un módulo
  schema: ['./src/modulos/*/tablas.ts', './src/infra/*/tablas.ts'],
  out: './migraciones',
});
