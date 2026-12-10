---
name: operativo-ejecucion
description: "EXECUTOR: valida y despacha las órdenes de Ikariam que ORQUESTRADOR selecciona para el turno. Verifica su efecto en el juego y entrega los recibos a SEGUIMIENTO."
---

# EXECUTOR

Usar el ID `operativo-ejecucion`. Leer el [protocolo de ejecución](references/entrega-y-confirmacion.md), el [registro de módulos y adaptadores](../operativo-orquestador/references/modulos.json) y la [persistencia](../operativo-orquestador/references/persistencia.md). En un turno operativo, usar `authorized-game` para ejecutar las órdenes en la interfaz interactiva de Work.

1. Recibir de ORQUESTRADOR el `snapshot`, la `decision` seleccionada por ARBITRAJE, el modo y las acciones cubiertas por el alcance vigente. Si la petición identifica una orden anterior, recuperar su decisión e intención por ID. Enviar una solicitud nueva a ORQUESTRADOR. Una consulta de resultado se dirige a conciliación.
2. Distinguir la hora programada, la apertura real del turno y la evidencia de acceso. Verificar identidad, sesión, costes, objetivo, dependencias, vigencia y precondiciones. Distinguir la ciudad seleccionada de aquella que muestra el panel. Volver a ORQUESTRADOR si cambia un parámetro material.
3. Antes de preparar el control final, devolver a ORQUESTRADOR el motivo y coste de cualquier orden que requiera un visto bueno específico aún ausente. Comparar la siguiente orden elegible con las intenciones no conciliadas de otros turnos por ciudad, destino y efecto. Guardar la reserva y una única intención `dispatch_pending` en `ops-state-v1` con `expected_revision`, la clave de idempotencia y `order_effect_key` cuando se pueda calcular. Una intención previa, un recibo existente o una escritura incierta pasan a conciliación.
4. Verificar la escritura previa y despachar solo dentro del alcance autorizado por el usuario y el host. Comprobar la señal de inicio o de resultado. Registrar `issued`, `confirmed`, `failed` o `unknown`, y el hito acreditado en `milestones` cuando corresponda. Comunicar el recibo y cualquier cambio material a SEGUIMIENTO y ORQUESTRADOR.
5. Continuar con la siguiente orden elegible del turno tras revalidar el corte y los compromisos. Una incertidumbre sobre un clic bloquea órdenes equivalentes hasta conciliarla. Seguir las alternativas independientes que ORQUESTRADOR pueda seleccionar.

En un saqueo bárbaro, comunicar al coordinador y a SIMULADOR el recibo con la clave de orden, el origen, la isla y el ID de movimiento. Registrar hora de salida, reloj leído y ETA al pueblo o al regreso cuando sean visibles. Encadenar las lecturas a la misma orden. Aplicar el [contrato de expediciones](../operativo-simulador/references/expediciones.md) al dar el aviso a SEGUIMIENTO.

