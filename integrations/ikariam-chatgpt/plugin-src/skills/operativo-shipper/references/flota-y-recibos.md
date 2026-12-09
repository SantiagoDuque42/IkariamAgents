# Planificación de flota y conciliación de transportes

Las funciones de [shipper-envios.mjs](../scripts/shipper-envios.mjs) trabajan con un corte fechado. Devuelven propuestas, recibos y efectos identificados. Los presupuestos se aprueban en ARBITRAJE y las reservas se guardan en ESTADO.

## Planificar la flota del turno

Llamar a `planificarTurnoMercante` con `cuentaId`, `mundo` (código del servidor), `salida` (hora ISO 8601 del corte), `mercantesLibres` y `capacidadPorMercante`. Los mercantes libres del presupuesto proceden de una lectura comprobada menos las reservas vigentes que esa lectura aún no refleja. Mantener el valor bruto por separado para el diario.

- `necesidades` contiene `id`, `prioridad` (menor número primero), `solicitud` por material, `plazo` opcional, `previsionDestino`, `origenes` y `maximoAutorizado` opcional. Con la misma prioridad gana el plazo más próximo. Tomar los plazos de la hora útil de cada obra, del agotamiento de vino o del compromiso. Si existe un plazo, usarlo además del límite de SIMULADOR.
- Cada solicitud representa una necesidad incremental. Restar previamente los arribos ya confirmados o previstos y descontar la cobertura común de dos objetivos cuando se refieran al mismo material utilizable en el mismo periodo. Usar la cobertura de depósitos y otros objetivos viables para la flota que quede libre.
- Usar los campos de `planificarEnviosParalelos` para cada ruta. El excedente descuenta suelo protegido, vino y reservas. `esperaSegundos` representa carga previa o tiempo de preparación previsto. Las cargas decididas en un mismo origen y dirigidas a diferentes destinos consumen sucesivamente el tiempo de su puerto.
- `compromisosFlota` contiene un hito por hora, con `id`, `hora`, `mercantes` necesarios en total y `disponiblesSinLote` si SIMULADOR acota los libres en ese hito. Este último número puede incluir retornos previstos, siempre que se identifiquen sus supuestos. En Atlas, incluir la ruta de vino de las 06:00, que requiere 120 mercantes con la capacidad registrada de 500. Los planes militares seleccionados comparten el presupuesto y sus compromisos van en el mismo corte.
- `recibos` acepta los recibos conciliados de este contrato. Pasar una eventual `reglaLiberacionActiva` por origen solo tras validar su ámbito, versión y vigencia con Learner. Si hay observaciones nuevas, el margen de protección también recoge el retraso mínimo acreditado.

El resultado contiene propuestas por necesidad, comparativa con origen único, última llegada, estimación de disponibilidad, mercante-minutos y margen para cada compromiso. Priorizar cargas puntuales, excedente del donante y tiempo ocupado. Los 180 s y 120 s de ponderación de excedente e isla siguen ajustables. El peso inicial de la duración de ocupación vale 0,15. Dos ciudades de una misma isla pueden cargar en paralelo. Dentro del turno, un nuevo corte conserva los envíos ya emitidos, reasigna solo el remanente y vuelve al arbitraje.

Las `revisionesFlotaSugeridas` identifican cuándo mirar el contador durante una sesión ordinaria. Un retorno previsto orienta la siguiente comprobación. La flota se puede volver a asignar al ver y conciliar los barcos libres con una lectura nueva. Ninguna hora sugerida crea una tarea programada.

Para comprobar varios envíos del corte, usar `leerMovimientosMercantes(tab, {movimientoIds, abrirPanel})` con los IDs de juego ya conocidos. Abrir **Flota mercante** una vez con `abrirPanel: true` si la revisión puede cambiar una decisión y el panel aún no se ve. Por defecto aprovecha el panel abierto. Verifica cuenta y reloj en la misma lectura que los contadores y las filas. Sin IDs, basta esa lectura de cabecera. Una cifra ausente devuelve `null`.

Al usar el acceso por Puerto comercial, abrir el enlace DOM de la parcela verificada. Cotejar ciudad, posición y panel de destino antes de usarlo. Conservar su evidencia para el formulario y los acuses.

