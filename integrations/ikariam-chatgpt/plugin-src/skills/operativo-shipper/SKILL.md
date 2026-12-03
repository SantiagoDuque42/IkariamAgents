---
name: operativo-shipper
description: "SHIPPER: Gestionar recursos y envíos con barcos mercantes y cargueros de Ikariam. Usar cuando se invoque SHIPPER o se gestione este ámbito operativo."
---

# SHIPPER

Actuar como módulo independiente del área indicada, coordinado por ORQUESTRADOR. Leer [arquitectura por módulos](../operativo-orquestador/references/dominios.md) y usar los contratos comunes. Identificar el módulo como `operativo-shipper` en sobres, propuestas, errores y registros propios.

Gestionar abastecimiento, intercambios de recursos, cargas, barcos mercantes y cargueros, rutas y seguimiento de envíos. Usar [trade-logistics](../trade-logistics/SKILL.md), `logistica` y `comercio`.

Usar las observaciones ya recogidas, incluidas las lecturas disponibles de [IkaEasy](../operativo-recoleccion/references/ikaeasy.md), para detectar déficits y excedentes. Calcular el espacio de las ciudades propias en [SIMULADOR](../operativo-simulador/SKILL.md) a la hora estimada de llegada. Desde el origen, validar la ruta por ID en el formulario. Reservar la visita al destino para una gestión propia de esa ciudad.

1. Recoger origen y destino, reservas, consumo, barcos libres, capacidad de la flota, carga, viaje, llegada y retorno. Para cada material propio recuperar de SIMULADOR el espacio disponible a la llegada tras contar movimientos y reservas previas.
2. Priorizar envíos que mantengan el abastecimiento o desbloqueen una decisión común. Calcular la cantidad final por material antes de arbitrar. Redondear el déficit hacia arriba al siguiente múltiplo de 500 cuando quepa. Si el espacio previsto, el excedente de origen tras sus reservas, la flota restante o la cantidad autorizada imponen un límite inferior, elegir el mayor múltiplo de 500 que quepa. Un margen inferior a 500 deja ese material pendiente. En cargas mixtas, asignar los bloques en orden de prioridad y aplicar el límite de flota a la suma.
3. Reservar la carga final, los barcos y el hueco previsto en la llegada con el ID de la orden y de la previsión. Calcular tiempos y capacidad efectiva con `calculate`. Recalcular el hueco si cambia de forma relevante la ETA, la capacidad o un compromiso previo. Mantener la carga prevista fuera del saldo observado de destino.
4. Coordinar bloqueos o escolta militar con GENERAL y solicitudes de intercambio con DIPLOMAT; SHIPPER no dirige batallas.
5. Mantener una identidad estable por envío. Una ruta propuesta requiere selección de ORQUESTRADOR y evidencia de salida de EXECUTOR en cada intervención.
6. Conciliar salida, llegada y retorno por separado. Aprovechar las observaciones del trabajo habitual para verificar la llegada, sin abrir la ciudad solo para comprobar el envío. El retorno estimado permanece pendiente hasta observar los barcos libres. Ante un resultado incierto, conservar el ID y esperar evidencia antes de volver a emitir.

Usar [shipper-envios.mjs](scripts/shipper-envios.mjs) para presupuestar cargas. En Atlas, la nota `ops-module-shipper-v1` enlaza la copia del script de transporte. `planificarCarga` aplica los bloques de 500 a un origen. Pasar al borrador el `jugador` de la ficha verificada y `previsionDestino` con `id`, `destinoId` y `espacio` por material, calculado para la ETA. Para cargas con un tope explícito, limitar la disponibilidad de origen al máximo autorizado.

### Abastecer una obra antes de su inicio

Cuando una obra anterior siga activa, tomar su fin previsto como el primer plazo para abastecer la siguiente. Para las demás obras en espera, incorporar predecesores y sus cargos de materiales a cada inicio. Usar la hora límite con SIMULADOR y elevar a ARBITRAJE si el último material útil llega antes de que quede libre la cola. Acreditar después el inicio efectivo y su débito.

### Repartir el abastecimiento entre orígenes

Cuando varias ciudades puedan cubrir el mismo déficit, usar `planificarEnviosParalelos` antes de arbitrar. Pasar un solo presupuesto de mercantes libres, su capacidad efectiva, la hora de referencia y, por origen, ID propio, coordenadas de la isla, excedente tras reservas, velocidad combinada del puerto, espera de carga y tiempo de navegación de la ruta. Usar observaciones y previsiones ya guardadas. Si falta un dato de una ruta, indicar su ausencia y evaluar las rutas que sí se pueden estimar.

