# Estado paralelo de Ikariam

Reconstruir el estado a la hora solicitada a partir del último corte y su línea temporal. Registrar la procedencia y la antigüedad de cada campo. En un turno, RECOLECCIÓN emite observaciones fechadas, SIMULADOR contrasta con la previsión retenida, ESTADO concilia y ORQUESTRADOR solicita y guarda la siguiente previsión. En una consulta puntual sobre una vista de juego también se aprovechan los campos pertinentes que ya quedaron expuestos.

| Quién aporta | Hechos que debe entregar cuando los vea | Uso en la previsión |
| --- | --- | --- |
| MAYOR | Saldos, tasas netas, edificios por copia, capacidad, tramo protegido, vino de taberna, población y satisfacción, colas, noticias, Favor, diarias y piratería | Inventario fechado, producción y consumo, obras, reservas objetivo, cobros verificados y próximos relojes |
| SHIPPER | Carga por material, barcos, estado, origen, destino, hora y recibo | Cargo en origen, carga y tránsito, descarga, ocupación y regreso |
| GENERAL | Tropas, mantenimiento, expediciones, pueblo por isla, informe y botín efectivo | Cobertura militar, nivel y botín de referencia, bajas, recursos transportables y retorno previsto |
| INVESTIGATOR | Puntos y ritmo de cuenta, rutas y logros científicos, academias, experimentos, Santuario y asignaciones | ETA de puntos y prerrequisitos, gasto de cristal y oro, temporizadores y efectos sobre producción |
| SPY, DIPLOMAT y WORLDLORD | Informes, compromisos, alertas, identidad de las islas y reglas aplicables al mundo | Restricciones, evidencia y condiciones para escenarios y reservas del coordinador |
| EXECUTOR y SEGUIMIENTO | Inicio, comprobaciones, recibos, resultado y hora de cada efecto | Incorporar hechos acreditados y dejar las hipótesis pendientes de comprobación |

Mantener también los hechos discretos de esos dominios en el corte, incluso cuando aún carezcan de un cálculo numérico. Registrar su próxima revisión o la dependencia que los deja sin previsión. Si una captura aporta hechos adicionales inequívocos, reutilizar la captura en el mismo lote y limitar el turno a las pantallas que requiere el objetivo. Confirmar ciudad e isla por ID, y cuenta y mundo por la sesión verificada.

## Entrada y salida

`scripts/empire.py mirror entrada.json` recibe `account_id`, `world`, `snapshot_id`, `as_of`, `fields`, `entities` y, si están disponibles, `events`. `fields` contiene las filas conciliadas del `observation_batch` común y `entities` los IDs de las entidades esperadas, incluso las que carecen de observaciones. Aplican la fecha por campo y `quality: observed`. Se pueden incluir hechos de muchos módulos en el mismo corte. Conservar los `source_id` y sus lotes en el informe de entrada.

| Entidad | Campos consumidos por el cálculo |
| --- | --- |
| `city:<id>` | `stocks.<material>`, `net_per_hour.<material>`, `capacity.<material>`, `protected.<material>`, `buildings.<copia>`, `building_positions.<copia>`, `population`, `population_per_hour`, `population_capacity`, `construction.slots_available`, `construction.slots_capacity`, `worship.deity` y `worship.bonus_pct` |
| `account:<id>` | `treasury`, `gold_net_per_hour`, `research_points`, `research_per_hour`, `research.route`, `merchant_ships_available`, `merchant_ships_total`, `freighters_available`, `freighters_total`, `favor` y `favor_capacity` |
| `island:<id>` | `barbarians.level`, `barbarians.cycle`, `barbarians.status`, `barbarians.loot`, `barbarians.defenders`, `barbarians.wall_level`, `barbarians.field_size` y `barbarians.rebuild` |
| `deity:<id>` | `favor_donated`, `benevolence` y `daily_blessing`. IDs `pan`, `dioniso`, `tique`, `pluto`, `tea`, `hefesto`. |

Las series mantienen los sufijos `wood`, `wine`, `marble`, `crystal`, `sulfur`, `population`, `construction_slots`, `gold`, `research_points`, `merchant_ships`, `freighters` y `favor`. Usar la unidad del material, `citizen`, `slot`, `gold`, `research_point`, `ship` o `favor`, respectivamente, si se declara `unit`. Los eventos usan el mismo `key` que la serie. Mantener la capacidad física como límite de producción y el tramo protegido como objetivo de abastecimiento. Un valor de protección no adelanta el llenado del almacén. Adjuntar procedencia y grado de certeza de cada hito en la entrada congelada.

