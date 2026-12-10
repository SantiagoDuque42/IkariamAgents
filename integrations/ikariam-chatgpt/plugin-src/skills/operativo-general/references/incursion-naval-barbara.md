# Incursión naval contra la flota bárbara

GENERAL busca la flota bárbara de la cuenta en el mapa mundial, elige el puerto y compara formaciones navales. ORQUESTRADOR arbitra el despacho y EXECUTOR lo acredita en Milicia. La flota PvE aparece al completar la carta de seis fragmentos. La oportunidad dura lo que indique el juego y las guías describen el traslado del botín sin mercantes propios. [Notas de la versión 0.7.5](https://ikariam.fandom.com/wiki/Patch_0.7.5) · [Foro de Gameforge](https://forum.ikariam.gameforge.com/forum/thread/94042-sea-charts/)

## Localizar y preparar

1. Verificar cuenta y servidor. Leer [Milicia e inventario militar](inventario-militar.md). Usar el puerto propio que combine barcos libres, reserva de defensa y tiempo de ida. Si la flota propia es insuficiente, inspeccionar igualmente el mapa y la ficha desde una ciudad propia para conservar el dato y la próxima decisión.
2. Seleccionar el puerto y pulsar **Ver mundo** o **Mostrar mundo**. Buscar el marcador nativo de la flota bárbara. Usar las coordenadas del último aviso o de la carta cuando estén disponibles. Si el primer encuadre carece de marcador, consultar el aviso o la carta y abrir su posición acreditada. Registrar el encuadre comprobado y el estado de la carta que muestra el juego. Un encuadre vacío solo describe ese encuadre.
3. Abrir la ficha PvE naval. Leer nombre, coordenadas o identificador, nivel, vigencia, defensores y botín con su cobertura. Si hay varias flotas visibles, elegir una por la referencia de la carta o del plan. Una flota de evento, un puerto de jugador y el pueblo bárbaro utilizan sus respectivos circuitos. En una interfaz verificada se comprobó la ruta **Inventario → Carta náutica → Estudiar Carta náutica** como apoyo para localizar el encuentro del piloto.
4. En la interfaz verificada, comprobar que **Atacar** está habilitado y elegir la colonia receptora. Repetir la selección dentro de `blockadeForm` cuando aparezca el selector y releerla antes de preparar y despachar. Leer origen, flota objetivo, receptor, cantidades disponibles y viaje. Contrastar los barcos libres con la defensa y los compromisos de GENERAL. Usar `combat_catalog` y `simulate_battle` en modo `naval` con los datos actuales o un informe comparable acreditado. Si la composición enemiga está incompleta, declarar la incertidumbre a ARBITRAJE. Comparar bajas estimadas, viaje y coste de oportunidad. Conservar los mercantes para sus órdenes y comprobar que el formulario corresponde al envío de barcos de guerra.
5. Preparar la formación propuesta, releer las cantidades y elevar `attack_barbarian_fleet` a ARBITRAJE. Vincular el corte y los barcos reclamados por ciudad, la evidencia y una orden estable. Si la propuesta no se elige o deja de estar vigente, cerrar el formulario sin despachar y seguir el turno.

## Despacho y seguimiento

El efecto usa `order_effect.target_id` de la ficha, `order_effect.parameters.units` como JSON con las cantidades positivas y `order_effect.parameters.loot_destination` con el ID del receptor elegido. Añadir al contexto de la acción la cuenta, el mundo y el ID de la decisión aprobada. El diario detecta intentos equivalentes de la misma flota en la cuenta aunque se propongan barcos u origen distintos. Conservar los compromisos hasta conciliar sus efectos.

EXECUTOR comprueba de nuevo el formulario y usa el [estado central](../../operativo-orquestador/references/persistencia.md#reserva-central-e-idempotencia) para guardar la reserva y una única intención antes del clic final. Relee Milicia y acredita un movimiento nuevo que coincida por ruta y formación. Con una lectura completa de movimientos anteriores, comparar por ID. Con hora de salida verificable, compararla con la hora de la intención. Un clic incierto queda en `unknown`; se concilia antes de repetir mientras siguen las acciones independientes.

SIMULADOR recibe la salida real con ID de movimiento, horas visibles y previsión naval cuando existan datos. Al elegir el receptor del botín, revalidar hueco y prioridad de recursos con el presupuesto actual. Registrar después combate, bajas, abono y regreso según lo que compruebe el juego. Entregar cifras al diario y comparar con el parte efectivo. La prueba naval queda cerrada como prueba aun cuando el viaje o el combate sigan en curso.

## Conexión con el navegador

El [script](../scripts/incursion-naval-barbara.mjs) usa la pestaña autenticada a través de su adaptador de Work. Solo navega y opera los controles visibles de la interfaz. Cada comando devuelve o guarda su evidencia y puede probarse con una vista simulada.

| Función | Resultado |
|---|---|
| `inspeccionarFlotaBarbara(vista, { cuenta, origenId, pista })` | Abre el mundo y la ficha inequívoca. Devuelve `objetivo_observado`, `sin_objetivo_visible` u `objetivo_ambiguo`. |
| `abrirFormularioIncursionNaval(vista, corte, catalogo, { destinoBotin })` | Elige el receptor, abre el formulario de la ficha y comprueba el origen. Por defecto propone la ciudad de salida. |
| `prepararIncursionNaval(vista, corte, { catalogo, unidades, reservas })` | Escribe y relee las casillas de la formación elegida. Devuelve el borrador para ARBITRAJE. |
| `confirmarIncursionNaval(vista, borrador, contexto)` | Revalida contra la decisión, persiste la intención y pulsa una vez. Intenta acreditar la salida. |
| `conciliarIncursionNaval(vista, intento, diario)` | Contrasta una salida pendiente con Milicia y actualiza el recibo si coincide. |

`cuenta` contiene `id`, `mundo`, `servidor` y `jugador`. Pasar `catalogo.units.naval` como catálogo y las reservas de origen por ID de barco. `pista` aporta `id` o `coordenadas` del aviso nativo. `contexto.ordenAutorizada` combina la acción exacta aprobada con `account_id`, `world` y `decision_id`. Pasar de nuevo las reservas vigentes y, si están comprobados, los IDs de `movimientosPrevios`. `diario.leer(intento)` busca la intención por su clave y los intentos activos de la misma flota por cuenta y mundo. `diario.reservar(intento)` confirma una escritura atómica en el estado central con revisión esperada. `diario.guardar(clave, recibo)` actualiza esa misma intención y su recibo persistente.

`crearVistaIncursionNaval(tab, controles)` reutiliza el selector de ciudades y las casillas del adaptador militar. En Atlas abre **Mostrar mundo** por `#js_worldMapLink a` y espera `#worldmap_iso #worldmap`. Reconoce el icono sin texto `.oceanTile.barbarianFleet > a` y acredita la posición con las referencias visibles de la cuadrícula. La ficha nativa es `#barbarianFleet`. En un piloto con coordenadas sintéticas [21:32] se identificaron los iconos `s221`, `s222` y `s227`. Si aparecen otros, conservar el recuento y su cobertura. El enlace `#js_islandBarbarianPlundering` muestra «¡No tienes suficientes barcos de guerra!» en un puerto sin barcos disponibles. El receptor se comprueba en `#js_destinationCities` y en `#blockadeForm`. La prueba de salida quedó en conciliación después del clic.

| Control o lector de la vista | Contrato |
|---|---|
| `mapa(tab)` | Opcional. Devuelve el localizador si el mundo presenta otra estructura. `verMundo(tab)` puede aportar el control exacto. |
| `centrarMapa(tab, mapa, pista)` y `leerMarcadores(tab, mapa)` | Opcionales. Usan una referencia visible para centrar. El lector devuelve controles con la etiqueta nativa y, cuando se vean, el ID y las coordenadas. |
| `leerObjetivo(tab)` y `abrirFormulario(tab)` | Opcionales para adaptar otra interfaz. La ficha devuelve `tipo: 'attack_barbarian_fleet'`, `nombre` e `id` o `coordenadas`. Puede aportar `nivel`, defensores, botín y `expiraEn` en ISO cuando se acredite. |
| `leerFormulario(tab)` | Devuelve `null` si está cerrado. En el formulario acredita `tipo`, `origenId`, `objetivo`, `destinoBotinId`, `campos` con `id`, `control`, `cantidad` y `disponible`, `mercantes`, `ambrosia`, `viaje` y `confirmacionDisponible`. Leer cero de mercantes y Ambrosía cuando el modo naval de la interfaz acredite su ausencia. |
| `casilla(tab, control)` y `confirmacion(tab)` | Devuelven las casillas de barcos y el control final del formulario naval con la evidencia de esa vista. |
| `leerMovimiento(tab, intento)` | Devuelve el movimiento exacto o `null`. Acreditar `tipo`, `id`, `referencia`, `origenId`, `objetivo` y `unidades`. Incluir `salida` en ISO y ETA cuando se vean. |

Si el host no puede importar el módulo, recorrer los mismos controles en Work y conservar la misma intención, comprobaciones y recibo. Registrar por separado qué se verificó en el juego y qué se comprobó en la vista de pruebas. Para Atlas, la nota `ops-general-incursion-naval-v1` identifica el piloto y su estado. Un piloto pendiente o bloqueado no habilita por sí solo nuevos despachos en otro turno.
