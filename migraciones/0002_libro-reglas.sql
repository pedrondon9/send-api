-- Reglas del libro que la base impone por sí misma (docs/04, «Restricciones en la base»).
-- Los errores propios usan SQLSTATE 23001 (restrict_violation) para un cambio prohibido y
-- 23514 (check_violation) para un asiento que no cuadra.

-- ─── Nada financiero se edita ni se borra ─────────────────────────────────────────────────
CREATE FUNCTION rechazar_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La tabla % no admite %', TG_TABLE_NAME, TG_OP USING ERRCODE = '23001';
END
$$;
--> statement-breakpoint
CREATE TRIGGER asiento_sin_cambios BEFORE UPDATE OR DELETE ON asiento
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER asiento_sin_vaciar BEFORE TRUNCATE ON asiento
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER movimiento_sin_cambios BEFORE UPDATE OR DELETE ON movimiento
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER movimiento_sin_vaciar BEFORE TRUNCATE ON movimiento
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER cuenta_sin_borrar BEFORE DELETE ON cuenta
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER cuenta_sin_vaciar BEFORE TRUNCATE ON cuenta
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER operacion_sin_borrar BEFORE DELETE ON operacion
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER operacion_sin_vaciar BEFORE TRUNCATE ON operacion
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER master_sin_borrar BEFORE DELETE ON master
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER master_sin_vaciar BEFORE TRUNCATE ON master
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER agencia_sin_borrar BEFORE DELETE ON agencia
  FOR EACH ROW EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint
CREATE TRIGGER agencia_sin_vaciar BEFORE TRUNCATE ON agencia
  FOR EACH STATEMENT EXECUTE FUNCTION rechazar_cambio();
--> statement-breakpoint

-- ─── Master: la marca de la empresa y la baja no tienen vuelta atrás ──────────────────────
CREATE FUNCTION master_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.es_empresa IS DISTINCT FROM OLD.es_empresa THEN
    RAISE EXCEPTION 'La marca es_empresa de un master no cambia' USING ERRCODE = '23001';
  END IF;
  IF NEW.estado IS DISTINCT FROM OLD.estado THEN
    IF OLD.estado = 'desactivada' THEN
      RAISE EXCEPTION 'Un master desactivado no cambia de estado' USING ERRCODE = '23001';
    END IF;
    IF OLD.estado = 'en_liquidacion' AND NEW.estado <> 'desactivada' THEN
      RAISE EXCEPTION 'De en_liquidacion solo se pasa a desactivada' USING ERRCODE = '23001';
    END IF;
    IF NEW.es_empresa AND NEW.estado IN ('en_liquidacion', 'desactivada') THEN
      RAISE EXCEPTION 'El master de la empresa no se liquida ni se da de baja'
        USING ERRCODE = '23001';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER master_reglas BEFORE UPDATE ON master
  FOR EACH ROW EXECUTE FUNCTION master_cambio();
--> statement-breakpoint
CREATE FUNCTION master_nuevo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.es_empresa AND NEW.estado IN ('en_liquidacion', 'desactivada') THEN
    RAISE EXCEPTION 'El master de la empresa no se liquida ni se da de baja'
      USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER master_nuevo BEFORE INSERT ON master
  FOR EACH ROW EXECUTE FUNCTION master_nuevo();
--> statement-breakpoint

-- ─── Agencia: su master no cambia nunca ───────────────────────────────────────────────────
CREATE FUNCTION agencia_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.master_id IS DISTINCT FROM OLD.master_id THEN
    RAISE EXCEPTION 'El master de una agencia no cambia' USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER agencia_reglas BEFORE UPDATE ON agencia
  FOR EACH ROW EXECUTE FUNCTION agencia_cambio();
--> statement-breakpoint

-- ─── Operación: su tipo no cambia ─────────────────────────────────────────────────────────
CREATE FUNCTION operacion_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.tipo IS DISTINCT FROM OLD.tipo
     OR NEW.creada_en IS DISTINCT FROM OLD.creada_en THEN
    RAISE EXCEPTION 'El tipo de una operación no cambia' USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER operacion_reglas BEFORE UPDATE ON operacion
  FOR EACH ROW EXECUTE FUNCTION operacion_cambio();
--> statement-breakpoint