Para prever la recepción, usar la ETA como `as_of` y recuperar `free_capacity` de la serie del destino. Aplicar los compromisos de recepción ausentes de los eventos antes de pasar el margen utilizable a SHIPPER. Las lecturas pasivas de `capacity.<material>` se contrastan con el límite `maximum` de la previsión previa evaluada a la hora de lectura.

`mirror` devuelve series, el inventario observado, cobertura de datos y de recursos protegidos, conflictos, eventos sin ancla, pueblos por isla, relojes del Santuario y horario de la ruta científica. Un campo con sufijo `.timer`, como `daily.reset.timer` o `research.experiment.timer`, se puede incorporar con el mismo formato de reloj para incluirlo en los hitos. Los campos discretos no calculados siguen en la entrada fechada. Se mantiene la interfaz de `simulator.py project`/`compare` para informes anteriores o consultas de series simples. Al cargar un informe anterior que use esa entrada, revaluarlo con ese motor y `compare` usando la versión con la que se emitió.

## Inventario observado de ciudades

Usar la misma clave de copia del registro de MAYOR en `buildings.<copia>` para el nivel efectivo y `building_positions.<copia>` para la parcela. Ambos valores son enteros y se fechan de forma independiente. Conservar en el corte los campos conciliados anteriores cuando una vista parcial no los muestre. Una copia, un nivel ilegible o una parcela sin identificar quedan pendientes de evidencia en el lote. Transmitir el objetivo de una obra y su reloj como datos de construcción.

`building_inventory` se indexa por ID de ciudad y clave de copia. Cada registro incluye los campos comprobados `level` y `position`, con su fecha en `field_observed_at` y su fuente en `field_source_ids`. Al contrastar un nivel o una posición con el espejo previo, `feedback` declara `last_observation` como referencia. Las obras completadas requieren evidencia antes de actualizar el nivel. Los campos observados de capacidad y tramo protegido siguen siendo las referencias para los cálculos de recepción y abastecimiento.

## Pueblos bárbaros

Usar la misma isla por cuenta y mundo al entrar desde dos ciudades de esa isla. Preferir el ID de isla observado. Usar coordenadas verificadas `x:y` cuando esa sea la identidad coherente disponible. Guardar el nivel como entero. Cada dato dependiente lleva el nivel al verse, por ejemplo `{"level":12,"value":{"wood":3140,"wine":511}}` para un botín parcial. Usar `{"level":12,"remaining_seconds":650,"precision_seconds":1}` para el reloj de ruinas. Si GENERAL acredita otra defensa al repetir un nivel, registrar `barbarians.cycle` con ID de parte o ciclo confirmado. Vincular lecturas al mismo ciclo mediante `cycle` cuando se conozca.

Registrar como campos distintos el botín ofrecido y el loot ganado según el informe o descarga. El catálogo indica máximos de referencia. El resultado depende del botín visible, de la victoria, de los mercantes comprometidos y de su llegada. Proyectar el siguiente nivel solo como escenario de victoria. La resolución de un reloj indica una ventana para confirmar la reconstrucción en la isla. El nivel 50 se repite y la defensa puede crecer tras cada victoria. Leer allí las unidades efectivas antes de usar `simulate_battle`.

