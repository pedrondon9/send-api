// Se carga antes de cada archivo de pruebas. Ninguna debe poder alcanzar una base real por error.
delete process.env['BD_URL_APLICACION'];
delete process.env['BD_URL_MIGRACION'];
