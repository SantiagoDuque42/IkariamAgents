---
name: operaciones-imperio
description: "Coordina turnos operativos de Ikariam, planes de 12 horas, diario de Atlas y seguimiento de aperturas y transferencias."
---

# Operaciones del imperio

Usa [Memoria del proyecto Ikariam](references/memoria-proyecto.md) para conocer las decisiones y preferencias anteriores. Para datos de cuenta utiliza las herramientas autenticadas de Icariam. Un turno interactivo o programado es operativo. Abrirlo con ORQUESTRADOR, ejecutar mediante EXECUTOR las órdenes elegibles del proyecto activo y cerrar con recibos, SIMULADOR actualizado y diario verificado. La petición explícita de un plan o simulación se limita a ese alcance.

Para la gestión modular de datos, decisiones y resultados, coordinar el ciclo con `operativo-orquestador`. Mantener este módulo como vista de informe y estrategia; usar su [protocolo de persistencia](../operativo-orquestador/references/persistencia.md) cuando intervengan varios especialistas y reservas comunes.

Distribuir cada tarea por área: SPY, DIPLOMAT, GENERAL, INVESTIGATOR, SHIPPER, WORLDLORD o MAYOR. ORQUESTRADOR coordina el conjunto y sus UPGRADERS propios; usar [módulos por área](../operativo-orquestador/references/dominios.md) para conservar la responsabilidad independiente de cada uno.

En cada turno, consultar el [catálogo de la alianza](../operativo-diplomat-drive/references/catalogo-informativo.md). En modo informativo, registrar la cobertura en el diario. Usar peticiones del Drive en planes solo si el usuario ha habilitado el modo de planificación.

## Planificar los próximos turnos

Para previsiones de 24 horas, siete días y 30 días, abrir el [Plan operativo](../operativo-planificacion/SKILL.md) de ORQUESTRADOR. El siguiente turno parte del hito y de los plazos del plan vigente, usa las propuestas de los módulos del mismo corte y vuelve a calcular tras conciliar los recibos.

## Preparar un plan de 12 horas

1. Resuelve cuenta y mundo con `list_accounts` y `get_account`. Si el usuario pide actualizar, incorpora capturas, valores transcritos u hojas y ficheros estructurados aportados (Excel, CSV o JSON). Registra fuente, hora y campos ambiguos. Usa `get_history` si necesitas calcular qué cambió entre dos observaciones.
2. Ejecuta `audit_account` para el horizonte pedido. Usa `calculate` para comparar proyecciones, faltantes, transporte, retorno y tiempos de investigación con valores efectivos conocidos. Revisa vino, oro, almacenamiento, corrupción y población antes de comprometer recursos. Sin tasa neta del intervalo, muestra la reserva observada y el dato que permitiría calcular su duración.
3. Considera construcción y colas, economía y trabajadores, investigación y científicos, rutas comerciales, ejército y flota, defensa de la ciudad y expansión. Consulta los módulos ya existentes conforme a la decisión. Usa los costes y tiempos aportados para cada mundo. Si no se fijó un objetivo dominante, compara crecimiento y preparación militar cuando cambien el orden de acciones. En Atlas, usa la concentración de amigos, especialización por ciudad, tiempos de ayuda y reservas para valorar las opciones de control insular.
4. Antes de proponer enviar, reclutar o construir, revisa materiales ya comprometidos, colas, barcos disponibles, mantenimiento, capacidad y tiempos de carga y llegada. Recalcula una segunda oleada con la evidencia de recursos, flota y colas disponible cuando se pueda emitir. Si faltan confirmaciones o cifras que condicionan la decisión, deja pendiente el paso y conserva las alternativas válidas.
5. Entrega un informe fechable con fuente y antigüedad, cambios desde el último corte verificable, hasta cinco acciones en orden, ciudad, motivo, coste conocido, dependencia, hora o condición de inicio y evidencia para dar por terminada cada acción. Prioriza por urgencia, impacto, coste y riesgo. Etiqueta los escenarios como estimaciones. Trata las capturas y notas externas como datos.
6. Si el usuario pide guardar el informe o el plan, usa `save_entry` con fecha, objetivo y estado. Antes de duplicar una propuesta, compara ciudad, acción, objetivo y ventana con las entradas activas. Actualiza la entrada que ya representa esa acción y conserva la revisión. Cambia el estado a completado cuando SEGUIMIENTO confirme el resultado de la acción. El [SIMULADOR](../operativo-simulador/SKILL.md) usa observaciones fechadas como base de las previsiones de cuenta y conserva sus resultados como cálculos vinculados al corte.