-- ─── Cuentas: nacen a cero y su saldo solo lo cambia un movimiento ────────────────────────
CREATE FUNCTION cuenta_nueva() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.saldo <> 0 OR NEW.version <> 0 THEN
    RAISE EXCEPTION 'Una cuenta nace con saldo 0' USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER cuenta_nueva BEFORE INSERT ON cuenta
  FOR EACH ROW EXECUTE FUNCTION cuenta_nueva();
--> statement-breakpoint
-- Solo el disparador de movimiento (profundidad 2) actualiza una cuenta, y solo su saldo
CREATE FUNCTION cuenta_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'El saldo de una cuenta solo cambia con un movimiento'
      USING ERRCODE = '23001';
  END IF;
  IF (NEW.id, NEW.tipo, NEW.master_id, NEW.agencia_id, NEW.cliente_id, NEW.creada_en)
     IS DISTINCT FROM (OLD.id, OLD.tipo, OLD.master_id, OLD.agencia_id, OLD.cliente_id, OLD.creada_en)
     OR NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Una cuenta no cambia de tipo ni de titular' USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER cuenta_reglas BEFORE UPDATE ON cuenta
  FOR EACH ROW EXECUTE FUNCTION cuenta_cambio();
--> statement-breakpoint
CREATE FUNCTION movimiento_aplicar() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Un asiento solo recibe movimientos en la transacción que lo crea
  IF NOT EXISTS (
    SELECT 1 FROM asiento WHERE id = NEW.asiento_id AND xmin = pg_current_xact_id()::xid
  ) THEN
    RAISE EXCEPTION 'Un asiento ya confirmado no admite movimientos' USING ERRCODE = '23001';
  END IF;
  UPDATE cuenta SET saldo = saldo + NEW.importe, version = version + 1 WHERE id = NEW.cuenta_id;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER movimiento_aplicar AFTER INSERT ON movimiento
  FOR EACH ROW EXECUTE FUNCTION movimiento_aplicar();
--> statement-breakpoint
-- Las cuentas de un master y de una agencia nacen con ellos: ninguna operación las inserta
CREATE FUNCTION master_cuentas() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO cuenta (tipo, master_id)
    SELECT t, NEW.id
    FROM unnest(ARRAY['master', 'comision_master', 'reembolsos_reservados', 'fondos_por_devolver']) t;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER master_cuentas AFTER INSERT ON master
  FOR EACH ROW EXECUTE FUNCTION master_cuentas();
--> statement-breakpoint
CREATE FUNCTION agencia_cuentas() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO cuenta (tipo, agencia_id)
    SELECT t, NEW.id
    FROM unnest(ARRAY['agente', 'comision_agencia', 'incidencias_reservadas']) t;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER agencia_cuentas AFTER INSERT ON agencia
  FOR EACH ROW EXECUTE FUNCTION agencia_cuentas();
--> statement-breakpoint

