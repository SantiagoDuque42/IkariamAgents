# Inventario, refuerzo y saqueo de la campaña

El botón **Iniciar farmeo** registra o reanuda el plan de una ciudad propia y su isla. El turno lee las campañas activas del tablero y trabaja por base, sean Marmoria, Novaria u otra ciudad. Los objetivos anteriores de otras islas, como Sulfuria, conservan su circuito local.

## Planificar al abrir el turno

Llamar a `planificarTurnoBarbaros` en [campana-barbaros.mjs](../scripts/campana-barbaros.mjs) antes de asignar los mercantes del turno. Pasar `cuenta` con la identidad del juego, `campanas` con los registros `barbarian_campaign` y la `vistaInventario` del [consejero militar](inventario-militar.md). Pasar `catalogo` de combate con ambos modos y `registrarInventario` para guardar el corte a través de ESTADO. Se usa una sola lectura de unidades para todas las campañas del turno.

| Datos operativos | Contenido |
| --- | --- |
| `reservasPorCiudad` | Unidades ya comprometidas por tipo en defensa, expediciones y otros planes. Usar un mapa vacío para una ciudad solo si se comprobó que puede aportar todas sus unidades presentes. Contabilizar los intentos inciertos de esta campaña en `movimientos`. |
| `basesProtegidas` | IDs de bases con un circuito PvE local, además de las campañas activas. Pueden aportar su excedente con una reserva local acreditada o una cesión acotada. |
| `guarnicionesLocales` | Por ciudad, `{tropas, referencia}` de la fuerza vigente que debe quedar para la próxima aldea. Usar `calcularReservaLocalBarbara` con las tropas libres, la aldea observada, las mejoras, el catálogo terrestre y `simulate_battle` mediante el parámetro `simularBatalla`. Dar la cesión propuesta en `cesion` para probar primero las tropas que quedarían. |
| `cesionesAutorizadas` | Lotes acotados del usuario por origen, base de destino y `hastaNivel`. Cada entrada contiene `unidades` como máximo por tipo, `minimoEnOrigen` y `referencia`. En Atlas, leer el lote inicial de `ops-config-v1.account_preferences.barbarian_farming.initial_reinforcement` y aplicarlo solo a Sulfuria → Marmoria y al tramo 1–10. |
| `movimientos` | Recibos del refuerzo con `campanaId`, `referencia`, `origenId`, `destinoId`, `tropas` y `estado`. Usar `en_transito` para una salida confirmada y `por_conciliar` para un intento con efecto incierto. Conservar la misma referencia al actualizar un recibo. |
| `saqueosPendientes` | IDs de campañas con una expedición en curso o un despacho de saqueo pendiente de conciliación. |
| `viajes` | Tiempos observados de traslado en segundos, por destino y origen, cuando estén disponibles. |
| `tab` o `leerAldea(campana)` | Usar la pestaña verificada con el lector de Sulfuria. Si el host usa otro adaptador, devolver la ficha de `leerPuebloBarbaro` de esa base con la fecha de captura, cuenta, isla, nivel y datos visibles de defensa y botín. |
| `datosDeTurno(campana, pueblo)` | Mercantes disponibles y totales, capacidad, espacio al retorno, mejoras y referencias que consten en el corte. Si se confirma la victoria final, adjuntar `defeated_level` y la evidencia del parte. |
| `evaluar(argumentos)` | Llamar a `evaluate_barbarian_campaign` y devolver su resultado con `campaign`. |

Los traslados se proponen por el déficit del tramo. Calcular el excedente por tipo después de los compromisos y la guarnición local. Cada lote descuenta sus unidades del saldo provisional de las campañas siguientes. Un refuerzo en tránsito reduce el déficit de traslado. Su incorporación a la guarnición requiere una lectura de llegada en el destino. Un intento por conciliar conserva su reserva hasta confirmar su efecto. Si quedan faltantes, informar de las unidades exactas y considerar otros excedentes o los refuerzos en camino. Mantener el saqueo pendiente mientras la base no tenga una formación apta.

Prever espadachines en los flancos según el campo. En el tramo inicial de Marmoria el modelo calcula 60 para los dos flancos del nivel 10. Simular y reservar la artillería contra la muralla verificada de la próxima aldea. En un ataque sin muralla, preparar la formación sin artillería.

## Preparar y acreditar

Elevar cada elemento de `planes[].transferencias` y el `saqueo` elegible al arbitraje. Revisar defensa, barcos, vino urgente y otros compromisos del turno. Preparar solo la alternativa admitida mediante `prepararAccionBarbaros(propuesta, opciones)` con `campanaVigente` recién leída. Para un refuerzo, pasar `vistaTraslado`, `idAccion` del despacho individual y `mercantesReservados`. Mantener `unidadesReservadas` en la propuesta para cotejar la guarnición en el formulario al preparar y confirmar. Usar el ID del refuerzo como vínculo entre el lote y la campaña. Para un saqueo, pasar `tab`, el catálogo terrestre, `simularBatalla`, la capacidad y los mercantes comprometidos. El preparador comprueba isla y nivel, y limita la formación a las unidades de la candidatura.

EXECUTOR aplica su autorización y el registro de intención. Acreditar la salida, la llegada y los retornos de mercantes con los movimientos visibles. Registrar los resultados del saqueo e incorporarlos al turno siguiente. El tramo se abre con el nivel confirmado de la aldea. En el ejemplo 1–10, la revisión para 11–20 comienza al nivel 9. Pausar detiene las propuestas nuevas y mantiene la conciliación de lo ya emitido.

Si no se puede cargar el módulo en el host del turno, usar los mismos controles disponibles y `evaluate_barbarian_campaign` con los mismos datos, conciliación y criterio presencial. Una candidatura requiere `raid.readyThrough` para el tramo actual.
