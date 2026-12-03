---
name: operativo-seguimiento
description: "Concilia acciones operativas de Ikariam con sus resultados y actualiza el diario; usar al confirmar construcciones, envíos, reclutamientos o cambios tras un plan."
---

# Seguimiento y conciliación

Leer los contratos `receipt` y `cycle` en [contratos comunes](../operativo-orquestador/references/contratos.schema.json) y el protocolo de [persistencia](../operativo-orquestador/references/persistencia.md).

1. Recibir de EXECUTOR los recibos y compararlos con la decisión, su `snapshot` y la intención registrada. Verificar cuenta, mundo, ciudad, ID de acción y clave de idempotencia. Usar `get_account` y `get_history` para distinguir cambios confirmados y estimaciones. Conservar el modo del recibo original al continuar su conciliación. Conciliar entregas anteriores aunque haya vencido su orden.
2. Registrar inicio y finalización por separado. `confirmed` exige evidencia de resultado: captura, observación inequívoca o confirmación explícita del usuario con fecha. El paso del tiempo no la sustituye.
3. Actualizar inventarios por `operativo-estado` y registros mediante `account-ledger`. No descontar dos veces los gastos: el inventario nuevo ya refleja la acción; la reserva solo cubre lo aún no reflejado en ese inventario.
4. Liberar cada compromiso únicamente cuando una observación lo sustituya o una cancelación confirmada demuestre que ya no está retenido. Una obra iniciada libera materiales reflejados en stock, pero conserva su cola ocupada; un envío conserva barcos hasta confirmar disponibilidad y carga en tránsito hasta confirmar llegada.
5. Medir el resultado frente a la previsión emitida antes de observarlo, para la misma entidad, instante y unidad. Si la cuenta pide registrar todas las discrepancias comparables, incluir cada diferencia, aunque quede dentro de tolerancia, en el contraste y el cierre del turno. Conservar el dato previsto, el observado, la diferencia y su causa cuando se conozca. La evidencia validada por SEGUIMIENTO prevalece ante una estimación de SIMULADOR sobre el mismo hecho y se incorpora al siguiente corte.
6. Reabrir deliberación por nuevo dato material, objetivo cambiado, caducidad o fallo relevante. Ante resultado incierto, conciliar antes de repetir. Un fallo en un módulo no invalida evidencia independiente de otros módulos.

Entregar a [SIMULADOR](../operativo-simulador/SKILL.md) los campos nuevos validados, su fecha y unidad, y los cambios de flota o colas confirmados. Comparar primero con lo que podía preverse desde el corte anterior. Registrar magnitud, signo y causa de la diferencia cuando se conozca. Los campos ausentes conservan su propia fecha y cobertura. Introducir cada cambio confirmado en el siguiente corte.

Para envíos, aprovechar las visitas al destino por obras y otras gestiones, y las noticias o movimientos ya visibles. Un saldo coincidente permite evaluar la previsión. Usar la noticia, el movimiento o una observación inequívoca vinculada a la orden para conciliar su entrega. Mientras falte evidencia, conservar el recibo pendiente y la carga prevista, incluso si pasó la ETA.

Guardar un ciclo `reconciled`, `partial`, `blocked` o `failed` según la evidencia. Resumir órdenes iniciadas, resultados confirmados, estados inciertos, bloqueos y próxima condición de revisión. Cerrar la misma entrada visible del turno y comprobar que el texto quedó publicado según el [protocolo de diario](../operativo-orquestador/references/persistencia.md#diario-visible-del-turno). Si falta esa escritura, conservar el estado y la entrada íntegra pendientes de recuperación en el registro del ciclo. Un intervalo de revisión es configuración del plan; los avisos periódicos necesitan una tarea programada expresamente y una fuente accesible.

Entregar a DIPLOMAT el resultado comprobado o la incidencia que afecte a un pacto, hilo o instrucción del [canal operativo](../operativo-diplomat/references/canal-operativo.md). Referenciar los IDs del recibo y del registro diplomático para actualizar la siguiente acción.

## UPGRADERS propios

Aplicar [Debugger y Learner](../operativo-orquestador/references/upgraders.md) dentro de `operativo-seguimiento`, con estado por cuenta y mundo. Comprobar repetición y progreso antes de reintentar; conciliar resultados inciertos. Ante un error relevante, formular la pregunta correctora al usuario una sola vez y conservar el caso pendiente hasta su respuesta. No modificar los controles ni aprendizajes de otra área.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-seguimiento` de [perfiles](../learning-engine/references/profiles.json). Investigar residuos por horizonte; condiciones de replanteo; diferencia entre cambio previsto e inesperado. Medir prediction_error, unreconciled_actions.

Comprobar: comparar mismo instante y unidad; no generar observaciones desde proyecciones; alimentar el módulo causal. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
