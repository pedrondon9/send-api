# 1. Producto

Contexto para entender para qué sirve cada ruta. Las pantallas se programan en otros repositorios.

## Objetivo
Enviar dinero dentro de Guinea Ecuatorial, en efectivo desde una agencia o desde el monedero de una app pública. Se reescribe un sistema anterior que está parado.

## Aplicaciones

| App | Quién | Dónde | Alta |
|---|---|---|---|
| **Cliente** | Público | Teléfono, PWA | Abierta, con código SMS |
| **Agente** | Puntos de venta | PC, tableta o teléfono, PWA instalable | La crea su master |
| **Administración** | Personal de la central y **masters**, cada uno con sus pantallas | PC, PWA instalable | Central: un superadministrador. Master: la central |

El quiosco lo maneja **el agente**, no el cliente.

## Pantallas

### Cliente
1. Bienvenida; crear cuenta (teléfono → código SMS → nombre, contraseña y PIN); entrar; recuperar acceso.
2. Inicio: saldo con opción de ocultar, Enviar, Recargar, Retirar, últimas operaciones, avisos.
3. Enviar: importe, comisión y ahorro visibles, destinatarios recientes, confirmar con PIN, recibo con código y QR.
4. Recargar y Retirar: genera código y QR para la agencia. Retirar pide PIN.
5. Detalle de operación: código si está pendiente (durante una espera, solo la referencia), estado y anulación. Antes de enviar y antes de anular un envío, avisa de que **la comisión no se devuelve**. En un retiro sí.
6. Actividad: gráfico de 7 días, filtros, lista.
7. Agencias: ciudad, dirección y horario.
8. Cuenta: datos, verificación, límites, avisos, cambio de PIN y contraseña, PIN olvidado, sesiones abiertas, cerrar sesión. Si hay una espera tras recuperar el acceso, dice hasta cuándo.

### Agente
1. Bienvenida y entrada.
2. Menú: Enviar dinero, Recibir dinero, Consultar transacción, Otros servicios. Muestra saldo, caja y comisión del día.
3. Enviar, en cuatro pasos: quién envía, quién recibe, cuánto, confirmar (total cobrado, PIN). Pantalla de proceso y de éxito.
4. Recibir: código e importe, comprobar documento, entregar efectivo, PIN.
5. Consultar: por **referencia**, nunca por código de cobro. Al anular un envío, pide el código SMS del remitente y muestra cuánto efectivo entregar: solo el importe, sin la comisión. Imprime el comprobante si se anuló con el código de cobro.
6. Otros servicios: monedero del cliente, movimientos, caja (abrir y cerrar), comisión acumulada (solo verla: es de su master), ayuda.
7. Aceptar recarga enviada por su master.
8. Recibo de 80 mm para envío y pago, y alternativa por SMS.

**La comisión que genera se ve antes de confirmar, al terminar, en movimientos y en el cierre. Nunca en el recibo del cliente.**

### Administración, para la central
1. Inicio: totales del día, gráfico de 7, 30 y 90 días, agentes, últimas operaciones, alertas.
2. Transacciones: buscar, filtrar, ver detalle con sus asientos, anular con motivo, devoluciones de efectivo pendientes e incidencias. Un envío se anula sin devolver la comisión; si el error es de Send, se puede pedir «devolver comisión», que confirma otra persona.
3. Masters: crear, editar, bloquear, recargar, cuenta bancaria, su red de puntos de venta, reclamaciones, y liquidación y baja.
4. Banco: bandeja «Por verificar» con los justificantes a la vista, reembolsos, recargas e informe de conciliación.
5. Tesorería: saldos, reinversión, aportación y devolución de capital, retirada de ganancias y pago de IVA. Fondos por devolver a masters de baja.
6. Clientes: buscar, ver estado, bloquear y desbloquear.
7. Reportes: importes, comisiones reales por beneficiario, ciudades, efectivo devuelto, reclamaciones contra masters, exportación CSV.
8. Productos: activar o desactivar cada servicio.
9. Configuración: tarifas y comisiones con simulador, límites, parámetros.
10. Seguridad: usuarios, roles, sesiones, registro de auditoría.
11. Ayuda.

### Administración, para el master
1. Inicio: su saldo, comisión por recoger y recogida, puntos de venta y alertas de su red.
2. Puntos de venta: crear hasta su límite, editar datos públicos, bloquear, desbloquear, desbloquear PIN, recargar y retirar saldo.
3. Comisiones: recoger de uno o de todos, pasar a saldo, cobrar por transferencia e informe por punto de venta.
4. Recargas y reembolsos: solicitar una recarga con su justificante, aceptarla y pedir reembolsos.
5. Operaciones y movimientos de su red, sin datos de los clientes.

## Fuera de la primera versión
- Envíos internacionales y cualquier proveedor externo de pagos.
- Pago de facturas.
- Monedero a monedero.
- Fotos de documentos de identidad. Los justificantes bancarios sí se suben.
- Quiosco manejado por el cliente.

No se construyen ni se añade código «por si acaso».

## Interruptor del monedero
Guardar saldo de clientes puede requerir licencia. El producto `monedero` nace **desactivado en producción** y se activa desde Administración. Con él apagado, la app del cliente permite registrarse, consultar operaciones, tarifas y agencias, pero no recargar, retirar ni enviar con saldo.
