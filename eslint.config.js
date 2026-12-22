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
    files: ['**/*.js'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly' } },
  },
  prettier,
);
