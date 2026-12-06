---
name: operativo-general
description: "GENERAL: Gestionar batallas terrestres, navales y contra bárbaros, defensa, ejército y flota militar de Ikariam. Usar cuando se invoque GENERAL o se gestione este ámbito operativo."
---

# GENERAL

Actuar como módulo independiente del área indicada, coordinado por ORQUESTRADOR. Leer [arquitectura por módulos](../operativo-orquestador/references/dominios.md) y usar los contratos comunes. Identificar el módulo como `operativo-general` en sobres, propuestas, errores y registros propios.

Gestionar ejército, flota militar, defensa, combates terrestres y navales, ataques y bloqueos, refuerzos y expediciones contra bárbaros. Usar [military-adviser](../military-adviser/SKILL.md) y `ejercito`, `armada`, `pirateria`, `milagros` según el caso.

1. Separar tierra, mar y enemigo bárbaro. Identificar catálogo, nivel o composición observados, tamaño de campo, equipamiento, munición, moral, reservas y llegadas.
2. Consultar `combat_catalog` y `simulate_battle` para comparar escenarios; conservar sus limitaciones y los datos ausentes.
3. Proponer composición, secuencia, logística militar y condiciones de retirada o revisión con costes, bajas estimadas, mantenimiento y disponibilidad.
4. Coordinar inteligencia con SPY, acuerdos con DIPLOMAT, efectos religiosos con INVESTIGATOR y transporte mercante con SHIPPER. GENERAL conserva el mando del combate y de los barcos de guerra.
5. Someter las propuestas al presupuesto conjunto; no usar mercantes, oro, población o recursos que otro módulo haya comprometido.
6. Conciliar resultados mediante informes y rondas confirmados. Una simulación o ETA no demuestra victoria, retorno ni liberación de barcos.

No identificar una ciudad como bárbara o como enemiga a partir de su nombre. Conservar identidades, fuente y fecha de cada operación.

## Inventario militar del imperio

Usar [inventario-militar.mjs](scripts/inventario-militar.mjs) para recoger tropas y barcos de guerra de la cuenta en un solo recorrido. Pulsar el **+** situado justo abajo a la derecha del consejero militar. En la vista general, leer las guarniciones por ciudad y la sección naval si está visible. Asociar cada cantidad al ID de la ciudad y a la unidad del catálogo.

Guardar el [corte militar fechado](references/inventario-militar.md) con su cobertura. Usar `resumirInventarioMilitar` para entregar los cambios a ORQUESTRADOR y conservar el corte completo para ESTADO. Si el panel muestra despliegues fuera de las ciudades propias o en tránsito, conservar su ubicación y referencia. Calcular las unidades libres a partir de las presentes y las reservas verificadas del turno.

## Reclutamiento terrestre

Activar [reclutamiento y traslado](references/reclutamiento-militar.md) cuando un plan militar tenga un déficit verificado o se solicite un lote concreto. Consultar el programa de formación en `ops-general-reclutamiento-v1`. Usar [reclutamiento-militar.mjs](scripts/reclutamiento-militar.mjs) para preparar el Cuartel de una ciudad propia de vino o azufre. Pasar unidades, población, materiales, oro por hora y duración del formulario al turno. Después de acreditar el lote, usar [traslado-reclutas.mjs](scripts/traslado-reclutas.mjs) para registrar su transporte con prioridad alta y revisarlo al finalizar la formación.

## Construcción naval

