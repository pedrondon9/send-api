-- La API comprueba en /listo si faltan migraciones: necesita leer esta tabla, y nada más de ella
GRANT USAGE ON SCHEMA drizzle TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT ON drizzle.__drizzle_migrations TO api_aplicacion;
