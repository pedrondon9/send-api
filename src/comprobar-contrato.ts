import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { comprobarCompatibilidad, type Cambio } from './contratos/compatibilidad.js';
import { contrato, documentosDelContrato, textoDelContrato } from './contratos/exportacion.js';

/**
 * `pnpm contrato:comprobar [--publicar]` (`docs/10`, «Publicar una versión»):
 * 1. Los archivos de `contrato/` coinciden con lo que generan los esquemas.
 * 2. Respecto a `contrato/publicado/openapi.json`, la versión sube lo que exigen los cambios.
 * Con `--publicar`, si todo está bien, guarda el contrato actual como el publicado.
 */
const CARPETA = 'contrato';
const PUBLICADO = join(CARPETA, 'publicado', 'openapi.json');
const publicar = process.argv.includes('--publicar');

function escribir(linea: string): void {
  process.stdout.write(`${linea}\n`);
}

function listar(cambios: readonly Cambio[]): void {
  for (const nivel of ['mayor', 'menor', 'parche'] as const) {
    const delNivel = cambios.filter((c) => c.nivel === nivel);
    if (delNivel.length === 0) continue;
    escribir(`  ${nivel} (${String(delNivel.length)}):`);
    for (const c of delNivel) escribir(`    ${c.donde ? `${c.donde}: ` : ''}${c.que}`);
  }
}

let correcto = true;

const desfasados = documentosDelContrato().filter(([archivo, texto]) => {
  const ruta = join(CARPETA, archivo);
  return !existsSync(ruta) || readFileSync(ruta, 'utf8') !== texto;
});
if (desfasados.length > 0) {
  correcto = false;
  escribir(`No coinciden con los esquemas: ${desfasados.map(([a]) => a).join(', ')}`);
  escribir('Ejecuta pnpm contrato:exportar y revisa el cambio.');
} else {
  escribir('Los cuatro archivos coinciden con los esquemas.');
}

const actual = contrato();
if (existsSync(PUBLICADO)) {
  const publicado = JSON.parse(readFileSync(PUBLICADO, 'utf8')) as Record<string, unknown>;
  const veredicto = comprobarCompatibilidad(publicado, actual);
  escribir(`${veredicto.valido ? 'Compatible' : 'No compatible'}: ${veredicto.motivo}`);
  listar(veredicto.cambios);
  if (!veredicto.valido) correcto = false;
} else {
  escribir(`No hay versión publicada en ${PUBLICADO}: no hay nada con que comparar.`);
}

if (!correcto) {
  process.exitCode = 1;
} else if (publicar) {
  mkdirSync(dirname(PUBLICADO), { recursive: true });
  writeFileSync(PUBLICADO, textoDelContrato(actual));
  escribir(`Publicada la versión ${actual.info.version} en ${PUBLICADO}.`);
}