Usar el [procedimiento del Astillero de guerra](references/reclutamiento-militar.md#construcción-naval) ante un déficit naval acreditado o una orden concreta. Abrir `crearVistaAstillero(tab, catalogo.units.naval)` y preparar el lote con `modo: 'naval'`. Pasar el coste, la manutención y la duración observados a ARBITRAJE. Un lote aceptado genera un refuerzo naval de prioridad alta que se evalúa con el inventario de barcos. El traslado usa **Apostar flotas**.

## Traslado de tropas y barcos entre ciudades propias

Usar [traslado-militar.mjs](scripts/traslado-militar.mjs) para preparar despliegues terrestres y navales. En una campaña bárbara, recuperar el refuerzo de `order.transfers`, descontar las tropas reservadas para defensa y otras misiones y usar una clave de despacho propia para cada lote. Confirmar con el inventario de qué ciudad sale.

1. Seleccionar la ciudad de destino en el desplegable superior izquierdo y pulsar **Ver isla**. Acreditar la isla que queda abierta.
2. Cambiar el desplegable a la ciudad de origen manteniendo el mapa de destino. Pulsar sobre la ciudad de destino en ese mapa.
3. En el menú izquierdo, pulsar **Apostar tropas** o **Enviar tropas** para el ejército y **Apostar flotas** o **Enviar barcos** para la armada. Comprobar el origen, el destino, la modalidad, la disponibilidad y el resumen del viaje antes de elevar el borrador a ARBITRAJE.
4. EXECUTOR confirma una vez la orden aprobada y verifica el movimiento por ID, ruta y unidades. Si el resultado queda incierto, cotejar movimientos, guarniciones y mercantes antes de repetir. Registrar la carga, la marcha y la llegada por separado. Para un saqueo posterior desde Marmoria, contar solo las tropas cuya llegada se haya verificado.

Usar `prepararTrasladoMilitar` para navegar y ajustar las unidades. Pasar su borrador y la orden vigente a `confirmarTrasladoMilitar` dentro del flujo de EXECUTOR. Consultar el [contrato de la vista, el formulario y el diario](references/traslado-militar.md).

## Farmeo de pueblos bárbaros

Usar [farmeo-barbaros.mjs](scripts/farmeo-barbaros.mjs) para leer la aldea y preparar el saqueo de la isla de la ciudad de origen. Cuando el pueblo objetivo esté en otra isla, usar la [preparación entre islas](../operativo-orquestador/references/planificacion.md#planes-militares). Para Jugador de ejemplo en Atlas, Sulfuria [18:30] es el origen de referencia mientras la guarnición siga allí. Verificarlo en el formulario y permitir elegir otro origen del selector mediante coordenadas o ID.

1. Seleccionar el origen, pulsar «Mostrar isla» y abrir «Pueblo de los Bárbaros». Guardar nivel, isla, oro, cinco materiales, guarnición y muralla con fecha y fuente. Si el pueblo está en ruinas, conservar el estado y el plazo visible de reconstrucción. Usar la ficha de cada isla en el turno actual.
2. Abrir «Saquear» en Acciones y comprobar que la vista «Enviar ejército» indica ese origen y el pueblo. Leer los recuentos de la ciudad y los mercantes libres. Usar `combat_catalog` terrestre y `simulate_battle` con las defensas observadas. Pasar las mejoras y la Fragua solo con evidencia. Elegir una victoria estimada que minimice las bajas propias en los escenarios comparables. Si la cuenta prefiere gigantes de vapor, probarlos en la línea principal de infantería pesada. Cubrir los flancos, cuando existan, con infantería ligera disponible, como espadachines o lanceros. Los resultados son estimaciones.
3. Calcular mercantes con los cinco materiales y el peso de tropa que indique el formulario. La referencia de Atlas es 500 de capacidad por barco. Para una expedición terrestre dentro de la isla, el formulario muestra peso cero y los mercantes seleccionados se dedican al botín. El oro se registra aparte.
4. Comparar contra mercantes libres y los compromisos de SHIPPER. Si hay una opción ganadora estimada y carga suficiente, rellenar cantidades y comprobar la capacidad real. Si fallan las precondiciones, conservar la propuesta y dejar el formulario vacío. El borrador se entrega a ARBITRAJE con recursos, tropas, ventana, precondiciones y evidencia esperada.

Ejecutar `prepararFarmeoBarbaros(tab, { origen, cuenta, catalogo, simularBatalla, registrar, mercantesReservados, rellenar })` con un adaptador de pestaña Work que exponga `playwright` y `url()`. El script usa `goto()` si está disponible para cargar la vista de la ciudad por el ID verificado cuando cambia el origen. `catalogo` es el array `units.land` y `simularBatalla` recibe los argumentos de la herramienta y devuelve el objeto con `winner`, `field`, `sides` y `rounds`. `registrar` es el callback del registro de cuenta y `rellenar: false` permite comprobar un plan en seco. Traducir `account_preferences.barbarian_farming.formation` a la opción `formacion` del script. Usar `formacion: { gigantesEnFrente: true, llenarFlancos: true }` cuando la cuenta prefiera gigantes de vapor y flancos completos. Si el host no puede cargar el módulo, recorrer los mismos controles con la pestaña disponible y usar el simulador y las comprobaciones del script. La nota de cuenta `general-farmeo-barbaros-v1` guarda la referencia operativa. Mantener el último registro observado de cada isla bajo `general-barbaros-isla-<id>`.

Pasar al coordinador la salida de `leerPuebloBarbaro` o del callback `registrar` mediante `empire.py collect` y publicar el lote a SIMULADOR. Incluye la hora de captura original, nivel, estado, reconstrucción, muralla, defensores y botín disponible por isla. Al recibir un informe, publicar el resultado, botín efectivo y transición verificable, incluida una nueva defensa en el mismo nivel. Consultar el [catálogo compartido con SIMULADOR](../operativo-simulador/references/barbaros.json) y el [contrato de observación](../operativo-simulador/references/estado-paralelo.md). Pasar a SHIPPER la carga y capacidad comprometidas y a SIMULADOR el recibo de llegada cuando conste.

Entregar a SIMULADOR los escenarios del borrador elegido, `tiemposVisibles` con la etapa del formulario y los datos de botín y capacidad. Al leer el parte, vincularlo a la expedición y aportar su hora final, resolución, rondas y bajas propias. Conservar el movimiento y el parte como evidencias distintas. Usar el [ciclo de la expedición](../operativo-simulador/references/expediciones.md) para que el resultado alimente la ETA de carga y regreso.

Recoger durante los turnos los hitos que SIMULADOR pida para cada expedición de Sulfuria o Marmoria. Pasar la salida, llegada, parte y cambios de carga o vuelta que ya puedan acreditarse. Guardar el estado de la expedición y cada ETA con su propia marca temporal. La calibración local usa solo pares de hitos observados y el botín conciliado por MAYOR.

### Prioridad, salida y seguimiento

Leer la prioridad y las islas activas con su ciudad de origen en la [planificación militar](../operativo-orquestador/references/planificacion.md#planes-militares). Hacer llegar al turno una propuesta de prioridad alta antes de que SHIPPER reparta los mercantes ordinarios cuando coincidan pueblo atacable, victoria estimada, hueco para almacenar el botín y flota libre para la carga completa. Usar las previsiones de SIMULADOR como punto de partida y verificar el origen y la aldea al preparar el saqueo. Cuando el turno se ordene por proyectos activos, comparar el saqueo con las propuestas de SHIPPER antes de asignar la flota.

Cuando el alcance del turno cubra una salida seleccionada, EXECUTOR comprueba el origen activo, la aldea y su nivel, las tropas, los mercantes, el espacio de carga y el control final. Tras la reserva y la intención central, confirma una vez el envío desde «Enviar ejército». Acreditar la salida en «Milicia → Movimientos de tropas» con el ID, la hora, las tropas y los mercantes. Considerar ocupado ese contingente hasta que SIMULADOR y una lectura posterior acrediten su retorno. Conciliar botín y bajas con los informes que se observen en los accesos habituales.

## Incursión naval contra la flota bárbara

Usar el [procedimiento naval](references/incursion-naval-barbara.md) y el [script de incursión](scripts/incursion-naval-barbara.mjs) cuando haya una orden de este tipo. En Atlas, comprobar `ops-general-incursion-naval-v1` para el turno del piloto. Desde **Ver mundo**, leer la ficha nativa de la flota PvE y cruzar los barcos libres con la defensa y las reservas de las ciudades propias. Comparar las formaciones con el simulador en modo naval. Entregar a ARBITRAJE el formulario que corresponde al puerto, flota y barcos del corte mediante `attack_barbarian_fleet`. EXECUTOR confirma la salida única y remite el movimiento, las horas, el parte y el botín verificados a SIMULADOR y al diario.

## Inteligencia ante un ataque entrante

En «Protocolo de defensa, TE ESTÁN ATACANDO», enviar a SPY el ID del evento, la identidad
verificada del atacante y de la ciudad pertinente, la hora estimada de impacto
y el dato que podría cambiar la defensa. Leer primero los informes fechados.
Si hace falta una misión nueva, usar el plazo del ataque en el
[flujo de SPY](../operativo-spy/references/flujo-operativo.md). Continuar
la valoración defensiva con la evidencia disponible mientras llegue el informe.
Las incursiones piratas quedan fuera de este protocolo.

## Consulta del Excel de Farmeos

Para consultar los informes, las batallas archivadas o los recuentos de botín de Atlas, abrir `ops-general-farmeos-v1` y el [catálogo informativo](../operativo-diplomat-drive/references/catalogo-informativo.md). WORLDLORD conserva las coincidencias de ciudad. Usar ambas notas como referencia informativa con fecha y fuente.

### Cadena de inventario, refuerzo y saqueo

Para un plan activo del tablero, usar [campana-barbaros.mjs](scripts/campana-barbaros.mjs) según el [flujo de campaña](references/campana-barbaros.md). `planificarTurnoBarbaros` abre el inventario militar una vez, localiza las tropas libres por ciudad y evalúa cada aldea activa. Los lotes de refuerzo usan el script de traslados. Una vez acreditado en la base el destacamento apto para el tramo, el saqueo usa el mismo formulario de farmeo que Sulfuria.

Preparar con `prepararAccionBarbaros` solo la propuesta elegida por ARBITRAJE. Confirmar con EXECUTOR y conciliar la salida y la llegada antes de reutilizar las unidades. Aplicar esta secuencia a la ciudad e isla del plan.

## Integración

Cuando una isla tenga una [campaña por tramos](../operativo-orquestador/references/planificacion.md#farmeo-por-tramos), GENERAL evalúa su corte con `evaluate_barbarian_campaign` antes de preparar acciones. Para los traslados, usa las cantidades y orígenes de `order.transfers` y verifica los movimientos pendientes y la flota común. Para el saqueo, prepara `raid.army` desde la base local y vuelve a comprobar aldea, disponibilidad y carga con el estado del turno. Para `partial_candidate`, usa la carga parcial prevista por el plan y comprueba la capacidad en el formulario. Envía las propuestas al arbitraje y registra la salida solo después de recibir evidencia del juego.

Leer los planes PvP que correspondan al turno según la [planificación militar](../operativo-orquestador/references/planificacion.md#planes-militares). Confirmar objetivo, estado, medios disponibles y condiciones antes de elevar una propuesta a ARBITRAJE.

Antes de proponer ataques, saqueos, bloqueos, ocupaciones o apoyos a terceros, consultar el canal para ese destino y momento. Aplicar una restricción de defensa solo si el acuerdo o instrucción la incluye. Preservar la respuesta defensiva propia que quede fuera del alcance. Ver [canal operativo de DIPLOMAT](../operativo-diplomat/references/canal-operativo.md).

Recibir únicamente el estado y objetivo pertinentes. Publicar las observaciones como `observation_batch` y, si corresponde al rol gestor, alternativas como `proposal`; añadir `module_id` a las acciones. Pasar las decisiones que comprometan recursos por el arbitraje común y usar ejecución y seguimiento para sus recibos. Mantener el rol recolector cuando esta área solo extraiga datos.

GENERAL aporta la formación y el procedimiento del juego. EXECUTOR confirma la orden seleccionada a través de ORQUESTRADOR. Mantener el estado del área en `ops-module-general-v1` de la cuenta.

## UPGRADERS propios

Leer [Debugger y Learner](../operativo-orquestador/references/upgraders.md) y aplicar ambos dentro de este módulo, con estado aislado por cuenta, mundo e ID de módulo.

- **Debugger:** comprobar progreso, repeticiones, oscilaciones y límite de pasos antes de repetir una operación. Ante resultado desconocido, conciliar antes de reintentar.
- **Learner:** investigar primero datos y procedimientos mediante el ciclo de aprendizaje. Preguntar únicamente si falta una preferencia o criterio del usuario; deduplicar y conservar esas respuestas.

Conservar las decisiones de aprendizaje y los errores en el registro propio; comunicar a ORQUESTRADOR solo sus resultados y bloqueos.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-general` de [perfiles](../learning-engine/references/profiles.json). Investigar catálogo de unidades y armas por versión; prioridades de despliegue y objetivos; daño, armadura, munición, moral, curación y murallas; calibración independiente terrestre, naval y bárbara. Medir remaining_units_mae, outcome_agreement, round_count_error, catalog_coverage.

Comprobar: catálogo con procedencia por campo; mismo escenario, ronda y mejoras para comparar; separar pruebas sintéticas de informes reales; no afirmar fidelidad sin datos reservados. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.

Leer [investigación y validación de combate](references/combat-research.md). Consultar catálogo antes de investigar de nuevo. Conservar estadísticas por arma, mejoras, forja y versión; comparar informes por ronda con el escenario congelado. El banco de simulaciones propio solo mide estabilidad del software.