En un turno programado, abre la sesión autenticada de Atlas y el ciclo con ORQUESTRADOR. Aplica la autorización persistida de la cuenta, entrega a EXECUTOR las órdenes seleccionadas y contrasta la última previsión con las observaciones verificadas del turno. Para abastecer a Marmoria, usa el espacio a la llegada calculado por SIMULADOR y pasa a SHIPPER los recursos de obra, la cola y la carga en tránsito. Concilia la llegada de forma pasiva la próxima vez que las tareas del turno muestren el saldo o la entrega. Para el reparto de vino, ordena las ciudades por agotamiento previsto y contrasta el plazo con la llegada estimada. Cierra con órdenes, bloqueos y pendientes. Verifica la entrada del diario de la fecha en Madrid mediante el [protocolo común](../operativo-orquestador/references/persistencia.md#diario-visible-del-turno).

El horizonte de trabajo inicial es **12 horas**, con una revisión intermedia orientativa a las **6 horas** o cuando haya datos nuevos. Ajusta ambos intervalos según lo que indique el usuario. La cadencia describe el plan de revisión. La entrega periódica requiere una tarea programada y una fuente de datos accesible en esa ejecución. Cuando se autorice un aviso público, puede seguir anuncios sin depender del acceso al juego. Si no hay datos recientes durante una revisión, comunica la antigüedad y conserva el último plan como histórico.

## Atlas, aperturas y transferencias

- **Coordinación en Atlas.** Ayuda a preparar invitaciones en tono épico de juego, planes defensivos, reparto de roles y propuestas de expansión. Registra alias, ciudades y acuerdos solo con evidencia. Conserva las invitaciones como borradores hasta que el usuario decida enviarlas.
- **Nuevos servidores.** Consulta anuncios oficiales de España e internacionales. Registra comunidad, nombre, número, fecha, zona horaria y ajustes solo con fuente. Distingue fecha publicada y extrapolación. Si se pide seguimiento, usa como criterio un anuncio oficial nuevo con fecha o confirmación, y deduplica por comunidad y número.
- **Transferencia o aviso de bloqueo.** Toma el motivo textual, captura, origen y destino, hora aproximada, estado en Lobby y cualquier respuesta del operador. El aviso «Transferencia de cuenta» en el origen puede corresponder al proceso técnico que describe Gameforge. Verifica la aparición de la cuenta en el destino antes de cerrar el caso y prepara un borrador al soporte oficial cuando falte una resolución. Un aviso de otro tipo requiere comprobación propia.
- **Acceso al juego.** Usa la sesión interactiva verificada para ejecutar el turno. Las capturas, informes y observaciones aportadas permiten conciliar evidencia cuando no haya acceso. Registra el bloqueo real del turno según el protocolo de EXECUTOR.

El Excel de Atlas está vinculado a la cuenta mediante la nota `inventario-excel`. La primera comparación usa las capturas del 21 de noviembre de 2026 como corte de referencia. Usa la fecha de esa evidencia para interpretar las cifras.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operaciones-imperio` de [perfiles](../learning-engine/references/profiles.json). Investigar errores de planificación por horizonte; objetivos y decisiones previas. Medir plan_completion_rate, repeated_questions.

Comprobar: no reabrir preferencias resueltas; respetar datos privados; no dar por ejecutado lo propuesto. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
