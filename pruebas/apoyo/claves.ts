/** Claves públicas, solo para pruebas: nunca protegen datos reales. */
export const CLAVES_DE_PRUEBA: Readonly<Record<string, string>> = {
  CLAVE_CIFRADO_DATOS: Buffer.alloc(32, 7).toString('base64'),
  CLAVE_CIFRADO_ID: '1',
};
