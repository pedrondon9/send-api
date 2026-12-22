import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Se mide con --coverage, que usa `pnpm prueba`: el dominio exige cobertura completa
    coverage: {
      provider: 'v8',
      include: ['src/dominio/**/*.ts'],
      exclude: ['**/*.prueba.ts'],
      reporter: ['text-summary', 'text'],
      skipFull: true,
      thresholds: { branches: 100, functions: 100, lines: 100, statements: 100 },
    },
    projects: [
      {
        test: {
          name: 'unitarias',
          include: ['src/**/*.prueba.ts', 'pruebas/unitarias/**/*.prueba.ts'],
          setupFiles: ['pruebas/apoyo/sin-base-externa.ts', 'pruebas/apoyo/propiedades.ts'],
          testTimeout: 60_000,
        },
      },
      {
        test: {
          name: 'integracion',
          include: ['pruebas/integracion/**/*.prueba.ts'],
          setupFiles: ['pruebas/apoyo/sin-base-externa.ts'],
          testTimeout: 60_000,
          hookTimeout: 300_000,
          maxWorkers: 2,
        },
      },
    ],
  },
});
