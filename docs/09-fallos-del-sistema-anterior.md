# 9. Fallos del sistema anterior

Cada fila debe tener una prueba automática en el sistema nuevo, con el identificador en su nombre (por ejemplo, `F03 …`). La fase 10 comprueba que estén todas.

«Apps» significa que la prueba vive en los repositorios de las aplicaciones.

| Id | Fallo | Prueba exigida | Fase |
|---|---|---|---|
| F01 | Una ruta pública creaba superadministradores | Todas las rutas declaran permiso; las públicas están en una lista cerrada | 05 |
| F02 | Una ruta pública fijaba el saldo de cualquier cuenta | Ninguna ruta acepta un saldo; solo `libro` escribe cuentas | 04 |
| F03 | Una recarga se confirmaba varias veces | 20 aceptaciones simultáneas producen un solo asiento | 09 |
| F04 | Otro agente confirmaba una recarga ajena | Responde 404 a otra agencia y a otro master | 09 |
| F05 | Dos pagos simultáneos del mismo código | 20 pagos a la vez desde varias agencias: uno se acepta | 07 |
| F06 | Dos envíos simultáneos superaban el saldo | 20 envíos a la vez: nunca saldo negativo | 07 |
| F07 | Anular desde administración borraba el envío y no devolvía el dinero | Devuelve el importe, reparte la comisión según `docs/02` y conserva el rastro. Con «devolver comisión», que confirma otra persona, lo devuelve todo: también si el master ya recogió su parte o ya no tiene saldo, y entonces lo completa Send. El importe no llega a ninguna agencia hasta que entrega el efectivo | 07 |
| F08 | Anular el envío de otro sobrescribía el saldo del emisor | Sin permiso, 404; con permiso, saldos exactos | 07 |
| F09 | Enviar 999 y anular regalaba 999 | Importes fuera de rango, negativos y decimales dan 422 | 07 |
| F10 | Un envío sin tarifa se registraba sin cobrar | Sin tramo aplicable no se crea nada | 02, 07 |
| F11 | Si faltaba una cuenta, se descontaba saldo sin crear el envío | Un error en cualquier paso revierte todo | 07 |
| F12 | Un SMS rechazado tumbaba la API | La operación termina y el proceso sigue vivo | 05, 06 |
| F13 | El servidor aceptaba del cliente el id de quien operaba | Los campos de identidad en el cuerpo se rechazan | 05 |
| F14 | Un usuario desactivado seguía con acceso 30 días | Su siguiente petición da 401 | 05 |
| F15 | La API devolvía hashes y códigos de cobro de otros | Las respuestas se comparan con su esquema y no llevan campos prohibidos | 05, 07 |
| F16 | Un master cambiaba el teléfono del superadmin y tomaba la cuenta | Nadie modifica a alguien de rol igual o superior, salvo superadmin. Un master recibe 404 en todo lo que no es de su red y 403 en cada ruta de la central | 05 |
| F16b | Variante de F16: un gestor podía cambiar el teléfono de un agente y recuperar su cuenta con un SMS | Cambiar `telefonoAcceso` sin segundo factor, sin el código del número nuevo o sin otra persona que confirme no cambia nada; al aplicarlo, avisa al número anterior. `yo/telefono` da `SIN_PERMISO` a quien no es cliente. Con la cuenta recuperada por SMS no se puede cambiar el PIN, y las salidas de dinero esperan | 05 |
| F16c | Variante de F16: alguien confirmaba sus propias acciones con una segunda cuenta suya | Con una relación de menos de 30 días en cualquier sentido, o una cuenta de menos de 30 días que no creó el comando del servidor, confirmar da `SIN_PERMISO` con `relacion_reciente` y no cambia nada. Cubre tarifas, teléfonos, cuentas bancarias, reembolsos grandes, ascensos, restablecimientos, parámetros protegidos, esperas, incidencias y transferencias devueltas. Dividir un importe en varias operaciones no evita a la segunda persona | 05, 07, 09 |
| F17 | Credenciales del proveedor dentro del JavaScript | Se revisan los archivos compilados | Apps |
| F18 | Contraseñas y PIN enviados por SMS | Ninguna plantilla de SMS los contiene | 05, 06 |
| F19 | El primer acceso rebotaba al inicio por un token antiguo | Recorrido con navegador limpio | Apps |
| F20 | Códigos con `Math.random` | Regla de lint que lo prohíbe en la API | 01 |
| F21 | Búsquedas con expresiones regulares del usuario | `.*` se busca como texto | 07, 09 |
| F22 | Comisiones con medios francos (52,5 XAF) | Reparto entero y suma exacta en todos los tramos | 02 |
| F23 | Un envío ya pagado por el proveedor se podía anular o cobrar otra vez | Un estado final no cambia | 07 |
| F24 | Errores con estado 200 | Cada error usa su código HTTP | 01 |
| F25 | Un reembolso se confirmaba dos veces | 20 aprobaciones simultáneas: un asiento | 09 |
| F25b | Variante de F25: el agente gastaba el saldo de un reembolso ya transferido | Al pedirlo se reserva; 20 envíos y reembolsos a la vez nunca superan el saldo. Aprobar no falla por saldo. Anular o rechazar devuelve exactamente lo reservado | 09 |
| F25c | Variante de F25: se anulaba, rechazaba o transfería dos veces un reembolso con la transferencia hecha | 20 personas lo toman a la vez: una lo consigue. En `en_proceso`, el agente no puede anular y solo quien lo tomó lo resuelve. Anular y tomar a la vez: gana una | 09 |
| F25d | Variante de F25: un reembolso acababa en una cuenta que el titular no había autorizado | Sin dos personas la cuenta no cambia. Si cambia, ningún reembolso sin resolver se toma, confirma ni aprueba hasta revisarlo, también si ocurre a la vez que se toma. Desde el límite, aprobar sin confirmación no mueve nada. Solo quien lo tomó ve el número completo | 09 |
| F26 | Se abonaba la misma comisión a la caja y al master, y los dos podían pasarla a saldo (`sendSocioAdmin.js` y `cobrarIntMasterSocioSimple.js`) | La suma de lo abonado nunca supera la comisión cobrada. `comision_agencia` solo puede ir a `comision_master` de su master, revertirse al devolver la comisión, o pagar una incidencia o una reclamación de esa red. 20 recogidas a la vez: una mueve el dinero | 04, 09 |
| F27 | El superadmin podía recargar el saldo de la cajera central con cualquier importe, sin ingreso detrás (`reacargarCajera.js`) | No hay forma de aumentar `tesoreria_central`, ni de que entre dinero nuevo en ningún saldo, sin un asiento cuyo origen sea `banco_respaldo` con ingreso verificado o una transferencia devuelta confirmada, o `ingresos_send`. `fondos_por_devolver` nunca acaba en la tesorería, y solo en ganancias para compensar una reclamación contra su titular | 04, 09 |
| F28 | Los roles se reconocían por textos fijos en el código (`typeUser` «a112pSup3rAdmi7», «cajero234ppww432») | Los permisos salen solo de la tabla de roles y de la sesión. Ningún texto enviado por el cliente cambia un rol | 05 |
| F29 | La cajera podía dar saldo sin que nadie comprobara el ingreso en el banco, y los archivos se subían a Cloudinary | Sin justificante, o sin que otra persona verifique el ingreso, aceptar no mueve nada. Ningún archivo sale del servidor: la prueba falla si hay una llamada externa | 09 |
