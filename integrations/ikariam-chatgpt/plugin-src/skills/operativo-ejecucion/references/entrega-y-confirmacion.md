# Ejecución de órdenes y confirmación

EXECUTOR recibe la decisión seleccionada por ORQUESTRADOR y ARBITRAJE. Usar los sobres `snapshot`, `decision` y `receipt` del contrato 1.0.0. Cada acción conserva ID, clave de idempotencia, operación, objetivo, ciudad cuando corresponda, cantidades, costes, dependencias, precondiciones y evidencia esperada. La decisión mantiene su fecha límite y sus revisiones de origen.

| Dato de entrada | Fuente |
| --- | --- |
| Decisión y corte | ORQUESTRADOR y ARBITRAJE |
| Acciones autorizadas y modo | ORQUESTRADOR, a partir de la petición y la política de la cuenta |
| Reservas, intentos y recibos | Última revisión de `ops-state-v1` y referencias de los recibos |
| Sesión, coste y condiciones | Interfaz autenticada y observación fechada |

## Usar ChatGPT Work

1. Recuperar la pestaña autenticada de la cuenta en el navegador de Work. Si hace falta abrir sesión, usar el [lobby oficial de Ikariam España](https://lobby.ikariam.gameforge.com/es_ES/) y verificar en pantalla la entrada del mundo. En Atlas, comprobar `s74-es` y el jugador de la ficha. Si hay varias candidatas, resolver por cuenta y servidor. Comprobar que la sesión ofrece controles de interacción con la página.
2. Si el navegador habitual falla por disponibilidad, probar el navegador interactivo de respaldo que conserve o permita abrir la sesión autorizada. Respetar cualquier bloqueo de acceso, requisito del host o denegación de una acción. Registrar el error observado. Si solo hay capturas o lectura, usarlas para observación y conciliación y reportar el despacho bloqueado.
3. Identificar la ciudad por ID o por nombre y coordenadas. Corroborar propiedad, ocupación o relación con la cuenta según la acción. En un transporte, verificar origen y destino en el formulario de origen y el hueco a la llegada con SIMULADOR. Comparar cantidades, unidades, coste, reserva y opciones de gasto contra la decisión. Un control que ejecuta la acción forma parte del despacho.

## Validar y despachar

1. Recuperar revisiones, intención anterior y recibos. Aplicar `execution_max_age_minutes`, 30 minutos por defecto, a una lectura reciente de las precondiciones, el presupuesto y la sesión. En caso de conflicto, construir un corte nuevo, conservar las referencias existentes y volver a arbitrar.
2. Elegir la primera orden lista por prioridad dentro de las acciones autorizadas. Confirmar dependencias y contrastar el objetivo y las condiciones vigentes. Si falta un parámetro, el control no se puede validar o cambia un coste, informar del bloqueo a ORQUESTRADOR para que resuelva la alternativa.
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

## Comprobar en local

Desde la carpeta de EXECUTOR, con Python y jsonschema:

```bash
python3 scripts/executor.py preflight snapshot.json decision.json contexto.json --now 2026-12-02T11:45:00+01:00
python3 scripts/executor.py receipt decision.json recibo.json --previous recibo_anterior.json
```

Construir `contexto.json` con `account_id`, `world`, `decision_id`, `current_revisions`, `authorized_action_ids`, `confirmed_action_ids`, `dispatched_idempotency_keys` y el mapa `verified_preconditions` por acción. Incluir todas las claves que sigan pendientes de conciliación o tengan evidencia de despacho. Usar listas vacías cuando la lectura confirme su ausencia.

El modo por defecto es `authorized_adapter`. En este modo, `game_session` contiene `adapter_id: authorized-game`, `account_id`, `world`, `observed_at`, `evidence_ref` y `can_dispatch: true` a partir de la sesión autenticada e interactiva que se acaba de verificar. Si falta una comprobación, el resultado identifica por qué la orden no está lista. Para una entrega manual expresa, usar `execution_mode: manual`.

El resultado indica `next_action`, `execution_mode`, `adapter_id` y la revisión esperada de `ops-state-v1`. `expected_state_revision` permite reconocer un cambio administrativo de este mismo intento si se obtuvo de su escritura confirmada. Si no se acredita la continuidad o cambió una revisión material, reconstruir el corte. `--max-age-minutes` aplica la ventana de frescura de la cuenta.

## Conciliar

| Estado | Tratamiento |
| --- | --- |
| `dispatch_pending` | Intención central previa al despacho. Conservarla si hay incertidumbre y comprobar la orden antes de cualquier reintento |
| `manual_pending` | Entrega expresamente manual. Conservar ID, reserva y modo hasta conciliar |
| `issued` | Inicio acreditado, como el movimiento correcto o el edificio en cola |
| `confirmed` | Resultado comprobado y vinculado a la orden |
| `failed` | Fallo acreditado. Registrar la causa y evaluar otra opción en ORQUESTRADOR |
| `unknown` | Resultado incierto. Mantener compromisos hasta obtener evidencia. Si ya hay inicio acreditado, conservar `issued` |

Verificar la asociación a la orden original y guardar cada recibo con `expected_revision`. Una cancelación o expiración impide un nuevo despacho, y la conciliación de una orden anterior continúa. SEGUIMIENTO actualiza desde observaciones y libera las reservas cuyo efecto o cancelación se haya comprobado.
