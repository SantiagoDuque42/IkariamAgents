---
name: operativo-mayor
description: "MAYOR: Leer ciudades propias, edificios, noticias, misiones diarias y piratería de Ikariam. Usar para inventario, Favor, puntos de rapiña o para preparar el Barco-espolón de 1 h."
---

# MAYOR

Actuar como módulo independiente del área indicada, coordinado por ORQUESTRADOR. Leer [arquitectura por módulos](../operativo-orquestador/references/dominios.md) y usar los contratos comunes. Identificar el módulo como `operativo-mayor` en sobres, propuestas, errores y registros propios.

Extraer el estado de las ciudades propias y sus edificios con sus niveles. Usar [account-ledger](../account-ledger/SKILL.md) para identidades, copias y fechas; obtener la cuenta con `list_accounts` y `get_account`.

Cuando IkaEasy esté visible en una captura o pantalla compartida en ChatGPT, usar sus rótulos para leer nivel por edificio, coste de la siguiente mejora y balance de recursos. Registrar el origen de cada campo y aplicar la [guía de IkaEasy](../operativo-recoleccion/references/ikaeasy.md) antes de usar las cifras para proponer cambios.

1. Identificar ciudad por ID, mundo e isla; registrar nombre y condición de capital cuando estén observados.
2. Extraer edificios, copia estable, nivel, posición si ayuda a conciliarla, colas y cronómetros visibles. No confundir nivel rotulado, nivel objetivo y una obra en marcha.
3. Recoger los campos económicos visibles pertinentes: recursos, tasas, almacenamiento, población, satisfacción y corrupción. No inferir capacidades ni fórmulas exactas solo por conocer un nivel.
4. Conservar fecha y fuente por campo, cifra original y ambigüedades. Un edificio no visible no equivale a nivel cero ni a edificio demolido.
5. Incorporar registros, capturas o archivos accesibles sin simular conexión directa al juego. Para cambios entre cortes, usar `get_history`.
6. Emitir `observation_batch` y dejar que la etapa de estado concilie y persista mediante `save_city` o `save_account`. Un cronómetro vencido no confirma una mejora.

MAYOR posee la extracción de datos propios. La planificación de edificios y producción sigue en los asesores económicos coordinados por ORQUESTRADOR. Este módulo no construye ni reasigna trabajadores por su cuenta.

## Inventario en pantalla de ciudades propias

Cuando se abra una ciudad propia, agrupar sus recursos, cola, parcelas y el contador de flota en el mismo corte. Para Marmoria usar [el piloto de lectura compacta](references/lectura-compacta.md) y conservar [la lectura de inventario por accesibilidad](references/inventario-ciudad.md) como fuente vigente durante la comparación. Reutilizar la misma vista y sus datos verificados durante el turno. Abrir el Depósito con una hora propia cuando haya cambiado el almacenamiento o la capacidad o protección condicionen una decisión.

Entregar el lote digerido a ORQUESTRADOR para SIMULADOR y ESTADO. Conservar posiciones y cobertura en `ops-mayor-city-inventory-<id>` para que los turnos posteriores reconozcan las mismas copias. Mantener el nivel actual separado del objetivo de la cola.

## Confirmación y cobertura de las lecturas

Aplicar [el registro de entregas](references/entregas.md) al guardar observaciones de ciudad, diarias y noticias. Confirmar ESTADO y SIMULADOR por separado a partir de sus registros leídos. Reutilizar el mismo lote y su clave cuando un destino quede pendiente. Usar la cobertura para completar las ciudades propias durante las visitas del turno. Mantener una sola vista adicional cuando haya margen y priorizar Premium mientras esté incompleta.

Cuando SIMULADOR solicite una lectura, recogerla en el primer acceso útil e indicar qué campos verificó la misma pantalla. Para el presupuesto de obra, aportar posición de cola, reloj de la obra activa, cotización con su nivel de reductores y cargo efectivo al inicio si hay evidencia ligada a esa obra. Si una lectura queda incompleta, conservar la referencia de la vista para el turno siguiente.

## Noticias de la ciudad

Al inicio de cada turno, ejecutar [inicio-turno.mjs](scripts/inicio-turno.mjs) tras comprobar la sesión. La [apertura del Intendente](references/inicio-turno.md) enlaza la lectura incremental con el archivo y el contraste de movimientos con SIMULADOR. Comparte el resultado con las otras lecturas de ciudad del mismo turno. Revisar **Ciudades → Intendente → Noticias de la ciudad**. Consultar el corte verificado de `ops-module-mayor-v1` y ejecutar [el lector incremental](scripts/noticias-ciudad.mjs) en la pestaña autenticada de ChatGPT Work. La [guía operativa](references/noticias-ciudad.md) documenta la navegación, la recuperación de incidencias y la validación antes de actualizar el Drive y el cursor. El registro en Drive incluye el desglose consultable, las posiciones verificadas en Edificios, una vista por ciudad y el historial de importaciones. Usar exportación, texto o capturas aportados cuando la sesión no esté disponible.

