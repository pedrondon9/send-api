/** Vigila las dependencias entre carpetas y módulos. Reglas en docs/03-arquitectura.md. */
/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      name: 'dominio-puro',
      comment: 'src/dominio no importa nada de fuera, tampoco paquetes ni módulos de Node.',
      severity: 'error',
      from: { path: '^src/dominio/' },
      to: { pathNot: '^src/dominio/' },
    },
    {
      name: 'contratos-sin-infraestructura',
      comment: 'Los contratos solo usan Zod y el dominio.',
      severity: 'error',
      from: { path: '^src/contratos/' },
      to: { pathNot: ['^src/(contratos|dominio)/', 'node_modules/zod/'] },
    },
    {
      name: 'infra-sin-modulos',
      comment: 'La infraestructura no conoce los módulos de negocio.',
      severity: 'error',
      from: { path: '^src/infra/' },
      to: { path: '^src/modulos/' },
    },
    {
      name: 'modulos-por-su-indice',
      comment: 'Un módulo usa otro solo por su index.ts, nunca sus archivos internos.',
      severity: 'error',
      from: { path: '^src/modulos/([^/]+)/' },
      to: { path: '^src/modulos/([^/]+)/', pathNot: ['^src/modulos/$1/', '/index\\.ts$'] },
    },
    {
      name: 'sin-ciclos',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'sin-resolver',
      severity: 'error',
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: 'produccion-sin-dependencias-de-desarrollo',
      severity: 'error',
      from: { path: '^src/' },
      to: { dependencyTypes: ['npm-dev'], dependencyTypesNot: ['type-only'] },
    },
  ],
  options: {
    exclude: { path: '\\.prueba\\.ts$' },
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['import', 'types'] },
  },
};
