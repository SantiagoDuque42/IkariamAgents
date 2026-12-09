# Planificación del cuartel de mando

En cada turno, leer `ops-config-v1` y `planning-board-v1` de la misma cuenta con `get_account`. Registrar las revisiones en el corte. Estas preferencias orientan la deliberación y conviven con las obras, movimientos y compromisos ya conciliados.

## Ponderación del turno

Convertir cada plan activo en un próximo hito y una o varias acciones verificables. Comparar el beneficio para los objetivos del usuario, el plazo real, el coste de esperar, las dependencias y el uso de recursos compartidos. Las preferencias de una sesión y los turnos de ejemplo guían esa comparación con los datos que la motivaron. Recalcular cuando cambien los saldos, las llegadas, las colas o la disponibilidad. El [procedimiento del turno](cierre-turno.md#ponderación-y-ejecución) aplica estos criterios a las propuestas de todos los módulos.

## Desarrollo de ciudades

Leer `account_preferences.construction.priority_city_id` para identificar la ciudad marcada como «En mejora» y `priority_project` para recuperar su proyecto, objetivos y próximo hito. `account_preferences.turn_objective.priority_project_id` enlaza el objetivo de los turnos. Una referencia `planning-city-<city_id>` representa el plan general de mejora de esa ciudad. Recuperar sus subplanes por `cityId` en la lista `subplans` de `planning-board-v1`.

El proyecto reúne varios pasos. Una subida de un edificio de un nivel al siguiente es un subplan. Combinar los subplanes pendientes con la cola verificada del proyecto usando ciudad, edificio y nivel para evitar duplicados. Dar prioridad a los prerrequisitos, al orden del proyecto y a la primera obra viable. Los cambios manuales de estado en el tablero describen el plan. Confirmar progreso, costes, cola, inicio y fin con MAYOR, SIMULADOR y los recibos de ejecución.

Las fichas de «Ciudades del imperio» guardan las mejoras específicas en `account_preferences.construction.specific_building_upgrades`. Cada clave es el ID de una ciudad propia y el valor aporta `building` (clave exacta del inventario de MAYOR, incluida la copia), `from_level` y `to_level`. Incorporar estas metas al arbitraje junto al plan general de otra ciudad. Para cada meta, comprobar nivel terminado, parcela, cola y coste efectivo de ese nivel. Cuando ya figure en la cola, conciliar esa obra y su abastecimiento. Cuando el nivel terminado alcance `to_level`, dar la meta por cumplida. Si la lectura es insuficiente o el nivel observado es menor que `from_level`, volver a verificar la ficha antes de proponer un cargo. La mejora específica aporta un solo candidato por ciudad y no llama al planificador de mejoras generales de esa ciudad.

Pasar a SHIPPER los faltantes de la obra prioritaria, la hora de inicio y la previsión de SIMULADOR. Comparar excedentes de ciudades de otras islas y repartir el envío cuando acorte la última llegada. Descontar reservas, recursos y barcos ya comprometidos y preservar el abastecimiento de los donantes. Al cambiar de ciudad prioritaria, conservar las colas y envíos previos y volver a arbitrar las propuestas pendientes.

### Prioridad de las ampliaciones

Cuando la ciudad esté marcada como «En mejora», ORQUESTRADOR ejecuta [el planificador de mejoras](../../economy-planner/scripts/plan_mejoras_ciudad.mjs) antes de proponer una obra y lo vuelve a ejecutar con la cola, los costes y el presupuesto conciliados después de cada alta. Usar la selección `account_preferences.construction.priority_city_id` o el estado explícito actual de la ciudad. Marmoria [20:33] conserva sus metas de Arquitecto 35 y Carpintería 35.

| Orden | Edificios |
| --- | --- |
| Si hace falta capacidad | Depósitos y almacenes. Adelantar una ampliación si aporta espacio necesario para una obra próxima o para los débitos anteriores a una nueva entrega viable. |
| 1 | Oficina del Arquitecto |
| 2 | Carpintería |
| Intermedio | Óptico, Área de pruebas pirotécnicas y Prensa de vino. A igual prioridad, empezar por el nivel más bajo. |
| Después | Residencia del Gobernador, Palacio, Intendencia, Taberna y Museo. Después, puertos y Cronoforja, productores, ciencia y bonificaciones, defensa y edificios de comercio, alianza y especiales. El catálogo del script también asigna prioridad a los edificios de otro tipo que tengan una ampliación acreditada. |

Usar un corte de MAYOR, SIMULADOR y ESTADO con los mismos datos para comparar candidatos. Cada llamada devuelve la recomendación para un solo hueco y el orden razonado del resto. Las mejoras confirmadas hasta el final de la cola se cuentan al calcular el siguiente nivel. Las copias de un depósito, almacén o puerto se mantienen ligadas a su parcela.

- `city`: `id`, `buildings` (niveles terminados por clave del inventario), `positions` (parcela por clave), `capacity` y `protected` por material. `development_status` es opcional; al omitirlo se usa `construction.priority_city_id`. Pasar `construction` de la configuración y el `project` de esa ciudad con sus `target_levels`.
- `queue`: `total`, `occupied` y `jobs` en orden, con `building` o `building_key`, `position`, `level` objetivo y `phase` `active` o `queued`. Añadir a `pending` los intentos sin conciliar. Contar una sola vez en `reserved_slots` todos los huecos comprometidos que queden fuera de `jobs`. Si ya hay ampliaciones de depósitos en cola, aportar `capacity_after` con la capacidad acreditada para cuando terminen. Una ampliación sin ganancia conocida exige verificar la previsión antes de recomendar otro depósito.
- `quotes`: una cotización por edificio y nivel, con `building_key` o `building` y su `position`, `level`, `cost`, `starts_at`, `duration_seconds`, `source_ref` y `can_queue` acreditado. `available_at_start` contiene el saldo conservador gastable de SIMULADOR tras cargos previos, recepciones acreditadas, otras reservas y tramo protegido. Adjuntar `capacity_gain` por material para un depósito o almacén y `at_max: true` si la mejora ya no existe. Solo pasar `safe_for` con los identificadores `edificio:nivel` de una prioridad mayor cuando se ha comprobado que la obra alternativa preserva su presupuesto y fecha de inicio. Así la Carpintería y las demás obras no retrasan el Arquitecto.
- `upcoming_costs`: hasta dos costes acreditados de los próximos pasos del proyecto tras la cola, en orden. `stock_before_supply` es el material que SIMULADOR estima necesario para las obras antes de la siguiente recepción viable, si se ha calculado. El planificador añade el tramo protegido al comparar ambas referencias con la capacidad. Usar los costes con los reductores previstos y cotizaciones vigentes. Entregar a SHIPPER los faltantes y el inicio de la obra desde `supply`.

Ejecutar `node plan_mejoras_ciudad.mjs < corte-mejoras.json` desde la carpeta del script o llamar a `planificarMejorasCiudad`. Resolver primero los datos que devuelva como pendientes. Si la cola está llena, preparar el siguiente hueco con la clasificación y la previsión. Solo una recomendación con hueco y presupuesto comprobados se eleva a DELIBERACIÓN y ARBITRAJE. EXECUTOR conserva la autorización, reserva, validación de la interfaz y conciliación habituales.

### Plan operativo de los proyectos

Los cambios de ciudad prioritaria, mejoras específicas y subplanes alimentan el [Plan operativo](../../operativo-planificacion/SKILL.md). Las fechas objetivo opcionales se guardan en `planning-board-v1.operational_deadlines` por ciudad, edificio y nivel. Usar los próximos hitos y plazos del cálculo común al comparar envíos, huecos de cola y alternativas del turno.

### Normalización recurrente de edificios

Con `account_preferences.construction.normalization.enabled`, recuperar el plan enlazado y la salida `normalization` de `get_operational_plan`. La referencia es el máximo terminado del mismo tipo observado en las colonias, igual que en Ciudades del imperio. Revisar todas las ciudades propias, incluida la capital para los tipos comparables. Las copias tienen su propia parcela. Depósito y Almacén conservan referencias distintas.

Comparar el siguiente nivel de cada edificio existente por debajo de la referencia. Tratar las obras en cola o ya planificadas como pasos cubiertos. Si una lectura del edificio, de la cola o del presupuesto falta, pedirla solo cuando pueda cambiar la elección. La cola o una meta futura no elevan el nivel estándar. Valorar el efecto para ese destino, incluidos reductores, crecimiento, producción y capacidad útil.

Usar las cotizaciones vigentes y el presupuesto conservador a la hora de inicio. Entregar cada mejora viable como alternativa y reservar solo la que ORQUESTRADOR elija, preservando el vino, la defensa, los pactos y los recursos de obras comprometidas. Registrar en el diario el edificio, la ciudad, el nivel, el efecto comprobado y el próximo paso. Volver a evaluar al abrir el siguiente turno y tras cada alta de cola.

### Límite de Depósitos

La regla de la cuenta fija un máximo de **cuatro Depósitos por ciudad**. Contar cada Depósito construido, en construcción, en cola o comprometido por una orden pendiente de conciliar. Las mejoras de nivel conservan la parcela. El Almacén tiene su propia parcela y se registra por separado.

Leer `ops-config-v1.account_preferences.construction.storage_buildings`. Una excepción se guarda en `manual_exceptions` con el ID de la ciudad y el máximo de Depósitos expresamente indicado por el usuario. MAYOR verifica las parcelas y la cola antes de cursar un alta y EXECUTOR aplica el límite vigente. Un exceso observado se registra para revisión. La demolición se trata como una orden propia de la ciudad y las parcelas indicadas.

### Premium - Mercader

Consultar el [plan de acopio y Mercader Premium](premium-mercader.md) para integrar el Almacén prioritario de Novaria, los excedentes verificados que calcula SHIPPER y la comprobación previa del canje. El interruptor de Ciudades del imperio gobierna las nuevas propuestas del plan.



## Abastecimiento de todas las ciudades

Mantener abierto este plan incluso durante una mejora. Usar `stocks`, `protected` y `capacity` por ciudad y material, sus horas de observación y las previsiones de SIMULADOR. El objetivo de cada uno de los cinco materiales es su capacidad protegida frente a saqueo. Para el vino, tomar el mayor valor entre el tramo protegido más el margen mínimo y el consumo neto del horizonte. Acotar el objetivo a la capacidad de almacenamiento conocida e indicar si esta limita la reserva.

Leer `account_preferences.logistics.wine_reserve` para el horizonte `target_days` y el margen mínimo `minimum_extra`. Aplicar 7 días y 5.000 unidades como valores iniciales cuando falte una preferencia guardada. Estimar la autonomía con el inventario observado y el flujo neto negativo del mismo corte. Si falta el flujo, conservar el margen mínimo y dejar la autonomía sin estimar. Si falta la capacidad protegida, solicitar la lectura necesaria en el turno y mantener pendiente el déficit que depende de ella.

Comparar existencias previstas a la llegada con la meta por material, incluyendo las recepciones ya comprometidas una sola vez. Proteger reservas de origen y espacio de destino. Dar preferencia al vino que se agotaría antes de que pueda llegar un nuevo envío. Pasar las cargas propuestas y sus ETA al arbitraje común.

## Comercio

Aplicar el [plan de Comercio](../../trade-logistics/references/plan-comercio.md) y recuperar los intercambios abiertos con `get_trade`. Llevar a arbitraje las propuestas compatibles con el abastecimiento, los acuerdos, la flota común y los demás hitos del turno. Pasar las solicitudes de fichas de jugadores a WORLDLORD y conciliar la evidencia con MAYOR y SIMULADOR.

## Rapiña y Proyecciones culturales

Cada plan tiene su sección en Planificación. Revisar ambos en el [cierre de cada turno](cierre-turno.md), incluidos los programados en horario diurno. Mostrar la última comprobación guardada y la disponibilidad estimada por SIMULADOR.

## Planes militares

Para PvE, leer `account_preferences.barbarian_farming.island_targets` en `ops-config-v1`. Cada clave `x:y` identifica la isla objetivo. Usar las entradas `enabled: true`, el `island_id` del destino cuando conste y el `origin_city_id` de la ciudad de salida. Varias ciudades de la misma isla comparten la ficha del pueblo. El mapa explícito define los objetivos activos, incluso cuando está vacío. Los campos `preferred_origin` y `preferred_target` resumen una ruta de referencia con origen y destino independientes. Si el mapa aún no existe y el farmeo está activo, recuperar esa ruta de referencia. Los registros antiguos con solo `preferred_origin` apuntan a la isla de ese origen. Conciliar las expediciones anteriores aunque hayan cambiado las preferencias.

Elevar cada candidato seleccionado a GENERAL con su origen, coordenadas del pueblo objetivo y su observación más reciente. Aplicar las comprobaciones de aldea, guarnición, botín, capacidad, mercantes y regreso. Arbitrar contra las cargas de SHIPPER antes de comprometer barcos. Sulfuria es el origen anterior de la cuenta Atlas mientras siga vigente su registro.

El script `farmeo-barbaros.mjs` actual deduce la isla a partir de la ciudad de origen. Usarlo cuando origen y objetivo comparten isla. Para una expedición entre islas, GENERAL abre en el mapa las coordenadas del objetivo y lee el pueblo correspondiente. Comprueba en «Enviar ejército» que se puede seleccionar la ciudad de salida guardada y que el formulario conserva el pueblo objetivo. Lee el peso de tropa, los barcos necesarios para transportar tropas y botín y los tiempos completos de ida y vuelta que indique la operación. Si la interfaz solo admite la isla local, mantener la ruta pendiente de un origen viable. Si la ruta es elegible, EXECUTOR comprueba de nuevo ambos extremos y la carga en el formulario visible antes de cursar la orden arbitrada.

### Farmeo por tramos

Leer en `get_account` los registros `kind: plan` cuyo `data.content.barbarian_campaign` identifica una campaña por isla. La campaña del tablero prevalece sobre el objetivo PvE anterior de esa misma isla. Evaluar las campañas `active` en cada turno. En `paused` y `done`, seguir conciliando los movimientos ya iniciados. Marmoria [20:33] y Sulfuria [18:30] pueden operar a la vez con destacamentos y reservas de barcos sin solapamiento.

GENERAL utiliza el [flujo de inventario, refuerzo y saqueo](../../operativo-general/references/campana-barbaros.md) al inicio del turno para todas las campañas activas. Recoge un inventario militar común, verifica la aldea de cada base y usa `evaluate_barbarian_campaign` con las guarniciones disponibles, los refuerzos confirmados en tránsito y los mercantes y espacio que aportan SHIPPER y SIMULADOR. Calcula la reserva local por tipo de unidad y permite ceder el excedente de una base activa. Cuenta espadachines para flancos y dimensiona la artillería frente a la muralla. Pasa los faltantes y los lotes viables al arbitraje.

El primer nivel confirmado determina el primer tramo de hasta diez niveles. Al llegar al penúltimo nivel se calcula el tramo siguiente con las bajas estimadas y se propone solo el déficit después de descontar guarnición y traslados en curso. Usar `order.id` como referencia estable del refuerzo y asociar cada traslado cursado a su propio movimiento verificado, con origen, destino, tropas y ETA. Conciliar las llegadas con MAYOR antes de sumar tropas a la base. Si faltan donantes o datos, registrar la parte pendiente y volver a evaluarla en el siguiente turno.

Elevar los traslados y las expediciones de `raid` al arbitraje con sus tiempos y reservas. Ponderar el farmeo local viable por su botín, plazo y ocupación de flota junto con la obra vigente y las demás opciones. Preservar la defensa inmediata y el vino urgente. Preparar el saqueo desde la base cuando su guarnición comprobada supere el tramo actual (`raid.readyThrough` coincide con `stage.to`) y se hayan conciliado los movimientos que lo afecten. Revisar aldea, carga, barcos y autorización vigente. En `partial_candidate`, la campaña admite botín parcial cuando la flota completa no puede cargar todo y hay espacio para la carga prevista. Confirmar esa capacidad en el formulario y conciliar solo el botín recibido. Al ganar el nivel 50, enviar `defeated_level: 50` con la referencia del parte y cerrar el plan.

### PvP

Recuperar `pvp_plans` de `planning-board-v1`. Leer objetivo, origen, jugador, ciudad, coordenadas y estado. Un plan `planned` queda disponible para análisis cuando su alcance corresponda al turno. Aplicar el canal de DIPLOMAT, confirmar identidad y datos del objetivo y respetar los estados `draft`, `paused` y `done`.

Guardar un plan o activar un objetivo configura las opciones del siguiente turno. Las órdenes del juego requieren las comprobaciones de arbitraje, presupuesto, autorización y evidencia de EXECUTOR.
