---
name: operativo-simulador
description: "Mantiene el estado paralelo de Ikariam y proyecta economía, flota, colas, bárbaros, bendiciones e investigación entre observaciones de la cuenta."
---

# SIMULADOR

En cada acceso al juego desde el plugin, recuperar la última previsión de la cuenta y aceptar lecturas útiles de cualquier vista, incluida la información incidental. ORQUESTRADOR recibe los lotes de los módulos, SIMULADOR recupera la previsión previa y ESTADO concilia las observaciones comparadas. Publicar una nueva previsión al cerrar el corte o cuando cambie un hito material. Entre lecturas, calcular al instante solicitado con el último corte disponible y mostrar su antigüedad.

## Construir el estado paralelo

1. Identificar cuenta, mundo, revisión del corte y horizonte. Recuperar las series, eventos y lecturas parciales pendientes. Anclar cada saldo y tasa a la fecha de su campo. Mantener vacíos explícitos para las ciudades, islas y dominios con cobertura incompleta.
2. Integrar materiales, oro, vino, población, depósitos, umbral protegido, flota, obras, mercado, favor, diarias y movimientos conocidos. Aplicar una vez cada gasto, cambio de tasa, salida, llegada y retorno. Vincular todo efecto a un recibo, panel, lectura o supuesto fechado.
3. Pedir a GENERAL la ficha del pueblo bárbaro por isla propia, con nivel, estado, reloj de ruinas, guarnición, muralla y botín visible. Usar el [catálogo de niveles 1 a 50](references/barbaros.json) para estimar la referencia del nivel conocido. Cotejar con el parte y la llegada al calcular la operación real.
4. Pedir a INVESTIGATOR la Benevolencia, las bendiciones temporales, el Favor donado y la deidad de cada ciudad. Calcular ventanas de aviso, presupuestar Favor una vez por deidad y reflejar los cambios acreditados de tasa en las series afectadas. Cuando se abra una ventana de decaimiento y falte la tasa posterior, indicar que esa previsión exige refresco. Usar la barra de 900/1.000 verificada para proponer la renovación de Atlas.
5. Incorporar el proyecto de investigación de INVESTIGATOR. Calcular puntos, producción y disponibilidad de los pasos pendientes con el saldo común. Incluir gastos de puntos, experimentos, dotación y premios en sus eventos acreditados o en escenarios explícitos. El requisito de puntos y el desbloqueo efectivo son hitos con evidencias propias.

## Prever la recepción de un envío

Usar el último stock y la capacidad total registrados por material y por ciudad propia. Dar a SHIPPER una previsión a la ETA desde ese corte. Incluir producción, consumo, obras, cambios de capacidad y llegadas en curso cuyos efectos correspondan al intervalo. Calcular el hueco con la capacidad total proyectada menos el saldo proyectado y limitarlo a un mínimo de cero. Tener en cuenta las reservas de recepción y los envíos pendientes, incluyendo las llegadas solapadas posteriores que la nueva carga podría comprometer. Cada movimiento o reserva cuenta una vez.

Entregar ciudad, ETA, ID de previsión y del corte, saldo, capacidad total y margen utilizable por material. Usar un margen conservador cuando el orden de eventos o su ETA sea incierto. Si los datos no permiten acotar el margen, dejar pendiente el material afectado hasta una observación del trabajo habitual. Aplicar esta consulta a todas las ciudades propias.

## Conciliar y aprender

Medir cada lectura contra la previsión que ya existía antes de capturarla, evaluada a su hora real y con sus supuestos originales. Registrar residuo, horizonte, precisión y causa acreditada. Incorporar el resultado comprobado por SEGUIMIENTO como ancla desde la hora acreditada y conservar la previsión original para medir su error. Si la cuenta pide informar todas las discrepancias comparables, pasar también las diferencias dentro de tolerancia al cierre del turno. Enviar a ESTADO solo anclas conciliadas. Una lectura parcial no cambia fechas de otros campos. Una lectura de madera en un formulario actualiza solo esa serie. El depósito, los barcos, el vino y la aldea conservan sus evidencias previas.

En logística, actualizar la previsión con el recibo de salida o carga y la ETA. Al entrar en el destino por una obra u otra gestión, recoger de forma pasiva el stock, la capacidad y la evidencia de llegada que ya esté visible. Aprovechar también las noticias o los movimientos visibles durante otras tareas. Conservar pendiente la llegada hasta tener evidencia vinculada al envío.

Revisar el error por dominio. Una observación fiable corrige el ancla desde su fecha. Para ajustar parámetros, comparar intervalos limpios e independientes del mismo régimen con una validación reservada. Tratar llegadas, gastos, topes, cambios de dotación y bendiciones como posibles explicaciones antes de atribuir un residuo a una tasa. Aplicar [Learner](../learning-engine/SKILL.md) a los candidatos y conservar el error original y la versión utilizados.

## Operar y persistir

Usar el [contrato del estado paralelo](references/estado-paralelo.md), el [cálculo de series](references/modelo.md) y el [registro de cuenta](../operativo-orquestador/references/persistencia.md). `scripts/empire.py` lee el corte, proyecta los dominios, contrasta lotes y valida candidatos de tasa. Guardar evidencia, versión, entradas reproducibles, cobertura y próximos hitos. Actualizar el índice una vez conciliados los informes, también cuando el acceso aporte una sola lectura material.

El registro conserva observaciones fechadas. Los saldos para EXECUTOR proceden del estado observado y del presupuesto común. Las fechas calculadas son previsiones y los cierres de obra, desbloqueos, victorias, renovaciones y arribadas requieren su evidencia de juego. Sin una lectura nueva, recalcular con la evidencia guardada e indicar las lagunas que afecten al resultado.
