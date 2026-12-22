import eslint from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';
import importesSinNumber from './herramientas/eslint/importes-sin-number.js';

const MATH_RANDOM = 'Math.random es predecible (F20). Usa node:crypto.';

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'pruebas/casos-lint/', 'pruebas/casos-dependencias/'] },
  eslint.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: MATH_RANDOM },
      ],
      'no-restricted-syntax': [
        'error',
        {
          // globalThis.Math.random y parecidos, que la regla anterior no ve
          selector:
            'MemberExpression[object.type="MemberExpression"][object.property.name="Math"][property.name="random"]',
          message: MATH_RANDOM,
        },
      ],
    },
  },
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { propias: { rules: { 'importes-sin-number': importesSinNumber } } },
    rules: {
      'propias/importes-sin-number': 'error',
      '@typescript-eslint/ban-ts-comment': [
        'error',
        { 'ts-ignore': 'allow-with-description', 'ts-expect-error': 'allow-with-description' },
      ],
      // NestJS declara como clases sus opciones, pero se le pasan como objetos
      '@typescript-eslint/no-unsafe-class-instance-assignment': 'off',
      // Los módulos de NestJS son clases sin contenido
      '@typescript-eslint/no-extraneous-class': ['error', { allowWithDecorator: true }],
    },
  },
  {
    // El dinero del dominio es bigint: nada de convertir a number ni de redondear con Math
    files: ['src/dominio/**/*.ts'],
    ignores: ['**/*.prueba.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'parseInt', message: 'En src/dominio, los importes son bigint.' },
        { name: 'parseFloat', message: 'En src/dominio, los importes son bigint.' },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'CallExpression[callee.name="Number"], NewExpression[callee.name="Number"]',
          message: 'En src/dominio no se convierte a number: los importes son bigint.',
        },
        {
          // Number.parseInt, globalThis.parseFloat...
          selector: 'MemberExpression[property.name=/^parse(Int|Float)$/]',
          message: 'En src/dominio, los importes son bigint.',
        },
        {
          // También cubre Math.random y globalThis.Math.random (F20)
          selector: 'Identifier[name="Math"]',
          message: 'En src/dominio no se usa Math: el redondeo es entero, con bigint.',
        },
      ],
    },
  },
  {
    files: ['**/*.js'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
  },
  prettier,
);