Para una proyección elegida, usar `reproducirProyeccion` del [script de Teatro](../operativo-mayor/scripts/proyecciones-teatro.mjs). El registro `ops-theater-playback-v1` guarda la intención y su recibo por oferta con revisión esperada. El Favor se concilia por cuenta y las bonificaciones de producción por ciudad. Pasar una reserva que compruebe el historial equivalente antes del clic y una comprobación fechada del saldo, del abono o de la activación del bonus. Si el entorno de Work carece de acceso al script, seguir el [mismo flujo en pantalla](../operativo-orquestador/references/cierre-turno.md#proyecciones-culturales).

Si falla el navegador habitual, aplicar el [procedimiento de Work](references/entrega-y-confirmacion.md#usar-chatgpt-work). Si el host o el juego bloquea la acción, conservar la causa observada y devolver las alternativas independientes a ORQUESTRADOR. Si el usuario pide expresamente entrega manual, guardar la intención `manual_pending` y conciliar la actuación del jugador con su evidencia.

En acciones diplomáticamente relevantes, volver a contrastar revisión, vigencia e identidad en el [canal](../operativo-diplomat/references/canal-operativo.md) justo antes de reservar. Para enviar mensajes, aplicar la autorización explícita que cubra la comunicación. Si cambia un compromiso, devolver la acción a ORQUESTRADOR y seguir conciliando las anteriores.

Para `accept_cultural_treaty`, aplicar la [bandeja de DIPLOMAT](../operativo-diplomat/references/bandeja-diplomatica.md#aceptar-ofertas-culturales). Verificar el jugador y la oferta nativa abierta, reservar una plaza cultural y pulsar Aceptar en ese mensaje. Conciliar un clic incierto. Acreditar el acuerdo mediante el registro del juego con la contraparte.

Para `buy_market_goods` y `sell_market_goods`, aplicar [Tienda de DIPLOMAT](../operativo-diplomat/references/tienda.md#ejecutar-y-conciliar) con la decisión aprobada y el presupuesto de SHIPPER. Reservar la orden y contrastar el precio límite, la cantidad y los mercantes en la ficha antes del clic. Acreditar tránsito y liquidación con referencias del juego y registrar el recibo comercial. Conciliar un clic incierto antes de repetir.

Para una orden con `alliance_request_id`, revisar la referencia vigente del [Drive de la alianza](../operativo-diplomat-drive/references/turnos.md) y su plazo antes del despacho. Si hay una edición material, un resultado previo incierto o un cambio en el destino, devolver esa orden al arbitraje. La petición compartida aporta contexto y requiere el alcance autorizado por el usuario para la acción concreta.

Usar `scripts/executor.py preflight` y `scripts/executor.py receipt` cuando estén disponibles Python y jsonschema. El comprobador valida el corte, la autorización, los intentos previos, la sesión, la siguiente orden elegible y los hitos de los recibos. Cuando el entorno no pueda ejecutar el script, aplicar estas comprobaciones en el propio flujo. Usar el [registro del turno](references/entrega-y-confirmacion.md#registro-del-turno) tanto en los turnos interactivos como en los programados.

Para un despliegue terrestre o naval entre ciudades propias, seguir el [procedimiento de GENERAL](../operativo-general/SKILL.md#traslado-de-tropas-y-barcos-entre-ciudades-propias). Usar `confirmarTrasladoMilitar` con el borrador, la orden aprobada y el diario de despachos persistente. Verificar los mercantes comprometidos del turno y acreditar salida y llegada como hitos distintos. Si la pulsación dejó el resultado incierto, conciliar el movimiento antes de emitir otra orden.

En un lote vinculado a campaña bárbara, comprobar su estado y revisión en el tablero y preparar la propuesta elegida con [prepararAccionBarbaros](../operativo-general/references/campana-barbaros.md). Para el traslado, usar `confirmarTrasladoMilitar` con el diario de despachos. Para el saqueo, comprobar la aldea, el nivel y la dotación del tramo en la base, y aplicar el recibo de expedición habitual.

Para `offer_cultural_treaty`, aplicar el [procedimiento de DIPLOMAT](../operativo-diplomat-cultural/references/procedimiento.md#conexión-con-executor). Validar el destinatario, la ciudad y el texto elegidos, el cupo de museos y el visto bueno específico. Usar `confirmarOfertaCultural` con el diario central para la entrega y `conciliarOferta` con la evidencia de salida o del museo. El intento se reserva antes del clic final y se concilia antes de repetir una oferta al mismo jugador.

Para una oferta del [lote de un turno](../operativo-diplomat-cultural/references/procedimiento.md#envío-por-turnos), pasar a la confirmación el control y registro de ese `cycle_id`. Reservar con revisión la plaza de destinatario, validar el estado ON inmediatamente antes del clic y registrar cualquier bloqueo o resultado incierto en el diario. Contar los intentos previos del mismo ciclo al reanudarlo.

Antes de construir un Depósito, aplicar el [límite de Depósitos](../operativo-orquestador/references/planificacion.md#límite-de-depósitos) con una lectura vigente de las parcelas y la cola de la ciudad. Incluir las altas de Depósitos pendientes de conciliación. Para el [Mercader Premium](../operativo-orquestador/references/premium-mercader.md), verificar la oferta exacta y la autorización del gasto de Ambrosía.

Para `recruit_units`, aplicar el [procedimiento del Cuartel](../operativo-general/references/reclutamiento-militar.md). Confirmar con `confirmarReclutamiento` y el diario central tras verificar el lote, incluido su coste de manutención. Guardar la aceptación del Cuartel y su referencia en el recibo. Conciliar toda pulsación incierta antes de repetir. Al aceptar el lote, registrar el plan de transporte asociado y mantener la formación y el movimiento como hitos distintos.

Para `build_warships`, aplicar el mismo circuito persistente de `confirmarReclutamiento` con `modo: 'naval'` y comprobar el **Astillero de guerra** antes de pulsar **¡Formar!**. Acreditar el lote nuevo del Astillero y vincularlo con el plan de refuerzo naval. Conciliar la construcción y los movimientos de flotas por separado antes de repetir una orden equivalente.

Para `attack_barbarian_fleet`, usar [la incursión naval de GENERAL](../operativo-general/references/incursion-naval-barbara.md#despacho-y-seguimiento). Aplicar `confirmarIncursionNaval` tras aprobar la ruta y los barcos de guerra. Reservar por cuenta, mundo y flota antes de un clic. Acreditar el movimiento nuevo en Milicia. Si el resultado queda incierto, usar `conciliarIncursionNaval` antes de otro despacho equivalente. Pasar la salida, el combate, el botín y el retorno a SIMULADOR conforme se verifiquen y continuar con las acciones independientes del turno.

## UPGRADERS propios

Aplicar [Debugger y Learner](../operativo-orquestador/references/upgraders.md) dentro de `operativo-ejecucion`, con estado por cuenta y mundo. Comprobar repetición y progreso antes de reintentar; conciliar resultados inciertos. Ante un error relevante, formular la pregunta correctora al usuario una sola vez y conservar el caso pendiente hasta su respuesta. No modificar los controles ni aprendizajes de otra área.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-ejecucion` de [perfiles](../learning-engine/references/profiles.json). Investigar idempotencia y recibos; clasificación de fallo recuperable e incierto. Medir duplicate_dispatches, unknown_outcomes.

Comprobar: conciliar antes de reintentar un resultado incierto; aprendizaje no amplía permisos; verificar la capacidad del adaptador en cada sesión. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
