# Ejecución de órdenes y confirmación

EXECUTOR recibe la decisión seleccionada por ORQUESTRADOR y ARBITRAJE. Usar los sobres `snapshot`, `decision` y `receipt` del contrato 1.0.0. Cada acción conserva ID, clave de idempotencia, operación, objetivo, ciudad cuando corresponda, cantidades, costes, dependencias, precondiciones y evidencia esperada. La decisión mantiene su fecha límite y sus revisiones de origen.

| Dato de entrada | Fuente |
| --- | --- |
| Decisión y corte | ORQUESTRADOR y ARBITRAJE |
| Acciones autorizadas y modo | ORQUESTRADOR, a partir de la petición y la política de la cuenta |
| Reservas, intentos y recibos | Última revisión de `ops-state-v1` y referencias de los recibos |
| Sesión, coste y condiciones | Interfaz autenticada y observación fechada |

## Registro del turno

Guardar el bloque `cycle.data.execution` en el informe habitual `ops-cycle-<cycle_id>`. `scheduled_at` recoge la ocurrencia de programación conocida y `opened_at` la apertura real, antes de intentar el acceso. Registrar ambos solo cuando se conozcan. Un mismo ciclo conserva su hora de apertura al retomarse. `access` comienza en `not_checked`. Registrar `verified` con `checked_at` y `evidence_ref` tras comprobar cuenta, mundo y sesión. Si el acceso falla, registrar `blocked`, el instante y la causa concreta en `detail`. Para cada programación que se active, usar el mismo arranque que en un turno interactivo. Si el acceso sigue bloqueado, guardar el diagnóstico con el ciclo y el diario. Cualquier cálculo con el último corte sigue siendo una previsión.

Conservar una sola revisión visible por orden en `order_reviews` con `action_id`, `title`, `state` y, cuando se conozcan, `reason`, `claims` y `receipt_id`. Guardar las referencias a los recibos en `output_ids.receipts` y poner `closed_at` al cerrar. Las órdenes iniciadas se cuentan por identificador o movimiento con evidencia de juego. Una orden preparada, un resultado incierto o un cálculo de SIMULADOR no se suman como órdenes acreditadas. Preservar el cierre y el estado de cada orden aunque el diario quede pendiente de escritura.

## Usar ChatGPT Work

