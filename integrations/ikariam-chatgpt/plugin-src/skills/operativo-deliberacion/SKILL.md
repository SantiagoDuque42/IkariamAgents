---
name: operativo-deliberacion
description: "Genera alternativas operativas de Ikariam con los asesores económicos, logísticos, militares, de investigación y expansión; usar para decidir qué hacer a partir de un estado común."
---

# Deliberación operativa

Comparar los cursos viables de todos los planes vigentes con una escala común para el corte. Estimar qué cambia al actuar, esperar o reservar el presupuesto para otra opción. Proporcionar a ARBITRAJE `impact`, `delay_cost`, `opportunity_cost`, el motivo, sus referencias y el último inicio útil si está respaldado. Identificar con el mismo `exclusive_group` las acciones alternativas para una necesidad indivisible. Evitar contar dos veces el mismo beneficio entre propuestas compatibles.

Recibir propuestas de SPY, DIPLOMAT, GENERAL, INVESTIGATOR y SHIPPER según la responsabilidad declarada en el registro. Coordinar los especialistas existentes sin sustituir la identidad del módulo dueño.

Para abastecimiento propio, pedir a [SHIPPER](../operativo-shipper/references/flota-y-recibos.md) una propuesta conjunta con los faltantes de proyectos, las reposiciones útiles y la flota común. Darle los plazos, previsiones de recepción y compromisos de GENERAL y de rutas comerciales. Si una nueva lectura libera barcos, actualizar el corte y volver a comparar los pendientes. Mantener el ID de la necesidad en cada propuesta de transporte.

Recibir un `snapshot` validado y leer el contrato `proposal` de [contratos comunes](../operativo-orquestador/references/contratos.schema.json). Resolver solo los dominios relevantes.

Si existe una previsión de SIMULADOR con las mismas revisiones del corte, usarla para ordenar alternativas por riesgo de agotar vino, saturación, llegada prevista o disponibilidad futura. Referenciar su ID y explicitar los supuestos que cambien una propuesta. Calcular costes y permisos de ejecución a partir del presupuesto observado del snapshot. Cuando falte la previsión, seguir con los datos observados para las alternativas independientes y dejar condicionada cualquier carga hacia una ciudad propia cuyo margen de llegada aún no pueda calcularse.

| Dominio | Especialista existente |
| --- | --- |
| Producción, ciudadanos, edificios y reductores | `economy-planner` |
| Barcos, vino, comercio y rutas | `trade-logistics` |
| Tecnologías, científicos y taller | `research-planner` |
| Colonias, palacio y residencias | `expansion-planner` |
| Defensa, ejército, flota y combate | `military-adviser` |
| Conocimiento o mecánica incierta | `knowledge-review` |

Consultar el archivo del especialista dentro del plugin antes de usar su procedimiento. Usar `audit_account`, `calculate`, `combat_catalog` y `simulate_battle` cuando correspondan a las alternativas. No convertir la simulación de combate en certeza.

Producir una propuesta por dominio con objetivo, alternativas, efectos esperados, costes efectivos, mantenimiento, supuestos, datos faltantes, dependencias y evidencia necesaria para confirmar cada acción. Referenciar exactamente el snapshot común. Una acción con coste desconocido sigue siendo una alternativa condicionada; no presentarla como ejecutable.

Comparar crecimiento a corto, medio y largo plazo según el horizonte y la disponibilidad del jugador. Priorizar continuidad del imperio antes de puntuación. Mostrar el coste de oportunidad si cambia el orden de acciones. No afirmar un óptimo global a partir de una heurística o información parcial.

Entregar `proposal` al arbitraje. Las alternativas no reservan materiales, barcos ni colas y no modifican el juego ni la ficha.

Al proponer una acción que pueda afectar una relación, aplicar el [canal de DIPLOMAT](../operativo-diplomat/references/canal-operativo.md) y especificar identidad, tipo de acción y destino verificados. Pasar a arbitraje las alternativas compatibles y sus dependencias. Señalar las exclusiones y dudas con referencia al pacto o instrucción.

En turnos con farmeo bárbaro activo en `ops-config-v1.account_preferences.barbarian_farming`, incluir la alternativa de GENERAL al comparar los usos de la flota cuando la aldea sea elegible. Indicar isla y origen, victoria estimada, materiales y oro previstos, mercantes necesarios, tiempos y compromiso de disponibilidad hasta el retorno. Si está bloqueada, exponer el motivo al arbitraje y evaluar las alternativas del turno.

Excluir los datos del [catálogo informativo](../operativo-diplomat-drive/references/catalogo-informativo.md) cuando el modo de la cuenta sea `information_only` o no conste. Las peticiones del Drive solo pueden generar propuestas con un modo `planning` vigente y autorizado.

## Hitos del plan operativo

Usar [Plan operativo](../operativo-planificacion/SKILL.md) para vincular cada propuesta a su hito, plazo, cantidad y dependencia. Preparar con SHIPPER las cargas que puedan llegar antes del inicio previsto. Pedir a los módulos alternativas compatibles y comparar su efecto sobre la fecha del hito, incluidos la carga, los retornos y las obras anteriores. Llevar a arbitraje las propuestas con el corte y los presupuestos vigentes.

## UPGRADERS propios

Aplicar [Debugger y Learner](../operativo-orquestador/references/upgraders.md) dentro de `operativo-deliberacion`, con estado por cuenta y mundo. Comprobar repetición y progreso antes de reintentar; conciliar resultados inciertos. Ante un error relevante, formular la pregunta correctora al usuario una sola vez y conservar el caso pendiente hasta su respuesta. No modificar los controles ni aprendizajes de otra área.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-deliberacion` de [perfiles](../learning-engine/references/profiles.json). Investigar sensibilidad de prioridades a supuestos; alternativas y coste de oportunidad. Medir plan_regret, sensitivity_to_unknowns.

Comprobar: mismo snapshot para las alternativas; rango de escenarios si falta evidencia. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
