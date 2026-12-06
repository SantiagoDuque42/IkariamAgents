---
name: operativo-orquestador
description: "ORQUESTRADOR: coordina las áreas de Ikariam, arbitra las decisiones del turno y dirige su ejecución y conciliación; usar para gestionar el imperio y coordinar sus módulos."
---

# ORQUESTRADOR

Usar esta familia para gestionar un ciclo operativo con contratos comunes. Conservar los asesores existentes como especialistas. Consultar solo los módulos necesarios; un módulo es una responsabilidad del flujo, no un agente independiente.

## Enrutar por área

Leer [módulos independientes](references/dominios.md) y el registro. Resolver nombres explícitos antes que la inferencia temática. Mantener estas responsabilidades:

- **SPY:** gestionar espías y sus informes.
- **DIPLOMAT:** gestionar mensajes, tratados, pactos, comercio de mercancías e instrucciones diplomáticas para otros módulos.
- **GENERAL:** gestionar batallas terrestres, marítimas y contra bárbaros.
- **INVESTIGATOR:** gestionar investigación y rezos o gestión religiosa.
- **SHIPPER:** gestionar recursos y envíos mediante mercantes y cargueros.
- **WORLDLORD:** extraer datos del mapamundi, jugadores y clanes.
- **MAYOR:** recoger datos de ciudades propias, edificios, noticias, misiones diarias y piratería. La incursión predeterminada es Barco-espolón de 1 h.

Abrir el SKILL.md del área en la ruta del registro antes de aplicar su procedimiento. Activar solo las áreas necesarias. Conservar los asesores existentes para economía, construcción y expansión. EXECUTOR es el servicio común de ejecución. Una invocación directa de EXECUTOR puede recuperar o conciliar una decisión ya arbitrada; una petición de acción nueva pasa por este coordinador.

## UPGRADERS propios

Aplicar [Debugger y Learner](references/upgraders.md) con scope propio de `operativo-orquestador`. Comprobar pasos, repeticiones y oscilación antes de reenrutar una operación. Cada área mantiene sus propios controles y casos de aprendizaje; no reiniciar su contador desde el coordinador para eludir un bloqueo.

Ante un error relevante, investigar primero con el ciclo de aprendizaje. Si la cuenta prefiere elegir una alternativa, mantener el objetivo del proyecto y volver a arbitrar con los pasos viables del corte actualizado. Resolver primero cualquier intento que pudiera haber generado la misma orden y continuar entretanto con trabajo independiente. Registrar causa, alternativa y resultado. Preguntar solo por un criterio o una autorización que falte para avanzar.

## Preparar el ciclo

