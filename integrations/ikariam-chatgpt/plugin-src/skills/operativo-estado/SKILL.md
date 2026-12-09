---
name: operativo-estado
description: "Valida y concilia los datos operativos de Ikariam y construye un estado común fechado; usar antes de deliberar o resolver observaciones contradictorias."
---

# Estado común del imperio

Leer los contratos `observation_batch` y `snapshot` en [contratos comunes](../operativo-orquestador/references/contratos.schema.json) y el protocolo de [persistencia](../operativo-orquestador/references/persistencia.md).

1. Verificar cuenta, mundo, ciudad, fuente, unidades y fecha por campo. Rechazar lotes de otra cuenta o mundo. Conservar jugadores aliados como entidades externas, fuera de los presupuestos propios.
2. Normalizar números y nombres sin perder el valor original. Distinguir bruto/neto, recursos observados/proyectados/en tránsito y disponibles/reservados. Conservar desconocidos como ausencias; cero exige evidencia.
3. Conciliar por entidad y campo: una observación anterior no sustituye una reciente. Ante contradicción a la misma hora, mantener ambas fuentes y bloquear las decisiones dependientes hasta resolverla. Priorizar observación directa inequívoca sobre inferencias; la confianza no sustituye la fecha.
4. Incorporar observaciones confirmadas con `save_account`, `save_city` y `save_entry`, siguiendo `account-ledger`. Leer revisión antes de actualizar y enviar solo campos observados. No modificar la antigüedad de otros campos.
5. Construir un snapshot inmutable con revisiones base, datos y fechas por campo, presupuestos observados, reservas activas y mínimos operativos. Para barcos, ciudadanos y colas, usar capacidad confirmada. Omitir un presupuesto cuyo saldo o reserva no pueda determinarse. No sumar recursos en tránsito hasta confirmar su llegada.
6. Registrar qué campos están desactualizados y qué decisiones impiden. La frescura por defecto sirve para planificar; antes de cursar una acción usar la ventana de ejecución del registro y cualquier evidencia más reciente.

Recibir de ORQUESTRADOR el lote original y las actualizaciones de ancla que devolvió SIMULADOR. Conciliarlas con los registros vigentes y sus revisiones. Incluir en el corte, con fechas propias, las islas de las ciudades propias, los hechos de GENERAL, el Santuario por deidad y la ruta de INVESTIGATOR. Los contratos de [SIMULADOR](../operativo-simulador/references/estado-paralelo.md) describen las rutas de campo que alimentan el cálculo.


## Conciliar el inventario de MAYOR

Vincular el lote original a su [acuse](../operativo-mayor/references/entregas.md) y confirmar ESTADO tras releer la revisión y los campos persistidos. Si el dato ya existe con fecha posterior, conservarlo y apuntar esa revisión como evidencia de conciliación. Una lectura incidental fechada usa este mismo recorrido.

- Trabajar con los campos `buildings.<clave>` y `building_positions.<clave>` de `city:<id>`. Vincular cada copia a la parcela verificada para esa ciudad. Para mantener las claves históricas, recuperar primero las posiciones conocidas del inventario de MAYOR, el inventario de Edificios o el historial con evidencia inequívoca. Si una copia preexistente carece de posición verificada, conciliar el vínculo antes de sustituir su clave. Conservar las claves para copias nuevas que resuelva el lector cuando la parcela esté acreditada. Un único rótulo de tipo puede corresponder a varios depósitos o puertos.
- Agrupar los campos aceptados por su hora de observación y persistir cada grupo mediante `save_city` con su fecha, fuente y revisión recién leída. Enviar `buildings` como mapa parcial de niveles y guardar `stocks`, `capacity` y `protected` por material. Una lectura de un panel parcial no borra el inventario previo. Ante indicios de traslado, demolición o copias en conflicto, conservar la evidencia fechada para conciliación. Una ausencia en pantalla y un nivel objetivo en la cola quedan pendientes de comprobar como cambios efectivos.
- Conservar las posiciones y la cobertura en el lote original para SIMULADOR. Para que la próxima lectura reencuentre las mismas claves, guardar las posiciones verificadas también en una nota `ops-mayor-city-inventory-<id>` por ciudad mediante `save_entry` con control de revisión. Conservar cuenta, mundo, ciudad, enlace al lote, posiciones por clave y evidencia y fecha por parcela. Mantener por separado la fecha y cobertura de la última visita y la referencia al último corte completo. Adjuntar las revisiones del inventario y la nota al corte común cuando se utilicen.
- La capacidad total y el tramo asegurado contra robo conservan sus propios valores, fechas y fuentes por material. El nivel de un depósito o almacén aporta una observación al inventario. Para reanclar capacidad o protección se requiere el valor correspondiente de la interfaz. Una lectura de edificio sin saldos actualiza solo ese edificio y su parcela.

Para acciones afectadas por relaciones diplomáticas, proyectar la nota de DIPLOMAT en `entities.diplomacy`, conservar su revisión y entregar solo sus efectos estructurados. Aplicar el [canal operativo](../operativo-diplomat/references/canal-operativo.md) para cuenta, mundo y alcance.

Publicar el contexto del [catálogo informativo](../operativo-diplomat-drive/references/catalogo-informativo.md) fuera del corte de planificación cuando el modo sea `information_only` o no esté indicado. Incorporar `entities.alliance_drive` únicamente si el modo verificado es `planning` y el usuario lo ha autorizado. El inventario propio se calcula con evidencia de la cuenta.

Entregar el mismo `snapshot_id` a todos los asesores. Mantener proyecciones y escenarios derivados en propuestas, nunca como nuevos inventarios. Si cambia una revisión material para el plan, invalidar el snapshot dependiente y pedir una nueva deliberación.

## UPGRADERS propios

Aplicar [Debugger y Learner](../operativo-orquestador/references/upgraders.md) dentro de `operativo-estado`, con estado por cuenta y mundo. Comprobar repetición y progreso antes de reintentar; conciliar resultados inciertos. Ante un error relevante, formular la pregunta correctora al usuario una sola vez y conservar el caso pendiente hasta su respuesta. No modificar los controles ni aprendizajes de otra área.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `operativo-estado` de [perfiles](../learning-engine/references/profiles.json). Investigar conciliación de datos parciales; unidades y normalización; antigüedad por campo. Medir stale_overwrites, normalization_conflicts.

Comprobar: no sustituir un dato por otro más antiguo; conservar cero frente a ausente; aislar cuenta y mundo. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