1. Recuperar la pestaña autenticada de la cuenta en el navegador de Work. Si hace falta abrir sesión, usar el [lobby oficial de Ikariam España](https://lobby.ikariam.gameforge.com/es_ES/) y verificar en pantalla la entrada del mundo. En Atlas, comprobar `s74-es` y el jugador de la ficha. Si hay varias candidatas, resolver por cuenta y servidor. Comprobar que la sesión ofrece controles de interacción con la página.
2. Si el navegador habitual falla por disponibilidad, probar el navegador interactivo de respaldo que conserve o permita abrir la sesión autorizada. Respetar cualquier bloqueo de acceso, requisito del host o denegación de una acción. Registrar el error observado. Si solo hay capturas o lectura, usarlas para observación y conciliación y reportar el despacho bloqueado.
3. Identificar la ciudad por ID o por nombre y coordenadas. Corroborar propiedad, ocupación o relación con la cuenta según la acción. En un transporte, verificar origen y destino en el formulario de origen y el hueco a la llegada con SIMULADOR. Comparar cantidades, unidades, coste, reserva y opciones de gasto contra la decisión. Un control que ejecuta la acción forma parte del despacho.

## Validar y despachar

1. Recuperar revisiones, intención anterior y recibos. Aplicar `execution_max_age_minutes`, 30 minutos por defecto, a una lectura reciente de las precondiciones, el presupuesto y la sesión. En caso de conflicto, construir un corte nuevo, conservar las referencias existentes y volver a arbitrar.
2. Antes de preparar un control, identificar si la orden requiere aprobación específica por una instrucción del usuario, host o restricción conocida. Indicar la acción, el coste y el motivo. Registrar `awaiting_specific_authorization` y conservar las alternativas independientes. El visto bueno debe cubrir esa decisión y sus parámetros. Si cambian materialmente, volver a resolver el alcance. Una denegación del host prevalece al ejecutar y se registra con su causa. Confirmar también dependencias, presupuesto, objetivo y condiciones vigentes para elegir la primera orden lista.
3. Guardar los `claims` y la intención `dispatch_pending` juntos en `ops-state-v1` mediante una escritura con `expected_revision`. La intención identifica `decision_id`, `action_id`, clave de idempotencia, cuenta, mundo, `state`, `recorded_at`, `execution_mode: authorized_adapter` y referencia a la orden. Reutilizar únicamente una reserva idéntica. Una intención existente exige conciliación, aunque falte su recibo. Una escritura ambigua se comprueba antes de interactuar.
4. Tras confirmar que se guardó la intención de este intento, volver a comprobar la identidad de la pestaña, la vista y los parámetros del control. Pulsar el control final una sola vez. Si el host deniega el paso, conservar el motivo. Si el resultado del clic es incierto, observar antes de repetir. La preparación del formulario, el clic aislado o el paso del tiempo carecen de evidencia suficiente de inicio.
5. Observar el cambio en el juego y guardar el recibo con la referencia fechada que vincula la orden al cambio. Un inicio comprobado pasa a `issued`. El resultado final comprobado pasa a `confirmed`. Entregar ambos a SEGUIMIENTO según se observen. Volver a validar disponibilidad y revisiones para la siguiente orden del turno.

| Orden | Comprobación antes del control final | Evidencia posterior |
| --- | --- | --- |
| Transporte | Origen, destino, carga por material, flota, gasto y hueco proyectado | Movimiento de Flota mercante al emitir. Noticia o movimiento de entrega al llegar |
| Construcción | Ciudad, edificio, nivel objetivo, coste y hueco de cola | Entrada exacta en cola. Inicio y coste efectivo cuando arranque. Nivel al terminar |
| Expedición bárbara o militar | Origen, destino, unidad y cantidad, flota y coste | Movimiento correspondiente al emitir. Informe y retorno para el resultado |
| Investigación o religión | Tecnología, nivel, ciudad o deidad y coste | Cambio comprobado en el árbol, taller, templo o Santuario |
| Espionaje o piratería | Objetivo, cantidad o duración, condiciones y coste | Misión o contador activo. Informe o resultado en el panel o en noticias |
| Diaria civil | Misión, ciclo, estado disponible y recompensa | Estado de premio cobrado y saldo de Favor observado |
| Comunicación o tratado autorizado | Destinatario, texto o acuerdo y control correspondiente | Mensaje en el hilo o estado del tratado |

`manual-game` se usa para la entrega manual que el usuario solicite expresamente. Guardar una intención `manual_pending` y conservar `execution_mode: manual` al conciliar. Si se recupera una intención anterior, mantener su modo y verificar su efecto antes de emitir una orden equivalente. En registros previos, `direct_ui` identifica una salida por interfaz.

## Equivalencia entre turnos

Usar los intentos activos del estado central, los informes más recientes y los recibos enlazados. Comparar por cuenta, mundo, tipo de orden, origen, destino y efecto. Incluir `order_effect` en las nuevas decisiones que tengan identidad comprobable. Indicar `target_id` estable y `parameters` con valores canónicos. `origin_id` solo hace falta si difiere del `city_id` de la acción. En una obra, usar la parcela como objetivo y `level` como parámetro. En un transporte, emplear el ID de la ciudad destino y las cantidades positivas por material en `wood`, `wine`, `marble`, `crystal` y `sulfur`. Para otras operaciones utilizar el identificador de objetivo y los parámetros que definen el efecto, por ejemplo el nivel y la formación de una expedición. Excluir turnos, horas, costes cambiantes y estimaciones.

Una orden equivalente en estado `dispatch_pending`, `manual_pending`, `unknown` o `issued` requiere conciliación. Si falta la huella de un intento histórico, reconstruirla con la orden y el recibo vinculados. Si faltan campos y el intento podría ser la misma operación, dejar pendiente la orden hasta contrastar el movimiento, los IDs o la cola. Continuar con el trabajo independiente. Si una salida anterior ya se entregó, un nuevo envío equivalente puede volver a arbitrar con una clave nueva, previa verificación de la flota disponible y demás reservas. Renovar la clave de un intento incierto no autoriza repetirlo.

## Comprobar en local

Desde la carpeta de EXECUTOR, con Python y jsonschema:

```bash
python3 scripts/executor.py preflight snapshot.json decision.json contexto.json --now 2026-12-02T11:45:00+01:00
python3 scripts/executor.py receipt decision.json recibo.json --previous recibo_anterior.json
```

Construir `contexto.json` con `account_id`, `world`, `decision_id`, `current_revisions`, `authorized_action_ids`, `confirmed_action_ids`, `dispatched_idempotency_keys` y el mapa `verified_preconditions` por acción. Incluir todas las claves que sigan pendientes de conciliación o tengan evidencia de despacho. Usar listas vacías cuando la lectura confirme su ausencia.

Incluir `prior_attempts` con una fila vigente por clave existente que pueda afectar al corte. Cada fila lleva `idempotency_key`, `status` y `order_effect_key` o la `action` original. Si las evidencias del intento acreditan resultado o ausencia de efecto, usar `confirmed`, `failed_no_effect` o `cancelled_without_effect` según corresponda. Una orden bloqueada antes del control final por falta de aprobación usa `blocked_authorization`. Si el resultado continúa incierto, usar `unknown`. Un historial que se ha comprobado vacío se expresa con `[]`. Si falta la lectura, el comprobador deja pendientes las órdenes con efecto estructurado.

En cada acción que requiera aprobación específica, incluir `approval_requirement` con su motivo. Además del alcance habitual, `specific_authorizations` vincula el ID de la acción con la referencia al visto bueno explícito para esos parámetros en esa decisión. Si el comprobador devuelve `equivalent_order_pending`, recuperar las claves de `matching_attempt_keys` y conciliar antes de repetir. La salida `game_access` aporta el resultado de validar la sesión para el diario. Una comprobación local nunca acredita un clic o un resultado del juego.

El modo por defecto es `authorized_adapter`. En este modo, `game_session` contiene `adapter_id: authorized-game`, `account_id`, `world`, `observed_at`, `evidence_ref` y `can_dispatch: true` a partir de la sesión autenticada e interactiva que se acaba de verificar. Si falta una comprobación, el resultado identifica por qué la orden no está lista. Para una entrega manual expresa, usar `execution_mode: manual`.

El resultado indica `next_action`, `execution_mode`, `adapter_id` y la revisión esperada de `ops-state-v1`. `expected_state_revision` permite reconocer un cambio administrativo de este mismo intento si se obtuvo de su escritura confirmada. Si no se acredita la continuidad o cambió una revisión material, reconstruir el corte. `--max-age-minutes` aplica la ventana de frescura de la cuenta.

## Altas de Depósitos

Para una construcción de nivel 1, identificar el edificio por su nombre o clave y confirmar ciudad y parcela. Con el control abierto, aplicar el [límite de Depósitos](../../operativo-orquestador/references/planificacion.md#límite-de-depósitos) a los Depósitos. El Almacén se registra como edificio de capacidad separado. Revisar también [Premium - Mercader](../../operativo-orquestador/references/premium-mercader.md) para el canje en Novaria.

En el contexto del comprobador, `storage_preflight` contiene una entrada por ID de ciudad, con `complete: true`, `observed_at`, `evidence_ref`, `built_positions` y `pending_positions`. Las listas cuentan únicamente parcelas de Depósitos. El segundo grupo reúne las altas activas, en espera y pendientes de conciliación. `storage_policy` es el bloque `account_preferences.construction.storage_buildings` de la nota operativa vigente. Si hay una excepción manual, la decisión incluye `note:ops-config-v1` en sus revisiones de origen.

`storage_limit_reached` indica que el alta de un Depósito superaría el máximo vigente. Con evidencia pendiente, cotejar la lectura de la ciudad y la cola antes de volver a arbitrar.

## Conciliar

| Estado | Tratamiento |
| --- | --- |
| `dispatch_pending` | Intención central previa al despacho. Conservarla si hay incertidumbre y comprobar la orden antes de cualquier reintento |
| `manual_pending` | Entrega expresamente manual. Conservar ID, reserva y modo hasta conciliar |
| `issued` | Inicio acreditado, como el movimiento correcto o el edificio en cola |
| `confirmed` | Resultado comprobado y vinculado a la orden |
| `failed` | Fallo acreditado. Registrar la causa y evaluar otra opción en ORQUESTRADOR |
| `unknown` | Resultado incierto. Mantener compromisos hasta obtener evidencia. Si ya hay inicio acreditado, conservar `issued` |

Verificar la asociación a la orden original y guardar cada recibo con `expected_revision`, el `cycle_id` de origen y el estado actual. Guardar un mapa `milestones` con `observed_at` y `evidence_ref` por hito, preservando los hitos ya acreditados. En obras usar `queued`, `started` y `completed`. En transporte usar `loading`, `sailing`, `delivered` y `returned`. Confirmar la obra al acreditar `completed` y el envío al acreditar `delivered`. Solo liberar mercantes cuando su disponibilidad quede acreditada. Un expediente puede recibir la prueba del resultado sin contar con el hito inicial. Una ETA, un saldo coincidente o una intención registrada por sí solos no son un hito.

Si un recibo histórico conserva `issued` pero su campo `completion` tiene confirmación con evidencia, usar esa conclusión al consultar o actualizar su estado. Conservar evidencia e historial al salvar el nuevo recibo. Una cancelación o expiración impide un nuevo despacho, y la conciliación de una orden anterior continúa. SEGUIMIENTO actualiza desde observaciones y libera las reservas cuyo efecto o cancelación se haya comprobado.
