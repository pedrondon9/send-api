import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { documentosDelContrato } from './contratos/exportacion.js';

/** `pnpm contrato:exportar [carpeta]`: escribe los cuatro archivos del contrato. */
const carpeta = process.argv[2] ?? 'contrato';
mkdirSync(carpeta, { recursive: true });
for (const [archivo, contenido] of documentosDelContrato()) {
  writeFileSync(join(carpeta, archivo), contenido);
}
