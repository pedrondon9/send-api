import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unitarias',
          include: ['src/**/*.prueba.ts', 'pruebas/unitarias/**/*.prueba.ts'],
          setupFiles: ['pruebas/apoyo/sin-base-externa.ts'],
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
