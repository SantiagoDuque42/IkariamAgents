---
name: operativo-arbitraje
description: "Resuelve conflictos entre propuestas operativas de Ikariam y selecciona un plan compatible con recursos, barcos y colas; usar antes de comprometer acciones de varios módulos."
---

# Arbitraje del imperio

Leer `snapshot`, `proposal` y `decision` en [contratos](../operativo-orquestador/references/contratos.schema.json), y [persistencia](../operativo-orquestador/references/persistencia.md). Reunir propuestas referidas al mismo corte.

1. Excluir acciones con datos críticos ausentes, presupuesto incierto, dependencias imposibles o costes no confirmados. Mantenerlas como rechazadas o bloqueadas con motivo concreto.
2. Ordenar por urgencia de continuidad, objetivo elegido, beneficio esperado en el horizonte, coste de oportunidad y riesgo. Conservar una alternativa de esperar cuando falten datos. No sumar puntuaciones de dominios sin una escala común explicada.
3. Aplicar los presupuestos comunes de materiales, oro, barcos, ciudadanos y colas. Restar reservas activas y mínimos de seguridad una sola vez. No usar una llegada futura como stock actual.
4. Seleccionar acciones conjuntamente y comprobar la suma de todos sus compromisos. Usar `check_plan` del [núcleo local](../operativo-orquestador/scripts/operational_kernel.py) cuando sea posible; un plan que excede presupuesto queda bloqueado.
5. Ordenar las dependencias antes que sus acciones dependientes. Reservar colas y barcos de forma conservadora durante todo el ciclo; para reutilizarlos después de un retorno o una obra, exigir un nuevo corte confirmado o una futura extensión de reservas por intervalos.
6. Releer `get_account` y las revisiones que sustentan el plan, incluida `note:ops-state-v1`. Si cambiaron, regenerar snapshot y arbitraje. Entregar la decisión a ORQUESTRADOR, que resuelve el alcance autorizado y la pasa a EXECUTOR. EXECUTOR registra los compromisos y la intención antes de despachar cada orden.

Evaluar también el [canal diplomático](../operativo-diplomat/references/canal-operativo.md) para las acciones que afecten una relación. Excluir las que incumplan un pacto o instrucción vigente, o cuyo alcance siga en revisión. Conservar el ID y el motivo en `rejected`. Incluir la revisión de DIPLOMAT en `basis_revisions` cuando el corte la use.

Producir `decision` con `producer: operativo-arbitraje`, acciones seleccionadas por prioridad, alternativas descartadas y motivo, caducidad y revisiones base. Especificar en cada acción su objetivo concreto, cantidades, costes y evidencia de inicio y resultado. La decisión seleccionada habilita el control de EXECUTOR dentro del alcance autorizado. La confirmación del inicio requiere evidencia del juego. Un conflicto al reservar exige revalidar el plan antes de entregar otra orden.

## Prioridad de farmeo bárbaro

Aplicar `account_preferences.barbarian_farming` del corte. Cuando su prioridad sea `high`, incluir el farmeo apto entre las primeras propuestas antes de comprometer mercantes para envíos ordinarios. Preservar la defensa inmediata, el suministro urgente de vino y las reservas ya comprometidas. Para considerar apta la expedición, verificar un pueblo atacable, fuerza con victoria estimada, ausencia de un saqueo en curso a ese pueblo, espacio previsto en el destino y capacidad para la carga completa. Comparar expediciones aptas por materiales esperados por mercante-hora con el tiempo completo de marcha, combate, carga y vuelta. Usar solo tiempos documentados o estimados por SIMULADOR.

Si `account_preferences.turn_objective.mode` es `active_projects`, elegir entre las propuestas factibles la que mejor avance el hito del proyecto activo. Cuando un saqueo y un envío compitan por los mismos mercantes, comparar botín por mercante-hora con el avance concreto del envío y su último plazo útil. Para una obra en cola, ese plazo es el final previsto de la obra anterior, ajustado a las dependencias de la cola. Si otra acción de mayor impacto para el proyecto necesita el presupuesto, la prioridad alta del saqueo lo mantiene en consideración. Conservar el motivo y la segunda opción viable en la decisión. Si falla la primera, revalidar el corte y seleccionar la siguiente alternativa según la preferencia del turno.

## UPGRADERS propios

Aplicar [Debugger y Learner](../operativo-orquestador/references/upgraders.md) dentro de `operativo-arbitraje`, con estado por cuenta y mundo. Comprobar repetición y progreso antes de reintentar; conciliar resultados inciertos. Ante un error relevante, formular la pregunta correctora al usuario una sola vez y conservar el caso pendiente hasta su respuesta. No modificar los controles ni aprendizajes de otra área.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-arbitraje` de [perfiles](../learning-engine/references/profiles.json). Investigar conflictos de presupuesto; dependencias y restricciones. Medir rejected_budget_conflicts, invalid_dependencies.

Comprobar: no consumir dos veces un recurso; validar revisión y vigencia; todas las acciones conservan trazabilidad. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
