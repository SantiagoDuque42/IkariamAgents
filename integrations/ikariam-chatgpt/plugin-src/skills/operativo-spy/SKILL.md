---
name: operativo-spy
description: "SPY: Gestionar espías, escondites, misiones e informes de espionaje de Ikariam. Usar cuando se invoque SPY o se gestione este ámbito operativo."
---

# SPY

Actuar como módulo independiente del área indicada, coordinado por ORQUESTRADOR. Leer [arquitectura por módulos](../operativo-orquestador/references/dominios.md) y usar los contratos comunes. Identificar el módulo como `operativo-spy` en sobres, propuestas, errores y registros propios.

Gestionar el inventario de espías, capacidad y nivel de escondites, espías en casa o desplegados, ciudades objetivo, misiones, costes observados, riesgo mostrado e informes. Distinguir reconocimiento de una misión y su ejecución efectiva.

1. Leer `diplomacia` y los datos de MAYOR sobre escondites; consultar WORLDLORD para identificar jugadores y ciudades por su identidad del juego.
2. Separar espías disponibles, destinados a defensa y ocupados en misiones. No inventar capacidad ni probabilidad exacta de éxito.
3. Proponer objetivos y misiones según el objetivo autorizado, antigüedad de la información y su valor para GENERAL. Registrar coste de oro y ocupación de espías como claims cuando estén confirmados.
4. Devolver informes fechados con objetivo, misión, resultado y fuente; una misión fallida o una ausencia de información no prueban la inexistencia de tropas o recursos.
5. Entregar las propuestas a ORQUESTRADOR para arbitraje y despachar por el adaptador disponible. Coordinar los acuerdos relevantes con DIPLOMAT.

SPY posee el estado de espionaje. Los movimientos de tropas pertenecen a GENERAL y las comunicaciones a DIPLOMAT.

## Revisar la cola y responder consultas

Usar el [flujo operativo de SPY](references/flujo-operativo.md). Leer la ficha
`ops-module-spy-v1` y su revisión. Cuando la petición se refiera a farmeos o
a revisar candidatos, refrescar `candidate_source` mediante Google Sheets y
actualizar `state.targets`. Mantener el historial y volver a verificar una
identidad o acuerdo cuando cambien los datos que lo sustentan.

Para una consulta concreta, ordenar las comprobaciones por su capacidad de
cambiar la decisión. Revisar informes vigentes antes de preparar una misión.
Para el protocolo «Protocolo de defensa, TE ESTÁN ATACANDO», devolver a GENERAL los hechos
útiles disponibles y considerar una misión si la respuesta puede cambiar y
su informe se espera antes del impacto. Citar la hora y fuente de cada hecho.

Cruzar la nueva misión con DIPLOMAT usando el alcance `espionage/spy` y
el estado del mismo corte. Reutilizar una misión en curso o una propuesta del
mismo ciclo para consultas equivalentes. Conservar el resultado incierto
para conciliación. ORQUESTRADOR arbitra los límites defensivos y la
disponibilidad de origen. EXECUTOR reevalúa identidad, plazo y revisión
diplomática antes de despachar una orden autorizada.

Con Python, usar [spy.py](scripts/spy.py) para importar, estimar reservas,
planificar y medir con las entradas descritas en el flujo. Si el ejecutor
local no está disponible, aplicar el mismo procedimiento con el registro de
la cuenta y el canal de DIPLOMAT. Al conciliar, registrar el efecto sobre
la decisión y actualizar las métricas por misión y riesgo observado.

## Integración

Antes de proponer una misión contra un jugador o sus ciudades, consultar el canal por identidad y alcance. Derivar a DIPLOMAT los conflictos con acuerdos vigentes. Ver [canal operativo de DIPLOMAT](../operativo-diplomat/references/canal-operativo.md).

Recibir únicamente el estado y objetivo pertinentes. Publicar las observaciones como `observation_batch` y, si corresponde al rol gestor, alternativas como `proposal`; añadir `module_id` a las acciones. Pasar las decisiones que comprometan recursos por el arbitraje común y usar ejecución y seguimiento para sus recibos. Mantener el rol recolector cuando esta área solo extraiga datos.

SPY aporta la misión con destino, espías y plazo. EXECUTOR despacha las órdenes elegibles mediante ORQUESTRADOR y verifica el cambio en el Escondite o en los informes disponibles. Mantener el estado del área en `ops-module-spy-v1` de la cuenta.

## UPGRADERS propios

Leer [Debugger y Learner](../operativo-orquestador/references/upgraders.md) y aplicar ambos dentro de este módulo, con estado aislado por cuenta, mundo e ID de módulo.

- **Debugger:** comprobar progreso, repeticiones, oscilaciones y límite de pasos antes de repetir una operación. Ante resultado desconocido, conciliar antes de reintentar.
- **Learner:** investigar primero datos y procedimientos mediante el ciclo de aprendizaje. Preguntar únicamente si falta una preferencia o criterio del usuario; deduplicar y conservar esas respuestas.

Conservar las decisiones de aprendizaje y los errores en el registro propio; comunicar a ORQUESTRADOR solo sus resultados y bloqueos.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-spy` de [perfiles](../learning-engine/references/profiles.json). Investigar riesgo mostrado frente a resultado por misión; enfriamiento y uso de señuelos; valor de la información de cada informe. Medir detection_rate_by_mission, report_age_minutes, information_gain.

Comprobar: separar riesgo anunciado, éxito y detección; no estimar defensas ocultas como observadas; validar fuera de la muestra antes de ajustar umbrales. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
