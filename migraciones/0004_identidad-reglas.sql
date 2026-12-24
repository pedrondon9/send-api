-- Reglas, permisos y datos iniciales de la fase 05 (docs/04, docs/06 y decisiones 72 a 82).

-- ─── Idempotencia: cada clave es de un usuario ───────────────────────────────────────────
-- Antes de la fase 05 no había usuarios: una clave guardada solo puede ser de una prueba local
DELETE FROM idempotencia WHERE NOT EXISTS (SELECT 1 FROM usuario u WHERE u.id = usuario_id);
--> statement-breakpoint
ALTER TABLE idempotencia ADD CONSTRAINT idempotencia_usuario_id_usuario_id_fk
  FOREIGN KEY (usuario_id) REFERENCES usuario (id);
--> statement-breakpoint

-- ─── Lo que no se borra ni se edita ──────────────────────────────────────────────────────
CREATE TRIGGER auditoria_sin_cambios BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER auditoria_sin_vaciar BEFORE TRUNCATE ON auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER vinculo_sin_cambios BEFORE UPDATE OR DELETE ON vinculo_cuentas
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER vinculo_sin_vaciar BEFORE TRUNCATE ON vinculo_cuentas
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER usuario_sin_borrar BEFORE DELETE ON usuario
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER usuario_sin_vaciar BEFORE TRUNCATE ON usuario
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER agencia_usuario_sin_cambios BEFORE UPDATE OR DELETE ON agencia_usuario
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint

-- El tipo de una cuenta, quién la creó y la marca del comando del servidor no cambian: de ellos
-- dependen los permisos y la regla de los 30 días
CREATE FUNCTION usuario_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.tipo, NEW.creado_por, NEW.creado_con_comando, NEW.creado_en)
    IS DISTINCT FROM (OLD.id, OLD.tipo, OLD.creado_por, OLD.creado_con_comando, OLD.creado_en) THEN
    RAISE EXCEPTION 'El tipo y el origen de un usuario no cambian' USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER usuario_origen_fijo BEFORE UPDATE ON usuario
  FOR EACH ROW EXECUTE FUNCTION usuario_cambio();
--> statement-breakpoint

-- El usuario de un master es de tipo master, y el de un punto de venta, agente
CREATE FUNCTION titular_del_tipo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.usuario_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM usuario WHERE id = NEW.usuario_id AND tipo = TG_ARGV[0]
  ) THEN
    RAISE EXCEPTION 'El titular de % no es de tipo %', TG_TABLE_NAME, TG_ARGV[0] USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER master_titular BEFORE INSERT OR UPDATE OF usuario_id ON master
  FOR EACH ROW EXECUTE FUNCTION titular_del_tipo('master');
--> statement-breakpoint
CREATE TRIGGER agencia_titular BEFORE INSERT ON agencia_usuario
  FOR EACH ROW EXECUTE FUNCTION titular_del_tipo('agente');
--> statement-breakpoint

-- ─── Permisos de la aplicación ───────────────────────────────────────────────────────────
GRANT SELECT, INSERT ON usuario, vinculo_cuentas, auditoria, agencia_usuario TO api_aplicacion;
--> statement-breakpoint
GRANT UPDATE (nombre, telefono_acceso, rol, contrasena_hash, estado) ON usuario TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT ON ciudad TO api_aplicacion;
--> statement-breakpoint
GRANT UPDATE (titular) ON master TO api_aplicacion;
--> statement-breakpoint
GRANT UPDATE (direccion, horario, telefono_publico) ON agencia TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON credencial_pin, segundo_factor, codigo_recuperacion,
  dispositivo, intento_acceso, entrada_pendiente, sesion, codigo_verificacion, mensaje_salida,
  sms_simulado TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON espera_salidas, invitacion, usuario_bloqueo, alerta TO api_aplicacion;
--> statement-breakpoint

-- ─── Ciudades iniciales (decisión 79) ────────────────────────────────────────────────────
INSERT INTO ciudad (nombre, region) VALUES
  ('Bata', 'continental'), ('Ebebiyín', 'continental'), ('Mongomo', 'continental'),
  ('Evinayong', 'continental'), ('Aconibe', 'continental'), ('Añisok', 'continental'),
  ('Mbini', 'continental'), ('Kogo', 'continental'), ('Niefang', 'continental'),
  ('Nsork', 'continental'), ('Mikomeseng', 'continental'), ('Ciudad de la Paz', 'continental'),
  ('Malabo', 'insular'), ('Luba', 'insular'), ('Baney', 'insular'), ('Riaba', 'insular'),
  ('San Antonio de Palé', 'insular');
