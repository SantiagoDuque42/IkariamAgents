# Comercio en Planificación

Comercio reúne los planes de compra, venta y trueque y el historial de lo dado y recibido en cada cuenta. Usa `get_trade` con `view: "ledger"`, `view: "directory"` o `view: "requests"`. Filtra por `player_key` y `channel` y recorre las páginas necesarias. Los registros de Comercio tienen su propia lectura.

En **Planificación → Diplomacia → Comercio** se usa el mismo registro. Para ofertas de jugadores y ejecución in-game de compras y ventas, aplicar [Tienda de DIPLOMAT](../../operativo-diplomat/references/tienda.md).

## Directorio de WORLDLORD

El cuartel carga el corte disponible de Atlas y las fichas puntuales conservadas por WORLDLORD. Las afiliaciones y ciudades llevan fecha de observación. DIPLOMAT aporta la alianza propia y los compromisos de cada contraparte. La lista de aliados usa el tag observado. Las coincidencias de nombre sirven para buscar. Dos ciudades homónimas en la misma isla necesitan un ID verificado antes de seleccionarlas.

Consultar `view: "requests"` para ver fichas pendientes. Para completar una, comprobar el alias exacto, su alianza y las ciudades del mismo mundo con sus coordenadas e IDs visibles. Guardar con `save_entry`, `kind: "note"` y un ID estable que empiece por `worldlord-jugador-`. Usar la revisión vigente de esa ficha. El contenido JSON lleva este contrato:

```json
{
  "type": "worldlord_player",
  "server": "s74-es",
  "name": "Alias exacto observado",
  "alliance": null,
  "observedAt": "2026-12-03T22:00:00+01:00",
  "cities": [
    { "name": "Nombre observado", "x": 44, "y": 89, "gameCityId": null }
  ]
}
```

Agregar solo hechos comprobados. Usar `null` cuando el dato sea desconocido. Una ficha válida con una ciudad utilizable resuelve la solicitud del directorio. Mantener el avance del censo en el estado habitual de WORLDLORD.

## Del plan al movimiento

1. **WORLDLORD** identifica a la contraparte y su ciudad. Para un trueque, **DIPLOMAT** verifica la afiliación y las condiciones aportadas. Para tienda, recuperar la oferta vigente, precio y cantidad disponibles. Resolver cambios de propietario, de ciudad o de alianza antes de ejecutar.
2. **SHIPPER** presupuesta la carga de cada recurso, los mercantes, tiempos y espacio previsto con **SIMULADOR**. Preservar el tramo asegurado, el vino y los materiales comprometidos para obras. En tienda, comparar el precio y oro totales con el límite autorizado. Mantener la operación en propuesta si faltan condiciones, alcance o disponibilidad.
3. **ORQUESTRADOR y ARBITRAJE** incorporan los planes pendientes al turno y comparten la reserva de materiales, flota y oro con los demás planes. Leer `remainingOutgoing` y `remainingIncoming` y descontar cada movimiento en tránsito pendiente de conciliar antes de proponer otra salida. Los planes completados o cancelados salen de la cola de propuestas.
4. **EXECUTOR** coteja la operación y registra la salida observada con `save_trade`, `action.type: "receipt"` y `state: "in_transit"`. Conservar `plan_id` y el ID del movimiento o de la transacción como `reference`. Un trueque tiene un movimiento por sentido y cada transacción de tienda conserva el justificante de su propia oferta. El oro de una compra o venta acompaña su recibo. Una selección o un guardado en el cuartel alimenta el plan del turno.
5. **MAYOR y SEGUIMIENTO** leen la transacción en Tienda, Flota mercante o Noticias de la ciudad y la comparan con la previsión de SIMULADOR. Cotejar contraparte, origen, destino, recurso, cantidad y momento. Registrar el movimiento confirmado con la misma referencia y la revisión vigente. Las llegadas parciales conservan la cantidad recibida y el saldo pendiente. Buscar el recibo antes de intentar repetir una orden incierta.

Los totales por jugador suman solo cantidades de movimientos confirmados. Un traslado propio sigue en el registro logístico. Los movimientos externos antiguos de canal no acreditado aparecen por clasificar y conservan la prueba original. `save_trade` admite registrar un comprobante histórico con referencia estable, fecha y evidencia, con o sin plan asociado. Una entrega sin contraprestación documentada deja las entradas vacías. Usa el canal de DIPLOMAT para los mensajes y acuerdos con terceros.
