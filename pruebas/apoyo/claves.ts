/** Claves públicas y orígenes, solo para pruebas: nunca protegen datos reales. */
export const CLAVES_DE_PRUEBA: Readonly<Record<string, string>> = {
  CLAVE_CIFRADO_DATOS: Buffer.alloc(32, 7).toString('base64'),
  CLAVE_CIFRADO_ID: '1',
  CLAVE_SESION: Buffer.alloc(32, 11).toString('base64'),
  CLAVE_PIN: Buffer.alloc(32, 12).toString('base64'),
  CLAVE_HMAC_CODIGOS: Buffer.alloc(32, 13).toString('base64'),
  ORIGEN_CLIENTE: 'https://cliente.ejemplo',
  ORIGEN_AGENTE: 'https://agente.ejemplo',
  ORIGEN_ADMIN: 'https://admin.ejemplo',
};