El [catálogo](barbaros.json) normaliza datos de los colaboradores de la [wiki de Ikariam](https://ikariam.fandom.com/wiki/Barbarian_Kings), con las fichas fuente por tramo y licencia comunitaria CC BY-SA. Se contrastó el botín con la [tabla comunitaria del foro](https://forum.ikariam.gameforge.com/attachment/24782-barbari-info-ikariam-pdf/) y los IDs de defensa con el [tutorial del foro](https://forum.ikariam.gameforge.com/forum/thread/8492-tutorial-a-vila-dos-b%C3%A1rbaros-6/). El resumen promocional de Gameforge describe un límite antiguo de 15. Las discrepancias de valores y la defensa incompleta del nivel 50 constan en el catálogo. Aplicar la lectura del juego por delante de la referencia cuando estén disponibles ambas para el mismo campo y estado.

## Santuario

Pasar como valor del reloj el objeto `{ "remaining_seconds": 86400, "precision_seconds": 3600 }` junto con la hora de captura. Si ambos límites de la ventana constan en la interfaz o el adaptador, usar `earliest_at` y `latest_at` con zona. El cálculo devuelve el intervalo restante y la próxima comprobación. Un guion o texto ilegible queda como lectura omitida o incierta. El motor frena la extrapolación de la tasa afectada al abrirse la ventana si falta evidencia de la nueva tasa. Si se midió el cambio exacto, pasarlo como evento `net_per_hour` en su hora efectiva. El stock fresco permite reanclar, y para proyectar después de una transición también se necesita el ritmo posterior.

Vincular beneficio, temporizador, saldo de Favor y escalón a la deidad correcta. Una deidad puede afectar a varias ciudades. Pluto puede afectar a la serie de oro global. La Benevolencia y la bendición temporal diaria tienen relojes propios. Registrar un próximo descenso como fecha de revisión. Desde 17.5.0, las extensiones y canjes diarios exigen veneración activa de la deidad en alguna ciudad. Consultar el procedimiento del [Santuario](../../operativo-investigator/references/santuario-bendiciones.md) y las [notas de versión](https://forum.ikariam.gameforge.com/forum/thread/118428-versi%C3%B3n-17-5-0-08-09-2026/?postID=1342684).

## Ruta científica

Pasar en `research.route` la `ruta_conjunta` de `planificarInvestigacion` o la ruta de un único objetivo. Usar los pasos ordenados por prerrequisito, con `id`, `nombre` y `puntos`, respetando el nivel exacto de cada Futuro. Conservar `datos_pendientes` que afecten a los prerrequisitos, requisitos de edificios o coste. El saldo y el ritmo se validan en su serie. La ruta consume un presupuesto común de puntos en el escenario de compra al alcanzar cada paso. Comparar como alternativas una nueva dotación, un experimento, o ambos según sus costes comprobados en oro y cristal.

El resultado científico confirma que los puntos podrían estar disponibles bajo las hipótesis del corte y no presupone que el jugador ya los gastó. Si un paso cambia la tasa, usar el efecto comprobado en el escenario o emitir una revisión al comprobarlo. No contabilizar la misma compra como evento de la ruta y gasto independiente. Registrar gastos o incrementos verificados por ID. Conservar la oferta de experimentos y su espera por academia y ciudad en el corte. Consultar el [árbol y las academias](../../operativo-investigator/references/arbol-investigacion.md).

## Contrastar y mejorar

```bash
python3 scripts/empire.py collect lectura.json
python3 scripts/empire.py mirror entrada.json
python3 scripts/empire.py feedback contraste.json
python3 scripts/empire.py calibrate intervalos.json
```

`collect` normaliza la `capture` devuelta por `leerPuebloBarbaro` (`reader: general`), `leerSantuario` (`reader: sanctuary`) o `leerInvestigacion` (`reader: research`). Indicar `account_id`, `account_alias`, `world`, `server_code`, `batch_id`, `created_at` y `source_ref`. Para Santuario, pasar los nombres de ciudades verificados con su ID en `city_ids`. Para investigación, adjuntar la ruta seleccionada como `route` si se leyó. Los demás módulos pueden emitir directamente el sobre común con las rutas de campo de este contrato. Recuperar las fichas anteriores de GENERAL por ID de isla. Las que solo tienen una fecha de calendario sirven como evidencia con esa precisión hasta volver a leer el nivel y los campos que necesiten hora de captura.

En `feedback`, enviar `account_id`, `world`, el sobre común `batch`, los campos vigentes `anchors` y, si existe, `previous` con el `id`, la hora de emisión `created_at` y la entrada `request` de la previsión guardada. Se puede pasar `stock_tolerance` por clave de serie según la precisión de la vista. Para cada captura comparar en su fecha real. Solo se usa una previsión emitida antes de ver ese dato. Si hay varias, usar la última aplicable que incluya el ámbito. Registrar fuentes, cobertura y cambios aceptables. Guardar el lote original para conservar precisión y resolver empates en conflicto. La wiki alimenta la referencia, mientras que las capturas, transcripciones validadas y registros acreditan el corte. `anchor_updates` se devuelve a ESTADO para aplicar el control habitual de revisiones. El script calcula, sin escribir directamente en el registro.

Usar `calibrate` solo para una tasa cuya unidad y régimen estén verificados. Enviar el `key`, `regime`, cuenta y mundo y `windows` con esos mismos identificadores, horas `start` y `end`, `residual` de stock, `evidence_ref` y `verified_clean`. Reservar el último intervalo para medir. Un intervalo limpio excluye saturación, redondeo dominante y cambios de inventario o de régimen sin conciliar. Candidato si el sesgo concuerda en dos o más intervalos independientes de ajuste y mejora en el intervalo reservado. Registrar errores antes y después y seguir el evaluador de Learner. Si se valida y activa, aplicar el ajuste como tasa de escenario en el mismo régimen y conservar intacta la lectura original. Revisar la regla cuando cambien versión, dotación, gobierno, bendiciones o tasa observada.

Si falta el ejecutor local, usar `calculate` para tramos y ETA de puntos verificables. Conservar los mismos contratos de tiempo, evidencia y conciliación para los hechos discretos y declarar las series no calculadas. Cuando la pestaña del juego no está a disposición del plugin, devolver la proyección desde el último corte. Los cambios que ocurren fuera de una sesión accesible aparecen en la siguiente lectura observada.
