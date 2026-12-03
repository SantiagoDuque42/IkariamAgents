---
name: operativo-orquestador
description: "ORQUESTRADOR: coordina las áreas de Ikariam, arbitra las decisiones del turno y dirige su ejecución y conciliación; usar para gestionar el imperio y coordinar sus módulos."
---

# ORQUESTRADOR

Usar esta familia para gestionar un ciclo operativo con contratos comunes. Conservar los asesores existentes como especialistas. Consultar solo los módulos necesarios; un módulo es una responsabilidad del flujo, no un agente independiente.

## Enrutar por área

Leer [módulos independientes](references/dominios.md) y el registro. Resolver nombres explícitos antes que la inferencia temática. Mantener estas responsabilidades:

- **SPY:** gestionar espías y sus informes.
- **DIPLOMAT:** gestionar mensajes, tratados, pactos y las instrucciones diplomáticas que afectan a otros módulos.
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
4. Crear o recuperar un `cycle_id` estable y registrar las revisiones de entrada. Mantener una sola escritura coordinada de compromisos por cuenta. En el turno operativo, abrir la sección de ese ID en el [diario](references/persistencia.md#diario-visible-del-turno) y anotar el acceso o su bloqueo.
5. En un turno operativo, entrar en la sesión habitual, comprobar la identidad de cuenta y mundo y validar el acceso interactivo según [EXECUTOR](../operativo-ejecucion/references/entrega-y-confirmacion.md#usar-chatgpt-work). Recuperar el último ciclo, los recibos pendientes y las previsiones anteriores para los ámbitos que se lean. Leer cada vista necesaria una vez y compartir sus observaciones fechadas, incluidas las lecturas incidentales, con ESTADO y SIMULADOR. Esto también aplica a las vistas abiertas por una consulta directa de un módulo.

Si el objetivo afecta a una relación diplomática, leer la nota `ops-module-diplomat-v1` mediante `get_account` y aplicar el [canal de DIPLOMAT](../operativo-diplomat/references/canal-operativo.md). Distribuir los efectos aplicables a cada área con la misma revisión del corte. Para un objetivo cuya identidad o afiliación pueda cambiar el resultado, resolverla con WORLDLORD. Cuando falte evidencia para una acción afectada, conservar alternativas independientes.

Cuando SPY intervenga, incluir su revisión en el corte. Antes de congelar los
presupuestos, resolver sus propuestas de reserva defensiva en
`floor_quantity` de `city:<id>:spies`, con espías en casa observados y los
compromisos en el presupuesto central. Para espionaje, exigir el contexto
`espionage/spy` de DIPLOMAT al proponer y al entregar. El [flujo de SPY](../operativo-spy/references/flujo-operativo.md)
detalla cómo recuperar informes y estimar si una misión llega a tiempo.

### Farmeo bárbaro en el turno de conexión

Si `ops-config-v1.account_preferences.barbarian_farming` está activo, incluir a GENERAL antes de repartir los mercantes para transportes ordinarios. Partir del origen de referencia y de la proyección por isla de SIMULADOR. Resolver expediciones en curso por sus movimientos e informes. Pedir una lectura puntual de la aldea y del origen cuando pueda salir una expedición en ese turno.

Pasar a DELIBERACIÓN la opción bárbara con su prioridad de cuenta, botín transportable y tiempo estimado de ocupación de los mercantes. Arbitrar el uso de esos barcos con SHIPPER en el mismo corte, aplicando el objetivo y el plazo del proyecto cuando la cuenta ordene el turno por proyectos activos. Pasar la salida, el retorno y las pérdidas observadas a SIMULADOR y seguir el resultado con la evidencia de los accesos ordinarios.

## Coordinar

- Invocar `operativo-recoleccion` para producir observaciones fechadas.
- Si se recogió un lote de juego, solicitar a [SIMULADOR](../operativo-simulador/SKILL.md) el contraste con las previsiones ya emitidas. Asociar el contraste y los cambios de ancla al lote original. Enviar al estado consolidado los campos aceptables después del contraste. Una primera lectura sin previsión comparable aporta un ancla inicial.
- Invocar `operativo-estado` para validar, conciliar y congelar un snapshot.
- Abrir el [registro de entregas](references/coordinacion.md) para el corte congelado. Enviar a cada módulo los IDs y revisiones comunes y únicamente los datos de su ámbito.
- Solicitar a SIMULADOR una previsión tras cada corte material y para cada horizonte que lo requiera. Incorporar el estado de bárbaros por isla, Santuario y ruta científica cuando haya evidencias de sus módulos de origen. Entregar la previsión a `operativo-deliberacion` junto con el mismo snapshot. Informar de series pendientes y próximas comprobaciones. Continuar con las propuestas sostenidas por observaciones si el cálculo de un ámbito falla.
- Para cada transporte a una ciudad propia, proporcionar a SHIPPER la previsión de recepción a la ETA y las reservas de recepción vigentes. Mantener la carga pendiente si falta margen calculable. Recoger confirmaciones de llegada durante la actividad habitual del turno.
- Invocar `operativo-arbitraje` para producir la `decision` seleccionada, ordenada y compatible con el presupuesto y las dependencias.
- Resolver qué acciones de esa decisión cubre la autorización vigente del usuario. Para una consulta de planificación, devolver la decisión como propuesta. En un turno operativo, guardar o recuperar la decisión y su `snapshot` por sus IDs. Pasar ambos, `authorized_action_ids`, el modo y la evidencia de sesión a [EXECUTOR](../operativo-ejecucion/SKILL.md) en el mismo ciclo. Mantener `producer: operativo-arbitraje`. EXECUTOR realiza la confirmación final de cada orden elegible con el [protocolo de ejecución](../operativo-ejecucion/references/entrega-y-confirmacion.md), sin solicitar una segunda confirmación de trámite.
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
