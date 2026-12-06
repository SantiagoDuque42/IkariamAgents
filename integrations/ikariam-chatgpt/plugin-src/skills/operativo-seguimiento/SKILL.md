---
name: operativo-seguimiento
description: "Concilia acciones operativas de Ikariam con sus resultados y actualiza el diario; usar al confirmar construcciones, envíos, reclutamientos o cambios tras un plan."
---

# Seguimiento y conciliación

Leer los contratos `receipt` y `cycle` en [contratos comunes](../operativo-orquestador/references/contratos.schema.json) y el protocolo de [persistencia](../operativo-orquestador/references/persistencia.md).

1. Recibir de EXECUTOR los recibos y compararlos con la decisión, su `snapshot` y la intención registrada. Verificar cuenta, mundo, ciudad, ID de acción y clave de idempotencia. Usar `get_account` y `get_history` para distinguir cambios confirmados y estimaciones. Conservar el modo del recibo original al continuar su conciliación. Conciliar entregas anteriores aunque haya vencido su orden.
2. Registrar inicio y finalización por separado en `milestones` y actualizar el estado actual del recibo. Usar cola, inicio y fin para obras, y carga, navegación, entrega y vuelta para un transporte. `confirmed` exige evidencia de resultado: captura, observación inequívoca o confirmación explícita del usuario con fecha. El paso del tiempo no la sustituye. Si un recibo histórico conserva `issued` junto a una finalización acreditada, usar la confirmación más reciente para la conciliación. Mantener el ID, la clave y la evidencia anterior.
3. Actualizar inventarios por `operativo-estado` y registros mediante `account-ledger`. No descontar dos veces los gastos: el inventario nuevo ya refleja la acción; la reserva solo cubre lo aún no reflejado en ese inventario.
4. Liberar cada compromiso únicamente cuando una observación lo sustituya o una cancelación confirmada demuestre que ya no está retenido. Una obra iniciada libera materiales reflejados en stock, pero conserva su cola ocupada; un envío conserva barcos hasta confirmar disponibilidad y carga en tránsito hasta confirmar llegada.
5. Medir el resultado frente a la previsión emitida antes de observarlo, para la misma entidad, instante y unidad. Si la cuenta pide registrar todas las discrepancias comparables, incluir cada diferencia, aunque quede dentro de tolerancia, en el contraste y el cierre del turno. Conservar el dato previsto, el observado, la diferencia y su causa cuando se conozca. La evidencia validada por SEGUIMIENTO prevalece ante una estimación de SIMULADOR sobre el mismo hecho y se incorpora al siguiente corte.
6. Reabrir deliberación por nuevo dato material, objetivo cambiado, caducidad o fallo relevante. Ante resultado incierto, conciliar antes de repetir. Un fallo en un módulo no invalida evidencia independiente de otros módulos.

Entregar a [SIMULADOR](../operativo-simulador/SKILL.md) los campos nuevos validados, su fecha y unidad, y los cambios de flota o colas confirmados. Comparar primero con lo que podía preverse desde el corte anterior. Registrar magnitud, signo y causa de la diferencia cuando se conozca. Los campos ausentes conservan su propia fecha y cobertura. Introducir cada cambio confirmado en el siguiente corte.

Para envíos, aprovechar las visitas al destino por obras y otras gestiones, y las noticias o movimientos ya visibles. Un saldo coincidente permite evaluar la previsión. Usar la noticia, el movimiento o una observación inequívoca vinculada a la orden para conciliar su entrega. Mientras falte evidencia, conservar el recibo pendiente y la carga prevista, incluso si pasó la ETA.

Aplicar el [recibo por movimiento de SHIPPER](../operativo-shipper/references/flota-y-recibos.md). Conciliar salida, llegada y flota libre como hitos independientes y enviar sus claves estables a ESTADO y SIMULADOR. Comparar su hora y precisión con la previsión original. Devolver las nuevas observaciones de flota a ORQUESTRADOR y publicar en el diario mercantes iniciales, finales y reutilizados, necesidades cubiertas a tiempo y causa de cualquier remanente.

Para expediciones bárbaras, recuperar las previsiones emitidas y los avisos ya usados. Aplicar [la conciliación de expediciones](../operativo-simulador/references/expediciones.md) con los partes de GENERAL y el regreso que entrega MAYOR. Guardar el error de hora según la precisión del aviso y las diferencias por material, oro, rondas y bajas cuando sean comparables. Cerrar la descarga con noticia vinculada aunque difiera de la previsión. Confirmar las bajas por el parte y la disponibilidad mercante por la evidencia de flota. Pasar los materiales del regreso a ESTADO y SIMULADOR una sola vez.

Entregar a SIMULADOR las duraciones con dos extremos acreditados. Registrar el ID de previsión, los eventos y su precisión al cerrar la comparación. Cuando exista una validación posterior admisible para el mismo régimen, conservar la calibración local con sus evidencias y la fecha de revisión. Cerrar las solicitudes de observación de la nota cuando quede guardado el lote que las resuelve.

Guardar un ciclo `reconciled`, `partial`, `blocked` o `failed` según la evidencia. Resumir órdenes iniciadas, resultados confirmados, estados inciertos, bloqueos y próxima condición de revisión. Cerrar la misma entrada visible del turno y comprobar que el texto quedó publicado según el [protocolo de diario](../operativo-orquestador/references/persistencia.md#diario-visible-del-turno). Si falta esa escritura, conservar el estado y la entrada íntegra pendientes de recuperación en el registro del ciclo. Un intervalo de revisión es configuración del plan; los avisos periódicos necesitan una tarea programada expresamente y una fuente accesible.

Entregar a DIPLOMAT el resultado comprobado o la incidencia que afecte a un pacto, hilo o instrucción del [canal operativo](../operativo-diplomat/references/canal-operativo.md). Referenciar los IDs del recibo y del registro diplomático para actualizar la siguiente acción.

En una acción con `alliance_request_id`, devolver la conciliación y la referencia a su recibo al [seguimiento del Drive de la alianza](../operativo-diplomat-drive/references/turnos.md). Guardar si se emitió, confirmó, canceló o sigue incierta. Conservar su evidencia para evitar repetir una acción mientras se aclara el resultado.

## UPGRADERS propios

Aplicar [Debugger y Learner](../operativo-orquestador/references/upgraders.md) dentro de `operativo-seguimiento`, con estado por cuenta y mundo. Comprobar repetición y progreso antes de reintentar; conciliar resultados inciertos. Ante un error relevante, formular la pregunta correctora al usuario una sola vez y conservar el caso pendiente hasta su respuesta. No modificar los controles ni aprendizajes de otra área.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-seguimiento` de [perfiles](../learning-engine/references/profiles.json). Investigar residuos por horizonte; condiciones de replanteo; diferencia entre cambio previsto e inesperado. Medir prediction_error, unreconciled_actions.

Comprobar: comparar mismo instante y unidad; no generar observaciones desde proyecciones; alimentar el módulo causal. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
