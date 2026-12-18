# 1. Producto

Contexto para entender para qué sirve cada ruta. Las pantallas se programan en otros repositorios.

## Objetivo
Enviar dinero dentro de Guinea Ecuatorial, en efectivo desde una agencia o desde el monedero de una app pública. Se reescribe un sistema anterior que está parado.

## Aplicaciones

| App | Quién | Dónde | Alta |
|---|---|---|---|
| **Cliente** | Público | Teléfono, PWA | Abierta, con código SMS |
| **Agente** | Agentes y empleados de agencia | PC, tableta o teléfono, PWA instalable | La crea la central |
| **Administración** | Personal de la central | PC, PWA instalable | La crea un superadministrador |

El quiosco lo maneja **el agente**, no el cliente.

## Pantallas

### Cliente
1. Bienvenida; crear cuenta (teléfono → código SMS → nombre, contraseña y PIN); entrar; recuperar acceso.
2. Inicio: saldo con opción de ocultar, Enviar, Recargar, Retirar, últimas operaciones, avisos.
3. Enviar: importe, comisión y ahorro visibles, destinatarios recientes, confirmar con PIN, recibo con código y QR.
4. Recargar y Retirar: genera código y QR para la agencia. Retirar pide PIN.
5. Detalle de operación: código si está pendiente, estado y anulación.
6. Actividad: gráfico de 7 días, filtros, lista.
7. Agencias: ciudad, dirección y horario.
8. Cuenta: datos, verificación, límites, avisos, cambio de PIN y contraseña, sesiones abiertas, cerrar sesión.

### Agente
1. Bienvenida y entrada.
2. Menú: Enviar dinero, Recibir dinero, Consultar transacción, Otros servicios. Muestra saldo, caja y comisión del día.
3. Enviar, en cuatro pasos: quién envía, quién recibe, cuánto, confirmar (total cobrado, PIN). Pantalla de proceso y de éxito.
4. Recibir: código e importe, comprobar documento, entregar efectivo, PIN.
5. Consultar: por **referencia**, nunca por código de cobro.
6. Otros servicios: monedero del cliente, movimientos, caja (abrir y cerrar), comisiones, ayuda.
7. Aceptar recarga enviada por la central.
8. Recibo de 80 mm para envío y pago, y alternativa por SMS.

**La comisión del agente se ve antes de confirmar, al terminar, en movimientos y en el cierre. Nunca en el recibo del cliente.**

### Administración
1. Inicio: totales del día, gráfico de 7, 30 y 90 días, agentes, últimas operaciones, alertas.
2. Transacciones: buscar, filtrar, ver detalle con sus asientos, anular con motivo.
3. Agentes: crear, desactivar, cambiar tipo, recargar saldo.
4. Clientes: buscar, ver estado, bloquear y desbloquear.
5. Reportes: importes, comisiones reales por beneficiario, ciudades, exportación CSV.
6. Productos: activar o desactivar cada servicio.
7. Configuración: tarifas y comisiones con simulador, límites, parámetros.
8. Seguridad: usuarios, roles, sesiones, registro de auditoría.
9. Ayuda.

## Fuera de la primera versión
- Envíos internacionales y cualquier proveedor externo de pagos.
- Pago de facturas.
- Monedero a monedero.
- Fotos de documentos.
- Quiosco manejado por el cliente.

No se construyen ni se añade código «por si acaso».

## Interruptor del monedero
Guardar saldo de clientes puede requerir licencia. El producto `monedero` nace **desactivado en producción** y se activa desde Administración. Con él apagado, la app del cliente permite registrarse, consultar operaciones, tarifas y agencias, pero no recargar, retirar ni enviar con saldo.
