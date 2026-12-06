# Reclutamiento y traslado de tropas

## Activar por una necesidad militar

Leer los objetivos activos, el inventario del signo **+** de Milicia, las reservas y los lotes ya encargados al iniciar el turno. Usar `deficitReclutamiento` con cantidades por tipo y destino. Descontar los disponibles, en formación y en traslado en grupos disjuntos. Un lote para otro destino conserva su compromiso. En campaña, si `order.remaining` ya refleja el déficit después de descontar guarnición y refuerzos, restar únicamente la formación nueva que aún falte incluir. Preparar una orden cuando quede un déficit positivo. Una composición solicitada explícitamente puede entrar como lote puntual.

`ciudadesReclutadoras` toma los registros de ciudades propias y selecciona las que producen vino o azufre y tienen un Cuartel de nivel positivo. Verificar el Cuartel en la ciudad activa. Entre las opciones con población, recursos y presupuesto suficientes, preferir la que pueda entregar antes. Si faltan recursos, informar a SHIPPER del déficit y mantener el encargo pendiente.

## Preparar el lote

Pasar `crearVistaCuartel(tab, catalogo.units.land)` a `prepararReclutamiento(vista, orden, { ciudades, presupuesto })`. La orden incluye `id`, `cuentaId`, `servidor`, `jugador`, `origenId`, `destinoId` opcional y `unidades` por ID terrestre. Mantener el ID estable para la misma necesidad y lote entre turnos.

En la ciudad seleccionada, abrir **Cuartel**. Leer población libre y las fichas de las unidades desbloqueadas. Teclear las cantidades y salir de cada campo. Releer el resumen junto a **¡Formar!**. El resumen aporta los ciudadanos, la madera, el azufre, los demás materiales exigidos, la manutención de oro por hora y la duración mostrada. La duración informa a SIMULADOR. La cola vigente condiciona cuándo termina realmente el lote.

`presupuesto.oroPorHoraDisponible` es el margen de manutención que acredita ORQUESTRADOR para la cuenta. Considerar su balance, la pérdida de ingresos por los ciudadanos que se convierten en tropas y el margen elegido para la operación. `presupuesto.compromisos` contiene pisos y reservas ajenas por las mismas claves de los `claims` del borrador. Devolver el coste y duración al arbitraje. Presentar `action_type: recruit_units`, dominio `military`, ciudad del Cuartel y unidades. Confirmar con `confirmarReclutamiento` y el diario de EXECUTOR. La reserva y la comprobación del formulario preceden al clic único en **¡Formar!**.

## Acreditar la orden y crear el plan prioritario

Conservar la cola o los avisos que existían antes del clic. Tras pulsar, registrar el nuevo lote de Cuartel o un aviso de formación con referencia, ciudad, unidades, hora y fin estimado cuando se vea. El resumen de un borrador y un cronómetro por sí solos dejan la orden pendiente. Si aparece un rechazo, guardar el mensaje mostrado. Conciliar toda orden incierta antes de intentar otra equivalente.

Pasar el recibo y la aceptación nueva a `crearPlanTrasladoReclutas`. La aceptación contiene `origenId`, `unidades`, `referencia`, `observadoEn`, `finEstimado` si se ve y `terminado: true` solo si el mismo aviso acredita la formación completa. Guardar con `entradaPlanTrasladoReclutas` mediante `save_entry`, `kind: plan`. Crear con revisión 0 y releer por `refuerzo-reclutas-<id>` en reintentos. Un plan existente se conserva y se continúa desde su última revisión. Añadir su ID una sola vez al índice `ops-general-reclutamiento-v1`. Si una escritura queda incierta, recuperar el plan por su ID y reconciliar el índice. La prioridad alta queda registrada en el plan mientras se forma la tropa.

## Preparar el traslado

Para cada plan abierto ejecutar `evaluarTrasladoReclutas` con inventario vigente, reservas y recibos de movimiento. Aportar `finFormacion` solo al identificar el aviso del lote aceptado. Incluye `loteRef`, `origenId`, `unidades`, `referencia` y `observadoEn`. Acreditar después en Milicia que las unidades del lote están en el origen y quedan libres tras las reservas de guarnición y campaña. El reloj programa la revisión. El aviso y el inventario acreditan que puede salir.

Usar la ciudad pedida o la que tenga la necesidad acreditada en `destinoNecesario`. En su ausencia, elegir la ciudad propia con más tropas terrestres presentes según el inventario completo. Excluir el propio lote de esa comparación. Si el destino es el Cuartel, registrar `incorporado`. Si varias guarniciones empatan, preferir el origen y luego el ID de ciudad para mantener una elección estable.

Elevar la propuesta de traslado de prioridad alta antes de repartir los mercantes para envíos ordinarios. Aplicar las prioridades superiores vigentes y reservar cada unidad una sola vez. Preparar `prepararTrasladoReclutas` y confirmar por `confirmarTrasladoMilitar`. Persistir el destino elegido antes de despachar y usar `plan.id` para la orden del traslado y su conciliación. En el retorno de SEGUIMIENTO, aportar como `movimiento` la salida o llegada con `idOrden`, `referencia` del mismo movimiento, `origenId`, `destinoId`, `unidades`, `estado` y `observadoEn`. Sus estados acreditados son `salida` y `llegada`. Un intento pendiente o un movimiento en curso ocupa la orden. El plan cierra cuando llega el lote o se acredita su incorporación en origen.

## Construcción naval

Calcular el déficit por tipo de barco y destino a partir de `secciones.barcos` del inventario de Milicia. Descontar los disponibles, en construcción y en traslado sin duplicarlos. `ciudadesConAstillero` selecciona ciudades propias con **Astillero de guerra**. Entre las que tengan saldo y presupuesto suficientes, preferir la que pueda entregar antes. Releer la cola y el formulario del Astillero para prever los tiempos.

Usar `crearVistaAstillero(tab, catalogo.units.naval)` con la misma función `prepararReclutamiento`. Indicar `modo: 'naval'` y los IDs de barcos de guerra. El botón del Astillero en Atlas se llama **¡Formar!**. Cotejar ciudadanos libres, madera, azufre y los otros materiales del resumen, como cristal para el submarino. Leer el coste de manutención en oro por hora y la duración visible. Elevar `action_type: build_warships` y confirmar con `confirmarReclutamiento`, la orden aprobada en modo naval y el diario de EXECUTOR.

Tras acreditar un nuevo lote en el Astillero, `crearPlanTrasladoReclutas` conserva el modo naval y crea `refuerzo-flota-<id>` con prioridad alta en **Plan operativo → Traslados militares**. Conservar su clave al recuperar el lote y añadirla al índice compartido. Verificar el fin de construcción y releer la flota de origen antes de trasladarla. Elegir el destino solicitado, el que necesita el refuerzo o, a falta de una necesidad asignada, el puerto con la mayor flota propia presente. Excluir el propio lote de la comparación y aplicar las reservas navales del origen.

`prepararTrasladoReclutas` usa `tipo: 'barcos'` para abrir **Apostar flotas**. Para conciliar salida y llegada, aportar `movimiento.tipo: 'barcos'` y verificar el mismo ID, ruta y unidades. Si el Astillero de origen ya es el puerto objetivo, el plan puede cerrarse al acreditar la incorporación del lote.