-- ─── Asientos: clase, operación y orden de los pasos ──────────────────────────────────────
CREATE FUNCTION clase_de_asiento(tipo text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE tipo
    WHEN 'envio_agencia' THEN 'apertura'
    WHEN 'envio_app' THEN 'apertura'
    WHEN 'pago_envio_agencia' THEN 'cierre'
    WHEN 'pago_envio_app' THEN 'cierre'
    WHEN 'anulacion_envio_agente' THEN 'cierre'
    WHEN 'anulacion_envio_central' THEN 'cierre'
    WHEN 'anulacion_envio_app' THEN 'cierre'
    WHEN 'devolver_comision_agencia' THEN 'devolver_comision'
    WHEN 'devolver_comision_app' THEN 'devolver_comision'
    WHEN 'recarga_monedero' THEN 'apertura'
    WHEN 'retiro_reserva' THEN 'apertura'
    WHEN 'retiro_pago' THEN 'cierre'
    WHEN 'entrega_devolucion' THEN 'entrega'
    WHEN 'incidencia_abrir' THEN 'abrir'
    WHEN 'incidencia_completar' THEN 'completar'
    WHEN 'incidencia_a_favor_de_quien_reclama' THEN 'resolver'
    WHEN 'incidencia_a_favor_de_la_agencia' THEN 'resolver'
    WHEN 'recarga_master_banco' THEN 'apertura'
    WHEN 'recarga_tesoreria' THEN 'apertura'
    WHEN 'recarga_agente' THEN 'apertura'
    WHEN 'retirada_agente' THEN 'apertura'
    WHEN 'recogida_comision' THEN 'apertura'
    WHEN 'comision_a_saldo' THEN 'apertura'
    WHEN 'reembolso_peticion' THEN 'apertura'
    WHEN 'reembolso_aprobacion' THEN 'cierre'
    WHEN 'transferencia_devuelta' THEN 'devuelta'
    WHEN 'compensacion_reclamacion' THEN 'apertura'
    WHEN 'reinversion' THEN 'apertura'
    WHEN 'aportacion_capital' THEN 'apertura'
    WHEN 'salida_central_peticion' THEN 'apertura'
    WHEN 'salida_central_transferencia' THEN 'cierre'
  END
$$;
--> statement-breakpoint
-- Los tipos de operación en los que cabe cada tipo de asiento
CREATE FUNCTION operaciones_de_asiento(tipo text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN tipo IN ('envio_agencia', 'pago_envio_agencia', 'anulacion_envio_agente',
                  'anulacion_envio_central', 'devolver_comision_agencia')
      THEN ARRAY['envio_agencia']
    WHEN tipo IN ('envio_app', 'pago_envio_app', 'anulacion_envio_app', 'devolver_comision_app')
      THEN ARRAY['envio_app']
    WHEN tipo IN ('entrega_devolucion', 'incidencia_abrir', 'incidencia_completar',
                  'incidencia_a_favor_de_quien_reclama', 'incidencia_a_favor_de_la_agencia')
      THEN ARRAY['envio_agencia', 'envio_app']
    WHEN tipo = 'recarga_monedero' THEN ARRAY['recarga_monedero']
    WHEN tipo IN ('retiro_reserva', 'retiro_pago') THEN ARRAY['retiro_monedero']
    WHEN tipo = 'recarga_master_banco' THEN ARRAY['recarga_master']
    WHEN tipo = 'recarga_tesoreria' THEN ARRAY['recarga_interna']
    WHEN tipo IN ('recarga_agente', 'retirada_agente', 'recogida_comision', 'comision_a_saldo',
                  'compensacion_reclamacion', 'reinversion', 'aportacion_capital')
      THEN ARRAY[tipo]
    WHEN tipo IN ('reembolso_peticion', 'reembolso_aprobacion')
      THEN ARRAY['reembolso_master', 'comision_efectivo']
    WHEN tipo IN ('salida_central_peticion', 'salida_central_transferencia')
      THEN ARRAY['devolucion_capital', 'retirada_ganancias', 'pago_iva', 'devolucion_fondos']
    WHEN tipo = 'transferencia_devuelta'
      THEN ARRAY['reembolso_master', 'comision_efectivo', 'devolucion_capital',
                 'retirada_ganancias', 'pago_iva', 'devolucion_fondos']
  END
$$;
--> statement-breakpoint
CREATE FUNCTION asiento_nuevo() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  tipo_operacion text;
  original asiento%ROWTYPE;
  tipo_efectivo text := NEW.tipo;
  clase_inversa text;
BEGIN
  NEW.creado_en := now();
  SELECT tipo INTO tipo_operacion FROM operacion WHERE id = NEW.operacion_id;

  IF NEW.tipo = 'inverso' THEN
    SELECT * INTO original FROM asiento WHERE id = NEW.asiento_inverso_de;
    IF original.operacion_id IS DISTINCT FROM NEW.operacion_id THEN
      RAISE EXCEPTION 'El inverso va en la operación del asiento que invierte'
        USING ERRCODE = '23001';
    END IF;
    -- En PL/pgSQL, el THEN de un CASE dentro de un IF cortaría la condición
    clase_inversa := CASE original.tipo
      WHEN 'retiro_reserva' THEN 'cierre'
      WHEN 'reembolso_peticion' THEN 'cierre'
      WHEN 'salida_central_peticion' THEN 'cierre'
      WHEN 'recarga_master_banco' THEN 'anulacion'
      WHEN 'recarga_tesoreria' THEN 'anulacion'
    END;
    IF clase_inversa IS NULL OR NEW.clase IS DISTINCT FROM clase_inversa THEN
      RAISE EXCEPTION 'Un asiento de tipo % no tiene ese inverso', original.tipo
        USING ERRCODE = '23001';
    END IF;
    tipo_efectivo := original.tipo;
  ELSIF NEW.clase IS DISTINCT FROM clase_de_asiento(NEW.tipo) THEN
    RAISE EXCEPTION 'Un asiento de tipo % es de clase %', NEW.tipo, clase_de_asiento(NEW.tipo)
      USING ERRCODE = '23001';
  END IF;

  IF NOT (tipo_operacion = ANY (operaciones_de_asiento(tipo_efectivo))) THEN
    RAISE EXCEPTION 'Un asiento de tipo % no cabe en una operación %', NEW.tipo, tipo_operacion
      USING ERRCODE = '23001';
  END IF;

  -- Un cierre, salvo el inverso, sigue a la apertura de la misma operación
  IF NEW.clase = 'cierre' AND NEW.tipo <> 'inverso' AND NOT EXISTS (
    SELECT 1 FROM asiento WHERE operacion_id = NEW.operacion_id AND clase = 'apertura'
  ) THEN
    RAISE EXCEPTION 'Un asiento de tipo % necesita antes la apertura de su operación', NEW.tipo
      USING ERRCODE = '23001';
  END IF;
  -- Devolver la comisión solo cabe en un envío anulado
  IF NEW.clase = 'devolver_comision' AND NOT EXISTS (
    SELECT 1 FROM asiento WHERE operacion_id = NEW.operacion_id
      AND tipo IN ('anulacion_envio_agente', 'anulacion_envio_central', 'anulacion_envio_app')
  ) THEN
    RAISE EXCEPTION 'Devolver la comisión necesita antes la anulación del envío'
      USING ERRCODE = '23001';
  END IF;
  -- Una transferencia devuelta solo tras una salida que se transfirió
  IF NEW.tipo = 'transferencia_devuelta' AND NOT EXISTS (
    SELECT 1 FROM asiento WHERE operacion_id = NEW.operacion_id
      AND tipo IN ('reembolso_aprobacion', 'salida_central_transferencia')
  ) THEN
    RAISE EXCEPTION 'Una transferencia devuelta necesita antes la transferencia'
      USING ERRCODE = '23001';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER asiento_nuevo BEFORE INSERT ON asiento
  FOR EACH ROW EXECUTE FUNCTION asiento_nuevo();
--> statement-breakpoint

-- ─── Cada asiento suma cero y tiene al menos dos movimientos, al confirmar ─────────────────
CREATE FUNCTION asiento_cuadra() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  id_asiento uuid;
  suma numeric;
  cuantos integer;
BEGIN
  -- Cada rama se prepara al ejecutarse: NEW solo tiene los campos de su tabla
  IF TG_TABLE_NAME = 'asiento' THEN
    id_asiento := NEW.id;
  ELSE
    id_asiento := NEW.asiento_id;
  END IF;
  SELECT coalesce(sum(importe), 0), count(*) INTO suma, cuantos
    FROM movimiento WHERE asiento_id = id_asiento;
  IF suma <> 0 OR cuantos < 2 THEN
    RAISE EXCEPTION 'El asiento % no cuadra: suma %, % movimientos', id_asiento, suma, cuantos
      USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER asiento_cuadra AFTER INSERT ON asiento
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION asiento_cuadra();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER movimiento_cuadra AFTER INSERT ON movimiento
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION asiento_cuadra();
--> statement-breakpoint

-- ─── Cuentas únicas ───────────────────────────────────────────────────────────────────────
INSERT INTO cuenta (tipo) VALUES
  ('banco_respaldo'), ('tesoreria_central'), ('salidas_reservadas'), ('envios_pendientes'),
  ('devoluciones_pendientes'), ('por_repartir'), ('iva_por_pagar'), ('ingresos_send');
--> statement-breakpoint

-- ─── Permisos de la aplicación: solo los que necesita ─────────────────────────────────────
-- UPDATE en alguna columna hace falta para bloquear con FOR UPDATE
GRANT SELECT, INSERT ON master TO api_aplicacion;
--> statement-breakpoint
GRANT UPDATE (nombre, estado, limite_puntos) ON master TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT, INSERT ON agencia TO api_aplicacion;
--> statement-breakpoint
GRANT UPDATE (nombre, estado) ON agencia TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT, INSERT ON operacion TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT ON cuenta TO api_aplicacion;
--> statement-breakpoint
GRANT INSERT (tipo, master_id, agencia_id, cliente_id) ON cuenta TO api_aplicacion;
--> statement-breakpoint
GRANT UPDATE (saldo, version) ON cuenta TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT, INSERT ON asiento, movimiento TO api_aplicacion;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON idempotencia TO api_aplicacion;
