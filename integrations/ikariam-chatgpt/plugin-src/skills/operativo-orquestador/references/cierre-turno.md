# Apertura, decisiones y cierre del turno

En turnos de mañana, tarde y noche, manuales o programados, recuperar las reglas de la cuenta en `ops-config-v1.turn_workflow` y los compromisos de `ops-state-v1`. Abrir el diario con el ID estable del turno.

1. MAYOR revisa el Intendente. Archivar noticias inéditas y conciliar retornos, llegadas y recibos con SIMULADOR.
2. Obtener de todos los planes activos sus próximos hitos, dependencias, plazos y propuestas. Reutilizar el corte común y pedir solo las lecturas de barcos, colas, recursos y huecos a la llegada que puedan cambiar la elección. Identificar también qué conviene dejar para otro turno. Si un dato impide comprobar una opción, mantenerla pendiente y evaluar las independientes.
3. Elegir la siguiente acción por su contribución a los objetivos vigentes y lo que se perdería al esperar. Comparar opciones compatibles con el mismo presupuesto de recursos, flota, colas y atención operativa. Respetar los compromisos y límites de la cuenta, la defensa inmediata y el abastecimiento de vino que se agotaría antes de la próxima entrega. Ajustar el peso de las preferencias del usuario al contexto observado.
4. Tras cada orden, conciliar el recibo, actualizar el corte y volver a comparar. Si el resultado queda incierto, comprobarlo antes de intentar una orden equivalente y continuar con opciones independientes. Anotar por qué salió primero esa opción y qué condición permitiría recuperar las aplazadas.
5. Revisar los planes activos de **Rapiña** y **Proyecciones culturales** al cierre, incluso si ninguna otra orden resulta elegible. Si una ventana activa aconseja actuar antes, registrar el resultado y verificarlo al cierre. Enviar los estados a SIMULADOR antes de programar y respetar las pausas vigentes de cada plan.

En el diario del piloto, anotar por vista el modo, bytes devueltos al modelo, llamadas y respaldos, y la coincidencia de campos críticos con el lector vigente. Contar las salidas de ambos lectores si llegaron al modelo. Informar tokens del turno solo si hay una atribución verificable a esa ejecución.

## Ponderación y ejecución

Novaria, los saqueos y las reposiciones comparten flota. Un envío a Novaria puede ir primero si el hueco a la llegada está comprobado y el lote acerca el canje. Si una expedición apta pierde su ventana o el vino se agotará antes de la próxima carga, comparar el coste de demorar la expedición o el abastecimiento con lo que aporta el acopio. Una obra lista, un comercio con plazo o una propuesta de DIPLOMAT pueden adelantar cualquiera de esos pasos según su efecto y la situación del turno.

Para el lote cultural, el saldo es la suma de niveles de todos los museos, menos los acuerdos vigentes y las solicitudes salientes pendientes. Incluir los intentos sin conciliar solo cuando aún no figuren entre las pendientes. Aplicar también el máximo de diez solicitudes por turno y las reservas de ese turno. Verificar el cupo con [DIPLOMAT](../../operativo-diplomat-cultural/references/procedimiento.md) antes de enviar.

Con el corte conciliado y las propuestas de los módulos, usar el mismo horizonte y la misma escala de utilidad para todos los planes. Evaluar el beneficio que cabe esperar dentro del horizonte (`impact`), la pérdida adicional de esperar que ese beneficio aún no refleja (`delay_cost`) y el coste de oportunidad que no esté ya cubierto por el presupuesto común (`opportunity_cost`). Estimar con las observaciones disponibles y documentar por qué cambia la prioridad. Contar una sola vez el avance cuando varias acciones contribuyen al mismo hito. Reservar `latest_start_at` para un cierre o plazo acreditado. Identificar en `exclusive_group` variantes que producirían el mismo efecto.

Con Python y jsonschema disponibles, ejecutar desde la raíz del plugin:

```bash
python3 skills/operativo-orquestador/scripts/operational_kernel.py arbitrate snapshot.json arbitration.json --now "$IKARIAM_CUT_TIME"
```

Usar en `IKARIAM_CUT_TIME` la fecha y hora del corte en ISO con zona. Pasar `snapshot.json` con el corte vigente y `arbitration.json` con `id`, `objective`, `expires_at`, `proposals` y `assessments`. Cada evaluación se indexa por ID de acción e incluye los tres valores comparables, `reason` y `evidence_refs`. Para un turno operativo, mantener como propuestas las órdenes cuyo visto bueno siga pendiente y elegir entre las opciones autorizadas. Usar `decision` y `next_action_id` de la respuesta válida. Cursar solo esa acción tras las comprobaciones de EXECUTOR. El resto de acciones de la decisión sirve para comparar compromisos y estará sujeto a la siguiente conciliación. Si el script no está disponible, aplicar las mismas comprobaciones al corte y explicar la elección.

## Rapiña

