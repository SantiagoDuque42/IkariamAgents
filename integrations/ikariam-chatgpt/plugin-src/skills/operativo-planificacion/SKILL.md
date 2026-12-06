---
name: operativo-planificacion
description: "PLAN OPERATIVO de Orquestador. Calcula horizontes de 24 horas, siete días y 30 días, organiza hitos de los proyectos activos y aporta necesidades fechadas a las decisiones de cada turno de Ikariam."
---

# Plan operativo

ORQUESTRADOR abre este módulo al preparar la próxima acción de un turno y cuando se cambia un objetivo del imperio. Una petición explícita de planificación conserva el alcance de cálculo.

1. Resolver cuenta, mundo y corte común. Leer la ciudad prioritaria, las mejoras específicas de `ops-config-v1`, los subplanes de `planning-board-v1` y los compromisos de `ops-state-v1`. Vincular cada obra a ciudad, clave de edificio o copia y nivel objetivo.
2. Pedir a MAYOR nivel, parcela, cola y coste efectivo de los próximos pasos capaces de cambiar el turno. Pedir a SIMULADOR presupuesto conservador a cada inicio, descontando la cola anterior y contando las recepciones acreditadas una sola vez. Si una cotización depende de un reductor futuro, vincularla al nivel y a la ventana que la sustentan.
3. Consultar `get_operational_plan({account_id, turn_open})`. Usar `turn_open: true` durante un turno abierto. Aportar nuevas lecturas, previsiones y alternativas de SHIPPER con el [contrato del corte](references/corte-operativo.md) cuando cambien un hito, su coste, su hora o el reparto de la flota. La vista «Planificación → Plan operativo» consulta el mismo cálculo.
4. Leer los tres horizontes de un solo cálculo móvil. Para 24 horas, llevar al turno abierto o al próximo las comprobaciones, envíos y obras que puedan adelantar un hito. Para siete días, seguir el coste de los niveles siguientes, fechas de la cola y oleadas de abastecimiento. Para 30 días, mantener objetivos, dependencias, ventanas y factores que condicionan su previsión. Calcular con fechas disponibles y dejar pendientes los plazos que requieran cotización, capacidad, flota o tasa nueva.
5. Entregar a SHIPPER cada faltante por material con ciudad, hito, cantidad y última llegada útil. Pedir tandas compatibles con espacio futuro, reservas del origen, tiempo de carga y vuelta. Probar reparto entre orígenes cuando adelanta la última llegada. Conservar las cargas en curso, las parcelas y los huecos ya comprometidos. El final de la obra anterior fija el plazo de abastecimiento de la siguiente que está en cola.
6. Entregar a DELIBERACIÓN los hitos, propuestas del turno y su fecha límite. Integrar las alternativas de los demás módulos con sus propias fechas y efectos sobre el mismo presupuesto. Hacer llegar a ARBITRAJE el retraso del hito si se consume hoy el material, puerto, hueco o los mercantes que necesitaría. Preservar el vino urgente, la defensa inmediata y compromisos vigentes. Una propuesta puede pasar a decisión cuando los responsables comprueben coste, fecha, dependencias y presupuesto del corte vigente.
7. Recalcular tras un cambio material de obra, recursos, objetivo, hora de llegada o compromiso. Registrar la propuesta elegida y el próximo hito en el diario del ciclo. SEGUIMIENTO cierra el paso con recibo o lectura del nivel concluido. Reusar las claves de obra y movimiento entre turnos.

## Metas y fechas

Una mejora específica guardada en «Ciudades del imperio» se incorpora automáticamente. Una fecha objetivo fijada en «Plan operativo» se aplica a la finalización de esa obra. Si el usuario pone la fecha en chat, actualizar `planning-board-v1.operational_deadlines` con su revisión y la clave `obra:<ciudad>:<edificio>:<nivel>`. Conservar el resto del tablero. Si termina antes o la meta cambia, el siguiente corte muestra los pasos vigentes.

Por ejemplo, para Novaria y la Residencia del Gobernador, resolver el nivel objetivo desde su inventario. Comparar su coste efectivo con lo que quedará al iniciar la obra. SHIPPER reparte el déficit entre orígenes viables y el siguiente turno recibe la primera salida que convenga al proyecto. Una carga pendiente de comprobar queda en el plan con su condición de revisión.

Aplicar el [límite de Depósitos](../operativo-orquestador/references/planificacion.md#límite-de-depósitos) a las altas de Depósitos, incluidas las que figuran en la cola. `storage_limit` señala un alta que superaría el máximo vigente. `storage_pending` pide la lectura necesaria.

Cuando esté activo [Premium - Mercader](../operativo-orquestador/references/premium-mercader.md), incorporar el siguiente hito del Almacén de Novaria. Usar `premiumTrader.intake` para coordinar con SHIPPER los candidatos a acopio. Preparar la oferta del Mercader cuando el Almacén y el saldo utilizable cumplan la meta.

## Inversiones

Con `account_preferences.investment_planning.enabled`, usar [Inversiones en cada turno](references/inversiones-turno.md). `get_operational_plan` devuelve `investmentPlan` con el contraste, la cobertura por candidato y las propuestas económicas del mismo corte. Registrar en el diario la inversión deliberada, el motivo si queda pendiente y su próxima lectura comprobable.

Si está habilitada la [normalización recurrente](../operativo-orquestador/references/planificacion.md#normalización-recurrente-de-edificios), `normalization` devuelve los siguientes niveles comparables, los ya cubiertos y las cotizaciones pendientes. Las mejoras presupuestadas se presentan individualmente como alternativas. Revisar su hueco, coste, utilidad y efecto sobre las obras comprometidas, y pasar las que procedan a DELIBERACIÓN y ARBITRAJE.

## Aprendizaje continuo

Aplicar Debugger y [Learner](../learning-engine/SKILL.md) con el ámbito del módulo en el [registro de Orquestador](../operativo-orquestador/references/modulos.json). Conservar la previsión anterior al recalcular. Contrastar fechas útiles de salida, inicio y fin con los recibos y con SIMULADOR. Registrar cuánto cambió el hito y qué dato explicó la diferencia.
