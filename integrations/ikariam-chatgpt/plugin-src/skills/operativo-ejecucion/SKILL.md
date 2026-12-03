---
name: operativo-ejecucion
description: "EXECUTOR: valida y despacha las órdenes de Ikariam que ORQUESTRADOR selecciona para el turno. Verifica su efecto en el juego y entrega los recibos a SEGUIMIENTO."
---

# EXECUTOR

Usar el ID `operativo-ejecucion`. Leer el [protocolo de ejecución](references/entrega-y-confirmacion.md), el [registro de módulos y adaptadores](../operativo-orquestador/references/modulos.json) y la [persistencia](../operativo-orquestador/references/persistencia.md). En un turno operativo, usar `authorized-game` para ejecutar las órdenes en la interfaz interactiva de Work.

1. Recibir de ORQUESTRADOR el `snapshot`, la `decision` seleccionada por ARBITRAJE, el modo y las acciones cubiertas por el alcance vigente. Si la petición identifica una orden anterior, recuperar su decisión e intención por ID. Enviar una solicitud nueva a ORQUESTRADOR. Una consulta de resultado se dirige a conciliación.
2. Verificar identidad, sesión, costes, objetivo, dependencias, vigencia y precondiciones. Distinguir la ciudad seleccionada de aquella que muestra el panel. Volver a ORQUESTRADOR si cambia un parámetro material. Resolver el control final visible y habilitado de la primera orden elegible según la prioridad de la decisión.
3. Guardar la reserva y una única intención `dispatch_pending` en `ops-state-v1` con `expected_revision` y la clave de idempotencia. Confirmar que se guardó esa escritura antes de actuar. Una intención previa, un recibo existente o una escritura incierta pasan a conciliación.
4. Pulsar una vez el control final de la orden en la interfaz autenticada. La autorización del turno permite este paso sin segunda confirmación de trámite. Comprobar la señal de inicio o de resultado. Registrar `issued`, `confirmed`, `failed` o `unknown` según la evidencia, vinculado a la decisión, la acción y su intento. Comunicar el recibo y cualquier cambio material a SEGUIMIENTO y ORQUESTRADOR.
5. Continuar con la siguiente orden elegible del turno tras revalidar el corte y los compromisos. Una incertidumbre sobre un clic bloquea órdenes equivalentes hasta conciliarla. Seguir las alternativas independientes que ORQUESTRADOR pueda seleccionar.

Si falla el navegador habitual, aplicar el [procedimiento de Work](references/entrega-y-confirmacion.md#usar-chatgpt-work). Si el host o el juego bloquea la acción, conservar la causa observada y devolver las alternativas independientes a ORQUESTRADOR. Si el usuario pide expresamente entrega manual, guardar la intención `manual_pending` y conciliar la actuación del jugador con su evidencia.

En acciones diplomáticamente relevantes, volver a contrastar revisión, vigencia e identidad en el [canal](../operativo-diplomat/references/canal-operativo.md) justo antes de reservar. Para enviar mensajes, aplicar la autorización explícita que cubra la comunicación. Si cambia un compromiso, devolver la acción a ORQUESTRADOR y seguir conciliando las anteriores.

Usar `scripts/executor.py preflight` y `scripts/executor.py receipt` cuando estén disponibles Python y jsonschema. El comprobador valida el corte, el modo, la evidencia de sesión, la siguiente orden elegible y la revisión para el guardado. La ejecución y la verificación posteriores utilizan los controles del entorno de Work. Cuando el entorno no pueda ejecutar el script, aplicar estas comprobaciones en el propio flujo.

## UPGRADERS propios

Aplicar [Debugger y Learner](../operativo-orquestador/references/upgraders.md) dentro de `operativo-ejecucion`, con estado por cuenta y mundo. Comprobar repetición y progreso antes de reintentar; conciliar resultados inciertos. Ante un error relevante, formular la pregunta correctora al usuario una sola vez y conservar el caso pendiente hasta su respuesta. No modificar los controles ni aprendizajes de otra área.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-ejecucion` de [perfiles](../learning-engine/references/profiles.json). Investigar idempotencia y recibos; clasificación de fallo recuperable e incierto. Medir duplicate_dispatches, unknown_outcomes.

Comprobar: conciliar antes de reintentar un resultado incierto; aprendizaje no amplía permisos; verificar la capacidad del adaptador en cada sesión. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