Leer el plan `pirateria-por-turno-atlas` y el [procedimiento de MAYOR](../../operativo-mayor/references/pirateria.md). En Atlas, la Fortaleza está en Premium [20:31]. Cotejar el catálogo oficial y los recibos pendientes. Aplicar el selector del plan con el arranque estimado y verificar el inicio con el contador. Una misión en marcha se registra con su hora prevista de retorno. Ante «Código de seguridad», registrar el bloqueo y continuar con los planes activos. En el siguiente cierre se comprueba de nuevo la disponibilidad.

## Proyecciones culturales

Leer el plan `teatro-proyeccion-por-turno-atlas` y respetar su pausa si está vigente. Con el plan activo, abrir el Teatro de Proyección de la ciudad prioritaria y usar [el script de MAYOR y EXECUTOR](../../operativo-mayor/scripts/proyecciones-teatro.mjs). Verificar por tarjeta Drama, Comedia y Proyección cultural. Dar prioridad al estado visible y habilitado de su botón **Mostrar proyección**. El aviso general de espera puede aparecer en una cuarta tarjeta mientras las tres ofertas siguen habilitadas. Aplicar un reloj a una oferta cuando la interfaz lo vincule a esa tarjeta.

Antes de seleccionar, comprobar intentos equivalentes y guardar una única intención en `ops-theater-playback-v1` con revisión esperada. Abrir la oferta, esperar al reproductor y pulsar **Play** dentro del vídeo. El control `videoButton` del Teatro ajusta el volumen. Comprobar que avance el contador del juego o el reproductor. Si queda en 0:00 tras la espera de carga o se interrumpe, guardar la evidencia y conservar el intento pendiente hasta conciliarlo. Si vuelve al panel, contrastar el saldo y el aviso antes de repetir el mismo efecto. Las otras ofertas habilitadas siguen siendo elegibles.

Tras el final, usar el control de cobro que el juego muestre para esa proyección, si existe. Verificar el abono de 50 de Favor en el Santuario o el Intendente. Para Drama y Comedia, comparar la fila **Teatro de Proyección** del tooltip de producción antes y después en la ciudad beneficiaria. Al situar el puntero sobre la madera o el recurso de lujo de la ciudad, usar `leerBonificacionTeatro` o leer esa fila en pantalla. El recibo cita la activación comprobada del +10 % o el aviso del juego que la vincula a la proyección. Registrar por separado la apertura, el avance, el final y el premio acreditado. Guardar la duración de 12 h del bonus aparte de la disponibilidad de otra proyección. Volver a leer los botones tras cada resultado y aplicar el cupo que el juego muestre. Pasar a SIMULADOR los relojes de disponibilidad asociados a cada oferta y los efectos efectivamente observados.

## Ventanas de SIMULADOR

Entregar ambas comprobaciones en el mismo ciclo. Ejecutar `node skills/operativo-simulador/scripts/ventanas-cierre.mjs` con un objeto JSON en stdin. Usar lo siguiente.

- `account_id`, `world`, `cycle_id` y `as_of` con la hora de cierre y zona.
- `checks.piracy` y `checks.projection_theater` con `observed_at`, `source_ref`, `city_id`, `status` y un `outcome` breve. Los estados son `available`, `running`, `waiting`, `rewarded`, `unconfirmed`, `blocked_security_check`, `unavailable` y `not_checked`.
- `windows` por plan con `precision` (`second`, `minute`, `hour` o `day`) y `source_ref`. Pasar el contador observado como `remaining_seconds` y la hora del panel como `observed_at` cuando difiera de la de la comprobación. Si consta la hora de fin de la misión acreditada, usar `available_at`. Para el Teatro, incluir únicamente relojes de disponibilidad asociados a una oferta identificada. Revalidar las horas estimadas en la siguiente vista.

Guardar el resultado de SIMULADOR en `ops-sim-recurring-actions-v1` con revisión esperada. Conservar la publicación más reciente si dos turnos coinciden. Verificar el guardado y registrar ambas comprobaciones y sus fuentes en el diario. Usar los `milestones` como hitos de `cierre_turno_atlas.mjs` junto con los de flota, obra y transporte del mismo corte. Mantener el régimen diurno de Atlas y el descanso nocturno de 90–120 minutos. Con un reloj desconocido o un bloqueo, la revisión ordinaria sigue al cierre del próximo turno.


## Prueba de cierre y recuperación

Separar el resultado del turno del estado de publicación del diario. Conservar el mismo ID de ocurrencia, la hora programada con zona, la de apertura efectiva y la de cierre verificada. Añadir a `execution` la revisión conocida de la política en `policy_revision`, la referencia de cierre en `close_evidence_ref` y `journal_publication: {status, ref, observed_at}` por separado. Tras recuperar, no confundir un arranque programado con una apertura verificada. El comprobador puro [check-turn-continuity](../scripts/check-turn-continuity.mjs) distingue `publish_journal_only`, `check_journal_only` y `reconcile_before_retry`. Un fallo del diario no reabre el turno ni autoriza reemitir órdenes. Con una orden incierta conservar la misma clave y conciliar antes de intentar otra equivalente.