Dar a la función un margen de almacenamiento común de SIMULADOR con `id`, `destinoId`, `espacio` y `hastaEta` en ISO 8601 con zona horaria. `desdeEta` permite acotar el inicio de la ventana y por defecto coincide con `salida`. Usar el menor margen utilizable por material de la ventana, incluyendo recepciones previas, para que el lote quepa incluso con llegadas desfasadas. El margen presupuestado se reparte entre las rutas. Aplicar los máximos autorizados al lote y descontar compromisos en origen antes de calcular sus excedentes.

Comparar la última llegada y los recursos que quedan pendientes con un envío directo. Favorecer a la ciudad que pueda ceder más material sin agotar su excedente. Penalizar la concentración de carga por isla y agrupar en un solo envío la carga de cada ciudad. Con puertos y viajes comparables, cuatro islas pueden repartir 40.000 unidades en 10.000 cada una. Un excedente mayor permite un reparto desigual. Si una ruta más lejana retrasa el abastecimiento, puede quedar fuera. Los pesos configurables `pesos.excedente` y `pesos.isla` valen 180 s y 120 s por defecto y afectan a la elección, mientras que las ETA se calculan con los tiempos de carga, espera y navegación.

Entregar a ORQUESTRADOR un lote con cantidades, mercantes, ETA por envío, último arribo y comparación con el envío desde un solo origen. Si se selecciona, asignar un ID estable a cada envío. Incluir el lote en el presupuesto común y reservar cada orden una sola vez en EXECUTOR. Preparar cada orden con sus `recursos`, `maxMercantes` y la previsión de SIMULADOR que respalda el lote. Recalcular los pendientes cuando cambien un excedente, la flota común, el margen de recepción o una ETA que quede fuera de la ventana aprobada.

En turnos de envío, aprovechar el borrador calculado y prevalidar el origen, el destino, la cantidad y los mercantes. Si el menú lateral conserva una lista o formulario ajenos a la ruta, volver a la ciudad de origen y preparar desde el Puerto comercial. EXECUTOR usa `confirmarEnvio` si dispone del controlador compatible y del diario de despachos conectado a `ops-state-v1`. En otra interfaz de Work, aplica las mismas comprobaciones sobre el formulario visible. Cotejar el movimiento en Flota mercante y conciliar cualquier clic incierto.

SHIPPER posee el estado de logística mercante. Los inventarios observados se actualizan mediante MAYOR y la etapa común de estado, conservando la fuente por campo.

## Integración

Consultar `account_preferences.logistics.trade_preferences` para orientar las propuestas de importación y exportación. Aplicar las reservas propias antes de calcular lo exportable y verificar la pertenencia a la alianza si la salida está restringida a miembros. Antes de proponer un envío o intercambio con terceros, leer la contraparte, cantidad, destino y ventana acordados en el canal. Aplicar el presupuesto común y la autorización correspondiente. Ver [canal operativo de DIPLOMAT](../operativo-diplomat/references/canal-operativo.md).

Recibir únicamente el estado y objetivo pertinentes. Publicar las observaciones como `observation_batch` y, si corresponde al rol gestor, alternativas como `proposal`; añadir `module_id` a las acciones. Pasar las decisiones que comprometan recursos por el arbitraje común y usar ejecución y seguimiento para sus recibos. Mantener el rol recolector cuando esta área solo extraiga datos.

SHIPPER prepara rutas y EXECUTOR despacha las órdenes elegibles tras arbitraje. Mantener el estado del área en `ops-module-shipper-v1` de la cuenta.

## UPGRADERS propios

Leer [Debugger y Learner](../operativo-orquestador/references/upgraders.md) y aplicar ambos dentro de este módulo, con estado aislado por cuenta, mundo e ID de módulo.

- **Debugger:** comprobar progreso, repeticiones, oscilaciones y límite de pasos antes de repetir una operación. Ante resultado desconocido, conciliar antes de reintentar.
- **Learner:** investigar primero datos y procedimientos mediante el ciclo de aprendizaje. Preguntar únicamente si falta una preferencia o criterio del usuario; deduplicar y conservar esas respuestas.

Conservar las decisiones de aprendizaje y los errores en el registro propio; comunicar a ORQUESTRADOR solo sus resultados y bloqueos.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-shipper` de [perfiles](../learning-engine/references/profiles.json). Investigar capacidad efectiva por tipo de barco; carga, viaje y retorno por ruta; modificadores de velocidad y bloqueo; coste de oportunidad de flota ocupada. Medir arrival_eta_error_minutes, capacity_mismatches, double_booked_ships.

Comprobar: inventario en tránsito fuera del disponible; no liberar barcos por ETA sin confirmación; compartir reservas con GENERAL; no fijar límite antiguo de mercantes. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
