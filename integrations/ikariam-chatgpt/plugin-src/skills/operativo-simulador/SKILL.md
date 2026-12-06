---
name: operativo-simulador
description: "Mantiene el estado paralelo de Ikariam y proyecta economía, flota, colas, bárbaros, bendiciones e investigación entre observaciones de la cuenta."
---

# SIMULADOR

Mantener la previsión del imperio completo de Ikariam. En cada turno recuperar la [cola de lecturas de SIMULADOR](references/prevision-aprendizaje.md#pedir-y-entregar-observaciones) y priorizar tanto los datos que cambian decisiones como las áreas sin cobertura reciente. Guardar el inventario fechado, los hitos futuros, los intervalos de saldo y el aprendizaje validado por entidad y régimen.

En cada acceso al juego desde el plugin, recuperar la última previsión de la cuenta y aceptar lecturas útiles de cualquier vista, incluida la información incidental. ORQUESTRADOR recibe los lotes de los módulos, SIMULADOR recupera la previsión previa y ESTADO concilia las observaciones comparadas. Publicar una nueva previsión al cerrar el corte o cuando cambie un hito material. Entre lecturas, calcular al instante solicitado con el último corte disponible y mostrar su antigüedad.

Para cada entrega de MAYOR, guardar el contraste o la nueva ancla con el ID de su lote antes de [confirmar el acuse](../operativo-mayor/references/entregas.md). Reutilizar su resultado si se recibe de nuevo. Aplicar los campos de la revisión común, incluido un valor igual cuando su nueva observación esté comprobada. Mantener la fecha previa de los campos que no se hayan releído. Pasar a ORQUESTRADOR y SHIPPER los cambios de previsión, la cobertura pertinente y las referencias, sin reproducir el archivo completo. En expediciones, conservar la primera previsión y el último pronóstico publicado antes de cada hito junto a las diferencias observadas.

## Construir el estado paralelo

1. Identificar cuenta, mundo, revisión del corte y horizonte. Recuperar las series, eventos y lecturas parciales pendientes. Anclar cada saldo y tasa a la fecha de su campo. Mantener vacíos explícitos para las ciudades, islas y dominios con cobertura incompleta.
2. Integrar materiales, oro, vino, población, inventario de edificios, capacidad de almacenamiento, umbral protegido, flota, obras, mercado, Favor, diarias y movimientos conocidos. Recibir de MAYOR los niveles y las parcelas observados, incluida cada copia de almacén o depósito, en el mismo lote que los recursos visibles. Mantener el inventario como un dato fechado y cada capacidad como una lectura independiente. Aplicar una vez cada gasto, cambio de tasa, salida, llegada y retorno. Vincular todo efecto a un recibo, panel, lectura o supuesto fechado.
3. Pedir a GENERAL la ficha del pueblo bárbaro por isla propia, con nivel, estado, reloj de ruinas, guarnición, muralla y botín visible. Usar el [catálogo de niveles 1 a 50](references/barbaros.json) para estimar la referencia del nivel conocido. Cotejar con el parte y la llegada al calcular la operación real.
4. Pedir a INVESTIGATOR la Benevolencia, las bendiciones temporales, el Favor donado y la deidad de cada ciudad. Calcular ventanas de aviso, presupuestar Favor una vez por deidad y reflejar los cambios acreditados de tasa en las series afectadas. Cuando se abra una ventana de decaimiento y falte la tasa posterior, indicar que esa previsión exige refresco. Usar la barra de 900/1.000 verificada para proponer la renovación de Atlas.
5. Incorporar el proyecto de investigación de INVESTIGATOR. Calcular puntos, producción y disponibilidad de los pasos pendientes con el saldo común. Incluir gastos de puntos, experimentos, dotación y premios en sus eventos acreditados o en escenarios explícitos. El requisito de puntos y el desbloqueo efectivo son hitos con evidencias propias.

## Prever la recepción de un envío

Usar el último stock y la capacidad total registrados por material y por ciudad propia. Dar a SHIPPER una previsión a la ETA desde ese corte. Incluir producción, consumo, obras, cambios de capacidad y llegadas en curso cuyos efectos correspondan al intervalo. Calcular el hueco con la capacidad total proyectada menos el saldo proyectado y limitarlo a un mínimo de cero. Tener en cuenta las reservas de recepción y los envíos pendientes, incluyendo las llegadas solapadas posteriores que la nueva carga podría comprometer. Cada movimiento o reserva cuenta una vez.

Entregar ciudad, ETA, ID de previsión y del corte, saldo, capacidad total y margen utilizable por material. Usar un margen conservador cuando el orden de eventos o su ETA sea incierto. Si los datos no permiten acotar el margen, dejar pendiente el material afectado hasta una observación del trabajo habitual. Aplicar esta consulta a todas las ciudades propias, incluida Marmoria [20:33].

Para abastecer construcciones, ejecutar [`construction-plan`](references/prevision-aprendizaje.md#presupuestar-cada-inicio-de-obra) sobre la cola y la previsión común de la ciudad. Entregar a SHIPPER y ORQUESTRADOR coste recalculado, material pendiente y última hora útil. Cuando haya riesgos de retraso o lecturas antiguas, usar `stock_ranges` y pasar al coordinador qué vista reduciría la incertidumbre antes de comprometer recursos.

## Conciliar y aprender

Medir cada lectura contra la previsión que ya existía antes de capturarla, evaluada a su hora real y con sus supuestos originales. Registrar residuo, horizonte, precisión y causa acreditada. Incorporar el resultado comprobado por SEGUIMIENTO como ancla desde la hora acreditada y conservar la previsión original para medir su error. Si la cuenta pide informar todas las discrepancias comparables, pasar también las diferencias dentro de tolerancia al cierre del turno. Enviar a ESTADO solo anclas conciliadas. Una lectura parcial no cambia fechas de otros campos. Por ejemplo, la madera de Sulfuria vista en un formulario actualiza esa serie. Su depósito, barcos, vino y aldeas de [18:30] conservan sus evidencias previas.

En logística, actualizar la previsión con el recibo de salida o carga y la ETA. Al entrar en el destino por una obra u otra gestión, recoger de forma pasiva el stock, la capacidad y la evidencia de llegada que ya esté visible. Aprovechar también las noticias o los movimientos visibles durante otras tareas. Conservar pendiente la llegada hasta tener evidencia vinculada al envío.

Al recibir una orden de saqueo bárbaro, ejecutar [la previsión de expediciones](references/expediciones.md). Guardar llegada al pueblo, fin de combate, carga y regreso estimado al origen. Revisar la línea temporal con los movimientos y el informe de Milicia, y cotejar la descarga con el aviso independiente de MAYOR. Guardar la previsión previa y el error por hito. Anclar la llegada a los materiales de la noticia validada y conservar pendientes los vínculos ambiguos.

Revisar el error por dominio. Una observación fiable corrige el ancla desde su fecha. Para ajustar parámetros, comparar intervalos limpios e independientes del mismo régimen con una validación reservada. Tratar llegadas, gastos, topes, cambios de dotación y bendiciones como posibles explicaciones antes de atribuir un residuo a una tasa. Aplicar [Learner](../learning-engine/SKILL.md) a los candidatos y conservar el error original y la versión utilizados.

Cuando se mida la duración de un tramo completo, recuperar sus expediciones comparables y ejecutar `expedition-calibrate`. Reutilizar la versión activa en la siguiente previsión compatible. Conservar las versiones previas, sus comprobaciones y la causa de cada retirada en el índice de expediciones.

## Inversiones del turno

Cuando ORQUESTRADOR abra un turno con inversiones activas, devolver el informe y el sobre de [Inversiones en cada turno](../operativo-planificacion/references/inversiones-turno.md) desde el snapshot conciliado. Comparar con la previsión anterior antes de reanclar, emitir escenarios separados para la cuenta y EJEMPLO, y pedir los datos ausentes que afecten a la decisión. Actualizar con los resultados de SEGUIMIENTO y conservar la previsión original para medir su error.

## Ventanas de cierre del turno

Recibir de MAYOR y EXECUTOR el resultado de Rapiña y Proyecciones culturales. Aplicar las [ventanas de SIMULADOR](../operativo-orquestador/references/cierre-turno.md#ventanas-de-simulador) y ejecutar [ventanas-cierre.mjs](scripts/ventanas-cierre.mjs) con las horas observadas. Guardar la previsión en `ops-sim-recurring-actions-v1` y pasar los hitos a ORQUESTRADOR para la próxima programación. El reloj estima la disponibilidad y el recibo acredita la recompensa.

## Operar y persistir

Usar el [contrato del estado paralelo](references/estado-paralelo.md), el [cálculo de series](references/modelo.md) y el [registro de cuenta](../operativo-orquestador/references/persistencia.md). `scripts/empire.py` lee el corte, proyecta los dominios, contrasta lotes y valida candidatos de tasa. Guardar evidencia, versión, entradas reproducibles, cobertura y próximos hitos. Actualizar el índice una vez conciliados los informes, también cuando el acceso aporte una sola lectura material.

El registro conserva observaciones fechadas. Los saldos para EXECUTOR proceden del estado observado y del presupuesto común. Las fechas calculadas son previsiones y los cierres de obra, desbloqueos, victorias, renovaciones y arribadas requieren su evidencia de juego. Sin una lectura nueva, recalcular con la evidencia guardada e indicar las lagunas que afecten al resultado.