El resultado contiene `reloj`, `libres`, `totales`, `panelVisible` y `movimientos`. Solo se devuelven las celdas visibles del ID solicitado cuando su fila es inequívoca. Una fila ausente, oculta o ambigua conserva el estado `desconocido`. Integrar la lectura en la revisión común y conciliar cada hito con las evidencias del apartado siguiente. La ETA sirve para escoger el momento de revisión.

## Un recibo por movimiento

`conciliarMovimientoMercante(contexto, observaciones)` devuelve el recibo, los efectos y las diferencias contra la previsión original. El contexto lleva `cuentaId`, `mundo`, `ordenId`, `origenId`, `destinoId`, `recursos`, `mercantes` y `modalidad` (`propio`, `ruta_comercial`, `intercambio` o `expedicion`). Conservar cuando existan `coordenadasDestino`, `necesidadId`, `llegadaPrevista` y `liberacionPrevista`. Para expediciones, GENERAL conserva el parte y la descarga de su botín. El seguimiento mercante puede usar su referencia de misión y contabilizar la flota con una carga vacía para que el botín se aplique en su flujo propio.

| Hito | Evidencia que acepta |
|---|---|
| `salida` | `fuente: flota_mercante`. Movimiento observado con ID, origen, destino, carga y número de barcos. Para asociar un ID nuevo indicar la orden mediante `ordenId`. |
| `llegada` | `fuente: noticias_ciudad` o `flota_mercante`. Noticia o movimiento vinculado de forma inequívoca al ID, con origen, destino y carga comprobados. Si la noticia carece del ID, unirla por ruta, cantidad y ventana solamente si hay un único candidato. |
| `liberacion` | 'fuente: flota_mercante', con el ID y el número de barcos que se pueden atribuir al movimiento. Un contador general sirve si el conjunto de movimientos conocidos explica el cambio. |

Cada observación lleva `tipo`, `cuentaId`, `mundo`, `movimientoId`, `hora` en ISO 8601 con zona horaria, `evidenciaId` y `precision` (`segundo`, `minuto` o `cota` para la liberación). Enviarla con los campos que exige su hito. Las noticias del juego con hora al minuto se expresan al comienzo de ese minuto y su precisión conserva todo el intervalo. La lectura de flota acredita una cota máxima de disponibilidad. Vincular por los IDs de las ciudades y contrastar coordenadas, por ejemplo Marmoria propia [20:33] frente a Marmoria [21:27].

1. Buscar `transporte-<movimientoId>` en el registro de la cuenta tanto en `report` como en `trade`, incluidos sus historiales. Reutilizar la entrada que ya representa la orden. Para nuevas entradas usar `report`. Si hay dos registros históricos, conservar sus referencias y elegir el que ya esté vinculado a la decisión, cotejando la evidencia del otro.
2. Pasar el recibo vigente y la evidencia nueva al reductor. Una identidad ambigua o dos observaciones incompatibles quedan pendientes de conciliación. Conservar el ID de la orden, la primera previsión y el movimiento asignado.
3. Guardar con revisión comprobada. Publicar los efectos al corte coordinado una sola vez por su clave `servidor:cuenta:movimiento:hito`. Reprocesar esas claves si se guardó el recibo pero falló el corte. La llegada acredita el material y la liberación acredita los barcos por separado.

`estimarLiberacionMercante` compara únicamente movimientos del mismo servidor, cuenta, modalidad y pareja de ciudades. Las lecturas tardías que solo dan cotas amplias no alimentan el candidato rápido. Guardar cada intervalo y utilizar el candidato para programar una revisión dentro del turno. Para ajustar la referencia usada al arbitrar, pasar por el ciclo de aprendizaje. Conservar las previsiones anteriores para medir su error.

## Cierre y métricas

`medirTurnoMercante` recibe el plan y los recibos hasta `cierre`, la lectura real de `mercantesIniciales` y `mercantesFinales`, y `altasMercantes` si se amplió la flota en el periodo. Para el contador compartido, aportar también las salidas confirmadas que competían por esos mismos barcos. El resultado registra las necesidades cuya cantidad completa llegó a tiempo y un mínimo de reasignaciones deducible sin identificar barcos individuales. El diario conserva, además, la razón de cada remanente, los arribos aún inciertos y los retrasos de la previsión.
