# Fuentes y reanudación de Atlas España

Verifica la comunidad ES y el servidor `s74-es` al abrir cada fuente. Gameforge publica este mundo como `es_74`. [Identificación oficial de Atlas](https://forum.ikariam.gameforge.com/forum/thread/114526-fusi%C3%B3n-de-servidores-2026/)

## Orden de consulta

En una extracción nueva, empieza por la primera fuente disponible para el dato solicitado. En una extracción reanudada, conserva la fuente que seguía avanzando. Tras un bloqueo, elige la primera fuente del orden que aún pueda cubrir la unidad pendiente. Si una extracción anterior empezó en IkaDatos y allí se bloqueó, prueba primero IkaTracker.

| Prioridad | Fuente | Cobertura y acceso para Atlas España |
| --- | --- | --- |
| 1 | [IkaTracker](https://ikatracker.com/map?server=s74-es) | Mapa de Atlas España con 5.351 islas. La vista del mapa permite abrir una tarjeta pública con coordenadas, plazas y ciudades agrupadas por jugador y alianza. La ficha detallada aparte requiere una cuenta. Consulta la [fecha por servidor](https://ikatracker.com/servers) y comprueba la cobertura de la vista disponible. |
| 2 | [IkaDatos](https://ikadatos.com/mapa-maravillas.php?servidor=atlas&maravilla=&recurso=&libres=0) | Mapa de 5.351 islas, [buscador de islas, ciudades y jugadores](https://ikadatos.com/buscador.php) y [clasificaciones](https://ikadatos.com/top.php). La copia fechada de `search_atlas_map` procede de IkaDatos y ofrece una cobertura parcial de fichas. Usa su fecha y cobertura al incorporarla. |
| 3 | [IkaLogs](https://ikalogs.ru/tools/map/) | Selecciona **ES Spain → World 74**. Admite búsquedas por ciudad, jugador, coordenadas y alianza. Comprueba que devuelva filas del mundo seleccionado antes de usarlo para completar datos puntuales. Registra la fecha del conjunto de origen como desconocida cuando la página no la indique. |

## Consultar y contrastar una isla

- En IkaTracker, abre el mapa de Atlas España y pulsa la isla de las coordenadas pendientes. La tarjeta pública muestra los nombres de las ciudades, sus niveles y su agrupación por jugador. Comprueba que el listado coincida con las plazas ocupadas que declara esa misma tarjeta. Guarda el denominador de la fuente, ya que el tratamiento de la plaza prémium puede variar. Si el panel de servidores solo muestra la antigüedad relativa, guarda ese texto junto a la hora de consulta.
- En IkaDatos, busca por coordenadas. La ficha puntual puede aportar estados de ciudad y registros que faltan en otra vista. Si hay diferencias de ocupación o faltan campos, compara las fichas. El 27/11/2026, IkaTracker enumeró 12 ciudades en 1:59 e IkaDatos enumeró 15. Conserva la procedencia de ambas lecturas y los homónimos observados.
- En IkaLogs, elige **by city**, rellena X e Y y pulsa **Find**. Si aparece **Not found**, registra la consulta como cobertura insuficiente para esa isla. Una respuesta vacía deja pendiente el dato de habitantes.
- Reserva la ficha de puntuaciones para un origen que identifique al jugador, la categoría y la fecha del dato. El listado de ciudades de una tarjeta acredita los campos visibles de esa isla.

## Continuar sin perder el avance

1. Lee `ops-module-worldlord-v1` en la cuenta y comprueba el destino registrado. En «Atlas bruto - Islas & Jugadores», usa la pestaña «Islas», la columna «Estado de ficha» y las coordenadas para encontrar la primera ficha pendiente o parcial. Para ciudades y puntuaciones, verifica además las filas y campos ya guardados en «Ciudades» y «Jugadores». Reconstruye el avance desde el destino si una interrupción impidió guardar el último punto.
2. Usa el servidor y las coordenadas X:Y como clave estable de la isla. Para ciudades y jugadores utiliza el identificador del juego si está disponible. Si falta un identificador, contrasta el contexto antes de emparejar registros y conserva los casos ambiguos. Una coincidencia de nombre por sí sola es insuficiente. Guarda la primera unidad pendiente y los campos que faltan. Cada cursor, número de página o identificador específico de una fuente pertenece a esa fuente.
3. Guarda los datos verificados en el mismo destino antes de avanzar el punto de reanudación. Conserva URL y fuente de cada observación, fecha de origen si consta, y hora de consulta en la zona Europe/Madrid. Rellena los campos pendientes con evidencia nueva y conserva por separado las observaciones discrepantes hasta conciliarlas. Una ficha parcial o un dato agregado de ocupación sigue dejando pendientes los habitantes que falten.
4. Ante un límite de consultas, acceso no disponible, error persistente o falta de cobertura para el dato, conserva lo guardado y registra la fuente, el alcance y el motivo. Si se indica una espera, respétala para esa fuente. Pasa a la siguiente fuente disponible para la misma unidad y valida que corresponde a `s74-es`. Si ya agotaste las fuentes para esa unidad, déjala pendiente y sigue con las demás unidades que sí tengan cobertura.
5. Guarda el punto de reanudación en `ops-module-worldlord-v1` con la revisión actual. Incluye conjunto de datos, primera unidad pendiente, fuente activa, fuentes bloqueadas para ese alcance y referencia al avance en el destino. Comprueba la primera fila pendiente por coordenadas en el destino ya guardado. Si la sesión se interrumpe tras escribir el lote y antes de actualizar la nota, reconstruye el avance desde la hoja. Si hay conflicto de revisión, vuelve a leer la nota y el destino antes de conciliar. Informa la cobertura por conjunto y marca el resultado como parcial mientras queden fichas o campos requeridos sin verificar.