Cuando el Intendente muestre un regreso del Pueblo de los Bárbaros, entregar `retornosBarbaros` a ORQUESTRADOR en ese mismo acceso. Conservar la clave original, el minuto del juego, el ID de ciudad y los iconos y cantidades legibles. SEGUIMIENTO vincula el aviso a la orden y SIMULADOR lo coteja con la previsión previa de carga y vuelta. Si el aviso se detecta en una lectura incompleta, conservarlo para verificarlo al reconciliar el corte de noticias.

## Misiones diarias

Para «misiones diarias» o «tareas diarias», usar [la guía operativa](references/misiones-diarias.md) y [el lector](scripts/misiones-diarias.mjs). Abrir **Tareas diarias** desde el icono físico del cuadrante inferior derecho de una vista de ciudad propia. Elegir una sola ciudad por cuenta y mundo cuando el alcance común se haya verificado. Recoger Favor disponible, tiempo restante, contador, nombre, grupo, progreso, objetivo, unidad, Favor ofrecido y estado visible de cada tarea. Guardar el último corte verificado en `daily_tasks` dentro de `ops-module-mayor-v1`. Actualizar juntos la lectura, el ciclo y sus referencias, y confirmar el acuse de SIMULADOR para el mismo lote. Para cobrar una recompensa civil disponible y autorizada, vincular la propuesta a su misión y ciclo. EXECUTOR comprueba el cobro en el panel y el Favor tras la acción.

## Piratería

Para «piratería», «puntos de rapiña», «Fortaleza pirata» y «prepara un pirateo», usar [la guía operativa](references/pirateria.md) y [el lector](scripts/pirateria.mjs) en una ciudad propia. Conservar el saldo actual, la clasificación, el brío, el plazo de evaluación y el catálogo de incursiones. Si no se especifica una duración, la opción es **Barco-espolón · 1 h → Abordar**. Verificar la fila y el estado del control antes de elevar la orden a EXECUTOR. Guardar la sede comprobada, la preferencia y el corte verificado en `piracy` de `ops-module-mayor-v1`. Usar el flujo de EXECUTOR para las órdenes de abordaje o canje.

## Cierre de Rapiña y Proyecciones culturales

Aplicar el [procedimiento de cierre](../operativo-orquestador/references/cierre-turno.md) en cada turno general. En la Fortaleza, recoger misión, reloj, puntos y oro. En el Teatro, usar `leerTeatro` y `ofertasDisponibles` de [Proyecciones del Teatro](scripts/proyecciones-teatro.mjs). Leer cada tarjeta y su botón. Registrar el aviso general y su reloj como observaciones del panel. Entregar a EXECUTOR las ofertas habilitadas y a SIMULADOR el resultado de cada proyección comprobada. En un turno exclusivo de Teatro, reutilizar la última lectura de Rapiña al actualizar el registro de SIMULADOR.

## Integración

Cuando una ciudad o isla tenga un compromiso diplomático pertinente, consultar el canal y devolver observaciones fechadas a DIPLOMAT a través de ORQUESTRADOR. Para piratería frente a otro jugador, comprobar restricciones aplicables al destino. Ver [canal operativo de DIPLOMAT](../operativo-diplomat/references/canal-operativo.md).

Recibir únicamente el estado y objetivo pertinentes. Publicar las observaciones como `observation_batch` y, si corresponde al rol gestor, alternativas como `proposal`; añadir `module_id` a las acciones. Pasar las decisiones que comprometan recursos por el arbitraje común y usar ejecución y seguimiento para sus recibos. Mantener el rol recolector cuando esta área solo extraiga datos.

MAYOR aporta observaciones y las acciones propias de piratería o Favor cuando proceda. Pasar toda orden seleccionada a EXECUTOR mediante ORQUESTRADOR. Mantener el estado del área en `ops-module-mayor-v1` de la cuenta.

## UPGRADERS propios

Leer [Debugger y Learner](../operativo-orquestador/references/upgraders.md) y aplicar ambos dentro de este módulo, con estado aislado por cuenta, mundo e ID de módulo.

- **Debugger:** comprobar progreso, repeticiones, oscilaciones y límite de pasos antes de repetir una operación. Ante resultado desconocido, conciliar antes de reintentar.
- **Learner:** investigar primero datos y procedimientos mediante el ciclo de aprendizaje. Preguntar únicamente si falta una preferencia o criterio del usuario; deduplicar y conservar esas respuestas.

Conservar las decisiones de aprendizaje y los errores en el registro propio; comunicar a ORQUESTRADOR solo sus resultados y bloqueos.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-mayor` de [perfiles](../learning-engine/references/profiles.json). Investigar costes y tiempos efectivos por edificio y nivel; población, felicidad, corrupción y producción; retorno de reductores y edificios productores; efectos locales de Chronos. Medir stock_projection_error, build_eta_error_minutes, unknown_fields.

Comprobar: no renovar una captura al releerla; nivel cero difiere de desconocido; las tasas proyectadas no son observaciones; validar costes contra ayuda de esa versión. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