1. Leer [registro de módulos](references/modulos.json) y [arquitectura](references/arquitectura.md). Resolver cuenta y mundo con `list_accounts` y `get_account`. Conservar el aislamiento entre cuentas y jugadores.
2. Leer `ops-config-v1` y `ops-state-v1`. Aplicar `account_preferences.turn_execution` cuando la cuenta la tenga configurada y comprobar su ámbito. Los turnos interactivos y programados usan `authorized_adapter` por defecto. La autorización persistida debe corresponder a esa cuenta, mundo y orden. Una consulta, simulación o petición de plan conserva su alcance de lectura o cálculo. Mantener el modo manual solo cuando se solicite expresamente.
3. Fijar objetivo, horizonte y próxima revisión. Si `account_preferences.turn_objective.mode` es `active_projects`, recuperar los proyectos activos del usuario, su próximo hito y sus dependencias. Elegir el avance más útil para ese conjunto y pasar las referencias y plazos a DELIBERACIÓN y ARBITRAJE. Usar crecimiento como objetivo inicial si falta un proyecto u objetivo, con horizonte de 12 horas y revisión orientativa de 6 horas. Adaptar los valores a lo ya autorizado.
4. Crear o recuperar un `cycle_id` estable y registrar las revisiones de entrada. Mantener una sola escritura coordinada de compromisos por cuenta. En el turno operativo, abrir la sección de ese ID en el [diario](references/persistencia.md#diario-visible-del-turno) y guardar `execution.scheduled_at` cuando se conozca, `execution.opened_at` y el resultado del acceso en el [informe del turno](../operativo-ejecucion/references/entrega-y-confirmacion.md#registro-del-turno).
5. En un turno operativo, entrar en la sesión habitual, comprobar la identidad de cuenta y mundo y validar el acceso interactivo según [EXECUTOR](../operativo-ejecucion/references/entrega-y-confirmacion.md#usar-chatgpt-work). Recuperar el último ciclo, los recibos pendientes y las previsiones anteriores para los ámbitos que se lean. Compartir las observaciones fechadas de cada vista, incluidas las incidentales, en una sola revisión del corte. Reutilizarlas mientras sirvan para la decisión. Si una orden, hito o duda material afecta a un dato, revalidar solo el ámbito afectado.
6. Tras verificar la sesión y antes de DELIBERACIÓN, ejecutar la [apertura del Intendente](../operativo-mayor/references/inicio-turno.md) en cada turno manual o programado. Usar `leerInicioTurnoConCorte` si la ciudad que se quiere leer ya está seleccionada. Guardar la lectura, archivar los avisos inéditos y entregar a SIMULADOR las llegadas para su contraste. Conciliar con ESTADO después y anotar el resultado y los pendientes en el diario.

Leer la [planificación del cuartel](references/planificacion.md) al preparar el corte. Incorporar el proyecto de la ciudad prioritaria y sus subplanes, las mejoras específicas de edificios, las metas de abastecimiento y las selecciones de PvE a las propuestas del turno. Las entradas PvP documentan objetivos que GENERAL puede analizar según su estado y el alcance del turno.

Con `account_preferences.construction.normalization.enabled`, incorporar en cada turno los candidatos de [normalización de edificios](references/planificacion.md#normalización-recurrente-de-edificios). Reutilizar las lecturas vigentes de MAYOR y pedir cola, parcela y cotización de los pasos que puedan cambiar la decisión. Comparar esas obras con los demás planes sobre el presupuesto común y recalcular tras cada recibo.

Si el objetivo afecta a una relación diplomática, leer la nota `ops-module-diplomat-v1` mediante `get_account` y aplicar el [canal de DIPLOMAT](../operativo-diplomat/references/canal-operativo.md). Distribuir los efectos aplicables a cada área con la misma revisión del corte. Para un objetivo cuya identidad o afiliación pueda cambiar el resultado, resolverla con WORLDLORD. Cuando falte evidencia para una acción afectada, conservar alternativas independientes.

Si el objetivo incluye tratados culturales o museos, pedir a [Tratados culturales](../operativo-diplomat-cultural/SKILL.md) el ranking, el cupo observado y los estados de contacto para esa cuenta y mundo. Arbitrar las propuestas `offer_cultural_treaty` de DIPLOMAT por destinatario y texto. Pasar las elegidas a EXECUTOR con el visto bueno que las cubre y seguir sus recibos. Las consultas informativas se devuelven como observaciones.

Al abrir un turno operativo, observar el fondo del consejero Diplomático tras verificar la sesión. Si el aviso amarillo aparece al abrir o durante el turno, aplicar la [bandeja de DIPLOMAT](../operativo-diplomat/references/bandeja-diplomatica.md) y llevar al arbitraje las aceptaciones culturales autorizadas. Compartir el saldo de plazas entre las aceptaciones y las ofertas que se vayan a enviar. Usar los mensajes juzgados en el mismo corte al verificar un aviso que siga visible.

Para compras o ventas en la Tienda, recuperar las órdenes de Comercio y consultar el [mercado de DIPLOMAT](../operativo-diplomat/references/tienda.md). Compartir el presupuesto de flota, oro y recursos con SHIPPER antes de repartir sus mercantes. En Atlas, comprobar `ops-diplomat-tienda-v1` durante el turno. Si la prueba de vino sigue pendiente y tiene una oferta elegible a 8, arbitrar un máximo de 500 unidades en un mercante. Usar la misma intención hasta verificar su salida y seguir la liquidación en el diario y en Comercio.

En cada turno operativo consultar el [interruptor de envíos culturales](../operativo-diplomat-cultural/references/procedimiento.md#envío-por-turnos). Con ON, incluir en el corte el lote autorizado. El saldo del imperio es la suma de niveles de todos los museos, menos los acuerdos culturales vigentes y las solicitudes salientes pendientes. Aplicar también el máximo de diez solicitudes por ciclo y descontar las reservas de ese turno sin duplicar intentos ya contabilizados. Con OFF, seguir la conciliación de ofertas existentes. Consultar este seguimiento específico de DIPLOMAT para los estados de oferta.

Cuando SPY intervenga, incluir su revisión en el corte. Antes de congelar los
presupuestos, resolver sus propuestas de reserva defensiva en
`floor_quantity` de `city:<id>:spies`, con espías en casa observados y los
compromisos en el presupuesto central. Para espionaje, exigir el contexto
`espionage/spy` de DIPLOMAT al proponer y al entregar. El [flujo de SPY](../operativo-spy/references/flujo-operativo.md)
detalla cómo recuperar informes y estimar si una misión llega a tiempo.

### Drive de la alianza

Al abrir un turno, leer el modo de `ops-module-diplomat-drive-v1`. En modo `information_only`, consignar el estado de la consulta del [catálogo informativo](../operativo-diplomat-drive/references/catalogo-informativo.md) en el diario y mantener su contenido fuera del snapshot de planificación. Solo una cuenta en modo `planning`, habilitado por instrucción expresa, puede dar peticiones a DELIBERACIÓN y ARBITRAJE.

### Entregas recuperables de MAYOR

Al abrir cada ciclo, recuperar `ops-mayor-entregas-v1.pending` y conciliar solo los acuses pendientes con las referencias ya guardadas. En cada observación de MAYOR, guardar el lote antes de distribuirlo y seguir [sus acuses](../operativo-mayor/references/entregas.md). Pasar el lote a ESTADO y SIMULADOR por el flujo de contraste del turno y registrar su ID en el cierre. Una escritura parcial habilita recuperar únicamente el destino pendiente. Archivar noticias en Drive con su propia confirmación. Cuando la lectura corta deje un hueco, anotarlo en el diario y recuperarlo con presupuesto de mantenimiento.

### Inventario de ciudades propias

Seguir la [lectura de MAYOR](../operativo-mayor/references/inventario-ciudad.md) al abrir una ciudad propia durante el turno o una consulta directa. La lectura de Marmoria [20:33] empieza en modo `sombra` de `leerCiudadCompacta`. Comparar en la misma visita recursos, mercantes y cola con la evidencia vigente. Mantener el lector actual para decidir durante la comparación. Fuera del piloto, o al faltar cobertura crítica, usar [`leerInventarioCiudad`](../operativo-mayor/scripts/inventario-ciudad.mjs) para el ámbito que falte. Conservar los edificios por parcela y la fuente de capacidad o protección de la vista de almacenamiento cuando sean necesarios.

Pasar al modelo solo los cambios, las comprobaciones pertinentes y los datos ausentes que puedan cambiar una acción. Archivar el `observation_batch` con sus fechas y referencias. Los campos que la nueva lectura no verificó conservan su `observed_at`. Registrar al cierre la comparación de Marmoria. Activar el modo `compacta` cuando coincidan los datos críticos de Marmoria en varias situaciones de turno y bajen los bytes de lectura, contando respaldos. Extender a Novaria y Sulfuria con la misma comprobación antes de usarlo en el resto del imperio.

Para actualizar un inventario incompleto, ordenar las vistas con `entregas.mjs cobertura`. Mantener las visitas necesarias para los proyectos, incorporar una ciudad adicional solo si hay margen y preferir la que esté incompleta o tenga el corte más antiguo. Comprobar almacenes cuando cambien o sean determinantes para el proyecto. Para Jugador de ejemplo en Atlas, completar primero Marmoria [20:33], ID `6002`, en la primera oportunidad con la sesión disponible. Mantener el inventario pendiente mientras falten edificios por identificar, indicando qué falta y conservando los recursos y edificios ya comprobados. Cerrar el pendiente cuando ESTADO confirme el guardado del inventario y los depósitos o almacenes visibles tengan su propia parcela y nivel. Esta comprobación se limita a pantallas de lectura.

Enviar el `observation_batch` de MAYOR a SIMULADOR para el contraste y a ESTADO para la conciliación antes de usar los edificios, recursos o almacenes en el turno. Si la lectura llega durante la ejecución, incorporar sus campos en el siguiente corte de revalidación. La falta de acceso o de cobertura de un edificio deja pendientes las decisiones que dependan de ese dato y permite utilizar el resto del corte.

### Lecturas solicitadas por SIMULADOR

En cada turno manual o programado, abrir `ops-sim-observation-requests-v1` antes de seleccionar órdenes. Usar [observation-requests](../operativo-simulador/references/prevision-aprendizaje.md#pedir-y-entregar-observaciones) para reunir los datos necesarios de todo el imperio, incluidos el Santuario, la investigación, las expediciones y las colas. Encomendar las lecturas nuevas al módulo que dispone de la vista. Aprovechar las observaciones incidentales y completar las pendientes en los accesos útiles. Integrar primero el contraste con la previsión anterior y después el ancla de ESTADO. Registrar en el diario qué se comprobó y qué depende de otro acceso, con la causa. Si falla una vista, retomar ese pendiente y continuar el resto del turno con evidencia disponible.

### Farmeo bárbaro en el turno de conexión

Si la [planificación militar](references/planificacion.md#planes-militares) tiene islas PvE activas, incluir a GENERAL antes de repartir los mercantes para transportes ordinarios. Partir del origen seleccionado y de la proyección de SIMULADOR para cada isla. Resolver expediciones en curso por sus movimientos e informes. Pedir una lectura puntual de la aldea y del origen cuando pueda salir una expedición en ese turno.

Pasar a DELIBERACIÓN las opciones bárbaras viables con su prioridad de cuenta, botín transportable y tiempo estimado de ocupación de los mercantes. Comparar la expedición y el acopio con SHIPPER en el mismo corte, junto con las demás opciones que ocupan la flota. Reservar los mercantes de la orden elegida y comprobar las llegadas y los retornos antes de asignar el resto. Pasar la salida, el retorno y las pérdidas observadas a SIMULADOR y seguir el resultado con la evidencia de los accesos ordinarios.

En cuanto ARBITRAJE seleccione la orden, pasar su clave y los datos de GENERAL a [SIMULADOR](../operativo-simulador/references/expediciones.md) para congelar la primera previsión. Guardar después las revisiones según el movimiento, el parte y los relojes de carga y vuelta. En el siguiente acceso útil, MAYOR lee las Noticias de la ciudad y entrega `retornosBarbaros` a SEGUIMIENTO y SIMULADOR aunque el turno se haya abierto por otra gestión. Recuperar las expediciones pendientes y las previsiones que existían antes de sus avisos. Actualizar el corte con el botín acreditado y registrar en el diario el resultado del contraste.

## Orden y cierre de cada turno

Aplicar la [apertura, ponderación y cierre](references/cierre-turno.md). Arbitrar todos los planes activos con el mismo corte y elegir la siguiente acción por impacto, plazo, pérdida al demorar y uso de recursos comunes. Volver a arbitrar tras cada orden y verificar al cierre los planes activos de Rapiña y Proyecciones culturales. Pasar los resultados a SIMULADOR y usar sus ventanas activas al programar. Consultar `ops-config-v1.turn_workflow` para el alcance de la cuenta.

Cuando esté previsto el piloto `ops-general-incursion-naval-v1` o haya una orden de incursión naval bárbara vigente, consultar a [GENERAL](../operativo-general/references/incursion-naval-barbara.md) después de la apertura de MAYOR. En el piloto del siguiente turno, verificar primero la ficha de **Ver mundo** y conservar los controles observados. Arbitrar su salida con los barcos de guerra disponibles y las reservas comunes. Pasar el recibo o el bloqueo a SIMULADOR y al diario. Reanudar las prioridades del turno y cerrar por el procedimiento habitual.

### Reclutamiento y transporte militar

Consultar `ops-general-reclutamiento-v1` y los planes `military_recruit_transport` abiertos al preparar el turno. Pasar a GENERAL el déficit por destino que quede tras el inventario, las reservas y los lotes ya encargados. Presupuestar población, materiales, manutención y cola del Cuartel. Tras acreditarse la formación, comparar el plazo y la necesidad del refuerzo con las demás opciones que usan mercantes. Aplicar los compromisos superiores vigentes. Consolidar el registro por lote en el [procedimiento de GENERAL](../operativo-general/references/reclutamiento-militar.md).

### Construcción y refuerzo naval

Leer en el mismo índice los lotes con `orden.modo: 'naval'`. Calcular el faltante con el inventario de barcos, la cola confirmada del Astillero y la flota en ruta, y aplicar las reservas navales. Arbitrar el gasto de población, materiales y oro por hora con el presupuesto común. Al acreditar la construcción y la disponibilidad, eleva el refuerzo hacia la necesidad indicada o la mayor flota propia con el procedimiento de **Apostar flotas**.

## Plan operativo a 24 horas, siete días y 30 días

Con el plan de inversión activo, aplicar el [canal de SIMULADOR](../operativo-planificacion/references/inversiones-turno.md) en cada turno manual o programado antes de DELIBERACIÓN. Pedir las lecturas de `investmentPlan.verificationRequests`, recuperar `investmentPlan.proposals` del corte conciliado y cotejar cada propuesta con los plazos y recursos de los demás proyectos. Registrar el resultado del contraste y devolver los recibos de ejecución al siguiente corte de SIMULADOR.

Abrir [Plan operativo](../operativo-planificacion/SKILL.md) con los proyectos y subplanes del cuartel. Tras conciliar ESTADO y obtener la previsión de SIMULADOR, calcular el próximo hito y las acciones para llegar a tiempo. Pasar los faltantes y plazos a SHIPPER antes de repartir los mercantes. Incorporar las alternativas devueltas por SHIPPER y los demás módulos a DELIBERACIÓN y ARBITRAJE con el mismo corte. Volver a calcular cuando un resultado, una fecha de llegada o la elección del usuario cambie el plan. Registrar en el diario el hito, la próxima comprobación y el efecto de la acción elegida.

## Coordinar

- Invocar `operativo-recoleccion` para producir observaciones fechadas.
- Si se recogió un lote de juego, solicitar a [SIMULADOR](../operativo-simulador/SKILL.md) el contraste con las previsiones ya emitidas. Asociar el contraste y los cambios de ancla al lote original. Enviar al estado consolidado los campos aceptables después del contraste. Una primera lectura sin previsión comparable aporta un ancla inicial.
- Invocar `operativo-estado` para validar, conciliar y congelar un snapshot.
- Abrir el [registro de entregas](references/coordinacion.md) para el corte congelado. Enviar a cada módulo los IDs y revisiones comunes y únicamente los datos de su ámbito.
- Solicitar a SIMULADOR una previsión tras cada corte material y para cada horizonte que lo requiera. Incluir la cobertura y las fechas de los datos, el estado de bárbaros por isla, el Santuario y la ruta científica cuando consten. Entregar a DELIBERACIÓN la previsión y el mismo snapshot. Incorporar las ventanas de las llegadas inciertas y las fechas de vigencia de las tasas al generar el saldo esperado y el conservador. Mantener las propuestas sostenidas por observaciones cuando falte un ámbito.
- Para cada transporte a una ciudad propia, proporcionar a SHIPPER la previsión de recepción a la ETA y las reservas de recepción vigentes. Mantener la carga pendiente si falta margen calculable. Recoger confirmaciones de llegada durante la actividad habitual del turno.
- Para cada cola relevante, usar el presupuesto de SIMULADOR por inicio de obra. Comparar llegadas previstas, déficit conservador, recursos protegidos y reductores que estarán terminados. Comunicar a SHIPPER la cantidad pendiente y la última hora útil. Si el saldo utilizable depende de una recepción o un cargo incierto, incorporar la lectura que lo resuelva.
- Invocar `operativo-arbitraje` con la [ponderación del corte](references/cierre-turno.md#ponderación-y-ejecución) para producir la `decision` y determinar qué acción sale primero con el presupuesto y las dependencias vigentes. Incluir `order_effect` con los IDs y parámetros comprobados, y `approval_requirement` para requisitos de aprobación específicos conocidos.
- Resolver qué acciones cubre la autorización vigente del usuario. Para una consulta de planificación, devolver la decisión como propuesta. En un turno operativo, pasar la decisión y el `snapshot` a [EXECUTOR](../operativo-ejecucion/SKILL.md) con `authorized_action_ids`, el modo, la evidencia de sesión y los [intentos anteriores](../operativo-ejecucion/references/entrega-y-confirmacion.md#equivalencia-entre-turnos). Mantener `producer: operativo-arbitraje`. Cuando una orden requiera autorización específica, mostrar la acción, el coste y el motivo en `execution.order_reviews`. Si ya consta el visto bueno, pasar su referencia. Despachar una acción dentro del alcance vigente, conciliarla y volver a arbitrar las alternativas independientes autorizadas.
- Recibir de EXECUTOR los estados por acción y los recibos. Pasar la evidencia a SEGUIMIENTO y revalidar el resto tras cada orden. Si cambian costes, condiciones o revisiones materiales, emitir un nuevo corte y volver a arbitrar. Conciliar toda intención de resultado incierto antes de una orden equivalente y continuar con alternativas independientes del bloqueo. Medir y reanclar SIMULADOR con las nuevas observaciones.
- Continuar dentro del turno mientras queden órdenes elegibles que avancen su objetivo. Si no puede salir ninguna, guardar el motivo observado por orden y el paso que permitiría recuperarla. Cerrar el informe del ciclo y verificar la entrada del diario. Una vista previa equivale a preparación.

No lanzar subagentes por el mero uso de esta familia. Seguir el orden topológico del registro; omitir ramas sin datos o sin relación con el objetivo. Reutilizar la salida válida de una etapa en reintentos, sin repetir escrituras ni acciones externas.

## Contratos y persistencia

Usar [contratos versionados](references/contratos.schema.json), [persistencia](references/persistencia.md) y [ejemplo ficticio](references/ejemplo-ciclo.json). Guardar sobres JSON en `save_entry.data.content`; estos contratos no añaden campos a las herramientas existentes.

Utilizar `scripts/operational_kernel.py` como comprobación local de esquema, dependencias y presupuesto cuando haya ejecutor con Python y jsonschema. Ejecutar desde esta carpeta:

```bash
python3 scripts/operational_kernel.py registry
python3 scripts/operational_kernel.py example
python3 scripts/operational_kernel.py plan snapshot.json decision.json --now 2026-11-24T18:00:00+01:00
```

El comprobador es local y no controla el juego. Si no está disponible, aplicar las mismas comprobaciones del contrato y comunicar las que no se hayan podido verificar automáticamente.

Consultar también `scripts/module_upgraders.py` para firmas de progreso, límites, preguntas deduplicadas y transiciones de aprendizaje; leer [upgraders](references/upgraders.md) antes de usar sus funciones.

## Extender

Añadir el descriptor de un área a domain_modules o el de un servicio interno a modules, con ID estable, versión, etapa, dependencias, entradas, salidas, efectos, herramientas existentes y sus propios UPGRADERS. Implementar el nuevo módulo en su propia carpeta y referenciarlo desde el registro. Mantener el contrato 1.x compatible; para una ruptura crear contrato 2.x y un adaptador explícito. Probar aislamiento, datos ausentes, fallo parcial, conflicto de revisión y reintento antes de habilitar un conector.

Una fuente inaccesible queda `unavailable`. Una implementación futura queda `planned`. El adaptador de Work es condicional a la sesión. Registrar si fue verificado, falló o estaba ausente y mantener el motivo en el turno.

## Entregar

Dar el objetivo, hora y antigüedad del corte, hasta cinco acciones priorizadas, dependencias, compromisos y siguiente condición de revisión. Distinguir recogido, calculado, propuesto, enviado y confirmado. Guardar solo lo que corresponda a la gestión solicitada y confirmar únicamente escrituras verificadas.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-orquestador` de [perfiles](../learning-engine/references/profiles.json). Investigar conflictos de prioridades y reservas; dependencias entre reglas y modelos; errores repetidos entre módulos. Medir budget_conflicts, stale_rule_uses, decision_reversals.

Comprobar: planes compatibles y reproducibles; ninguna reserva duplicada; cada cambio identifica módulos afectados. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
