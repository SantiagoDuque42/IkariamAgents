# Despliegues entre ciudades propias

## Orden y borrador

Llamar a `prepararTrasladoMilitar(vista, orden, { mercantesReservados })`. Usar `orden.id` para la clave de idempotencia de la acción de EXECUTOR, individual por lote. En una campaña, vincularla también con el ID del refuerzo que originó el lote. `orden.servidor` es el origen HTTPS del mundo, `jugador` es el nombre de la cuenta en el juego y `origenId` y `destinoId` son los IDs de ciudades del desplegable propio. `tipo` admite `tropas` y `barcos`. `unidades` lleva cantidades por ID de `combat_catalog`, del modo terrestre o naval correspondiente.

GENERAL prepara la ruta y las cantidades con el inventario observado. Pasar el origen, destino, unidades, coste y tiempo que muestre el formulario a ORQUESTADOR. En el contrato de la acción usar dominio `military`, origen en `city_id`, destino en `order_effect.target_id` y cantidades positivas por ID de unidad en `order_effect.parameters`. SHIPPER aporta los mercantes comprometidos al corte y actualiza la reserva si el juego cambia el coste.

## Pestaña Work

Usar `crearVistaTrasladoMilitar(tab, controles)` en el mismo contexto de browser y en la misma pestaña durante la preparación y la confirmación. El adaptador usa el desplegable de ciudades propias, el enlace de isla y las opciones del panel de la ciudad identificada por ID. Para tierras, admite **Enviar tropas** y **Apostar tropas**. Para flotas, admite **Enviar barcos** y **Apostar flotas**. Si la opción aparece como icono, comprobar su título. Aportar estos lectores y localizadores a partir de la vista observada del juego.

| Campo de `controles` | Evidencia y valor |
| --- | --- |
| `leerIsla(tab)` | ID de la isla que muestra el mapa actual. Esperar la carga del mapa cuando corresponda. Fuera del mapa devolver `null`. |
| `ciudadEnMapa(tab, id)` | Localizador único del elemento de la ciudad con ese ID en el mapa abierto. |
| `panelDeCiudad(tab, id)` | Localizador del menú de la izquierda abierto para esa ciudad. |
| `leerFormulario(tab)` | `null` fuera de un formulario militar o la lectura que se describe abajo. |
| `casilla(tab, control)` | Localizador del campo asociado a ese identificador dentro del formulario observado. |
| `confirmacion(tab)` | Localizador único del control final del despliegue mostrado. |

En `leerFormulario` aportar `tipo`, `origenId`, `destinoId` y todas las casillas que puedan afectar al envío. Cada elemento de `campos` lleva `id` del catálogo, un `control` estable en ese formulario y los enteros `cantidad` y `disponible`. Resolver los IDs con la cuenta y el formulario que muestra el juego. Aportar `mercantesNecesarios` y `mercantesLibres` cuando la orden use transporte, `viaje` con el tiempo visible, y `confirmacionDisponible` a partir del control de envío. En un movimiento terrestre acreditar el coste en mercantes, incluido cero cuando proceda. Los barcos de guerra se registran por unidad naval.

Si el host no puede cargar el módulo, recorrer los mismos controles visibles. Sustituir cada cantidad con teclas y salir de la casilla para que el juego recalcule el resumen. Releer origen, destino, modalidad, todas las cantidades, mercantes y disponibilidad del botón antes del clic final.

## Confirmación y seguimiento

Tras el preflight de EXECUTOR, llamar a `confirmarTrasladoMilitar(vista, borrador, { ordenAutorizada, diario, mercantesReservados })`. `ordenAutorizada` debe proceder de la decisión vigente y coincidir con la orden normalizada del borrador. Usar el diario de despachos de EXECUTOR. Sus métodos `leer(id)`, `reservar(id, intento)` y `guardar(id, recibo)` deben consultar el registro persistente de la cuenta. `reservar` devuelve verdadero solo cuando se ha guardado la intención con control de revisión y deduplicación. Leer también los intentos equivalentes pendientes de conciliación antes de reservar.

La pulsación produce un estado pendiente de conciliación. Tras el clic, recoger el aviso exacto del juego si aparece y actualizar **Milicia → Movimientos de tropas** una vez terminada la transición de la vista. Acreditar el hito `started` con un movimiento de la cuenta que coincida en origen, destino, modalidad y unidades. Registrar ID, cantidad, mercantes cuando correspondan y la hora visible. Si la orden está cargando, registrar ese hito. Acreditar la marcha y su ETA cuando el juego indique que está en marcha.

Si el movimiento sigue sin aparecer o hay un resultado incierto, cotejar los movimientos, los inventarios de origen y destino y los mercantes cuando correspondan antes de resolver un reintento equivalente, incluso en otro turno. Conservar el intento y su reserva mientras falte evidencia. Acreditar `delivered` con el inventario del destino o una confirmación explícita de llegada de ese movimiento y comunicarlo a SEGUIMIENTO y SIMULADOR. Contar una sola vez las unidades en tránsito y solo incorporar tropas o barcos a la guarnición del destino tras acreditar la llegada. Conciliar aparte los mercantes utilizados.
