# Noticias de la ciudad

## Ejecutar la lectura

1. Usar `list_accounts` y `get_account` con `view: summary` para identificar la cuenta, el mundo y el código de servidor. Leer `ops-module-mayor-v1` para obtener el corte operativo, el registro de Drive de esa cuenta y los iconos ya verificados para ese servidor. Para un turno normal, seguir la [apertura](inicio-turno.md).
2. Localizar la pestaña autenticada del mundo en el navegador conectado a ChatGPT Work. Si el lobby sigue autenticado, abrir el mundo con el control visible de esa cuenta y seleccionar la pestaña nueva. Cerrar avisos informativos que tapen el asesor mediante su propio botón. Una verificación humana o una sesión cerrada requieren completar el acceso por los controles del navegador. Retomar con exportación, texto o captura aportados si la pestaña sigue inaccesible y anotar el alcance de esa evidencia.
3. Leer [el script de extracción](../scripts/noticias-ciudad.mjs) del paquete y cargarlo una vez en el entorno del navegador autorizado. En el navegador en la nube con carpeta compartida habilitada, copiar los dos archivos de scripts a un directorio de trabajo bajo `/workspace/shared` e importarlos en la herramienta del navegador. Si el entorno no comparte archivos, incorporar la función del lector como un bloque de código en la herramienta del navegador, omitiendo la línea de exportación del módulo. El formateador puede ejecutarse localmente sobre el JSON devuelto. El script recibe el objeto `Tab` del navegador y utiliza sus locators y su lectura del DOM visible.

```js
const { leerNoticiasCiudad } = await import(`file://${directorioDeTrabajo}/noticias-ciudad.mjs`);
const { prepararFilasNoticias } = await import(`file://${directorioDeTrabajo}/filas-noticias-ciudad.mjs`);
const lectura = await leerNoticiasCiudad(tab, {
  cuenta: ficha.alias,
  mundo: ficha.world,
  servidor: ficha.server_settings.server_code,
  corte: estadoMayor?.city_news?.archive_progress?.catch_up?.corte
    ?? estadoMayor?.city_news?.archive_progress?.ventana_archivada
    ?? estadoMayor?.city_news?.coverage,
  iconosVerificados: estadoMayor?.city_news?.iconos_verificados,
  maxPaginas: 6
});
if (["incremental", "completo", "prefijo_verificado"].includes(lectura.estado)) {
  const ciudadesPropias = registros.filter(registro => registro.kind === "city")
    .map(registro => ({ nombre: registro.data.name, id: registro.record_id }));
  const { filas, mejoras, detalles, retornosBarbaros } = prepararFilasNoticias(lectura, ciudadesPropias);
  // Entregar retornosBarbaros con identidad y fecha de lectura al flujo de expediciones.
  // Verificar e incorporar el log, el desglose y las mejoras en Drive.
}
```

Para una lectura grande, guardar el JSON de la ejecución en un directorio de trabajo privado y devolver primero el resumen, las páginas, el contador y el estado. La fuente corresponde a la pestaña autenticada del usuario. El código maneja la interfaz en español.

Para cada regreso del Pueblo de los Bárbaros, entregar `retornosBarbaros` con la identidad del corte en el formato de [SIMULADOR](../../operativo-simulador/references/expediciones.md#cotejar-con-el-juego). El desglose incompleto conserva las cantidades acreditadas. Sostener la referencia operativa aunque la escritura en Drive quede pendiente. Usar la clave del aviso al retomar el corte para impedir duplicados.

## Qué comprueba el script

1. **Cuenta y vista.** Comprueba el origen del servidor y el alias del perfil. Abre **Ciudades → Intendente → Noticias de la ciudad**. Lee el reloj del juego, el contador de eventos y los siete filtros. Si faltan categorías, devuelve `filtros_incompletos` para que se restablezca el alcance acordado.
2. **Una extracción por página.** Recoge fecha, lugar, ciudad, categorías y asunto original. La misma lectura incorpora referencias visibles a origen y destino, edificio y posición, iconos de recursos y etiquetas de unidades terrestres y navales. Los iconos sin etiqueta se identifican si el mismo archivo de esa cuenta y servidor se ha visto con una etiqueta inequívoca. Una identificación ambigua queda pendiente con la evidencia original.
3. **Lectura incremental.** Compara las claves de la cabecera con las del corte verificado. Un tramo guardado que coincide en orden permite devolver solo las noticias anteriores a ese tramo en la pantalla, es decir, las más recientes. Con páginas de diez filas y ocho claves guardadas, hasta dos avisos nuevos caben en una sola página.
4. **Lectura completa.** Cuando falta el corte o hay una diferencia sin explicar, avanza con **Próximos** y valida el contador, el rango y las filas útiles de cada página. En Atlas, la última página puede figurar como `331-340` aunque solo queden dos filas. Una relectura de la cabecera detecta avisos entrantes. El script incorpora el nuevo prefijo cuando el contador y las filas solapadas lo explican.
5. **Identidad de la fila.** Calcula una clave compatible con el archivo de Atlas a partir del servidor, la cuenta, la fecha literal, la ciudad o lugar, las categorías y el asunto normalizado. El número de página y la hora de lectura acreditan cobertura. Los eventos con la misma fecha se conservan por separado. Si dos avisos de obra comparten clave y sus enlaces verifican parcelas distintas de la misma ciudad, distingue las obras por su parcela y conserva la clave base ya archivada. En otros casos de clave repetida conserva las filas y devuelve `requiere_conciliacion`.
6. **Interrupciones.** Si cambia el contador o se desplaza la cabecera, permite una relectura para conciliar. Si persiste la discrepancia o se interrumpe el acceso, devuelve la mejor cobertura parcial y deja el cursor pendiente. `sesion_requerida` indica que la pestaña está en el lobby. `identidad_sin_verificar` requiere seleccionar la cuenta correcta.

## Lectura corta y recuperación del archivo

Usar el [registro de entregas](entregas.md#noticias-y-drive) para guardar el prefijo operativo y su lote aunque Drive quede pendiente. Un `prefijo_verificado` acredita las páginas leídas y mantiene pendiente la continuidad. Puede alimentar a SIMULADOR y al archivo, con su alcance visible. Para recuperar un hueco, usar una lectura de mantenimiento con el presupuesto de páginas necesario. Conservar el cursor histórico anterior y las fechas del hueco mientras siga sin solapamiento verificado.

## Guardar y validar

1. Usar el destino de la cuenta registrado en `ops-module-mayor-v1`. [El formateador](../scripts/filas-noticias-ciudad.mjs) devuelve las filas de **Log de ciudades** A:O, los candidatos de mejora y `detalles` para **Detalle del log** A:O. Escribir horas y cantidades como celdas numéricas y el asunto como texto literal.
2. Leer las claves ya archivadas y verificar su correspondencia con el corte. Insertar las novedades por fecha en el orden del Intendente. En **Detalle del log**, usar el par clave de evento y número de detalle, una fila por recurso o unidad. La cantidad se toma del desglose visible cuando existe. El total militar queda en el log cuando ya figuran las unidades que lo componen. Conservar las cantidades de iconos sin etiqueta como identificación pendiente. Los avisos de carga de una flota mantienen su propia operación. Las entradas contabilizadas en la vista se apoyan en avisos de llegada, descarga o regreso con bienes.
3. Usar **Edificios** A:N para conciliar ciudad, parcela, clave de inventario, nivel y fecha. Las columnas J:N registran la posición, la hora de la verificación, el nivel rotulado, el estado visible y la fuente. Confirmar las copias del mismo edificio con su ubicación. Si la vista muestra un traslado de edificio o una discrepancia, conservar la evidencia de cada fecha y dejar pendiente el vínculo que resulte ambiguo. Aplicar la mejora del log al nivel posterior del inventario cuando la correspondencia sea inequívoca.
4. Mantener **Vista por ciudad** vinculada a **Recursos**, **Detalle del log**, **Log de ciudades** e **Importaciones**. El selector identifica la ciudad por su ID. Mostrar el saldo con su fecha real y antigüedad, las llegadas posteriores por material y los avisos con niveles confirmados. Los saldos proceden de vistas observadas de ciudad.
5. Registrar cada lectura en **Importaciones** A:M con un identificador estable en los reintentos, su inicio y cierre, operación, estado, páginas, contador, avisos nuevos, avisos añadidos, coincidencias, detalles escritos, último evento archivado y las comprobaciones o dudas. Usar `Archivado` cuando el cotejo de un corte se haya verificado, incluso si no agrega filas. Conservar las pruebas y cortes parciales con sus propios estados. Si el resultado de la escritura es incierto, consultar el identificador y las claves ya existentes antes de reintentar.
6. Releer y verificar los rangos escritos, sus claves y cantidades, y la fila de importación. Guardar después el cursor candidato cuando se haya comprobado la continuidad, así como la cobertura, los iconos confirmados y las incidencias en `ops-module-mayor-v1`, con la revisión recién leída. Una lectura parcial conserva el último cursor verificado y el historial mantiene los eventos que el juego retire de su ventana visible.

## Registro de la primera carga de Atlas

| Paso | Acción y comprobación |
| --- | --- |
| 1 | El navegador abrió el lobby de Gameforge. El titular completó la verificación humana. Se recuperó la pestaña del mundo y se comprobó el alias del perfil. |
| 2 | Se pulsó **Ciudades** y se abrió **Noticias de la ciudad**. Se verificaron las siete categorías y el contador inicial de 332. |
| 3 | Se recorrió la tabla visible de diez en diez. Las 34 páginas aportaron 332 filas. La última tenía dos filas y el rótulo `331-340`. |
| 4 | Se volvió a la cabecera. Aparecían 334 eventos. Dos avisos nuevos encajaron delante de ocho filas solapadas con la primera lectura. |
| 5 | Se revisaron los iconos y los detalles de unidades. Una segunda pasada recuperó 24 desgloses navales que la extracción inicial había omitido. El script actual lee etiquetas terrestres y navales juntas. |
| 6 | Se contrastaron las 11 filas preexistentes. Las noticias aportaron 41 avisos con nivel y ocho niveles posteriores conciliados con el inventario. El depósito de KNO3 en posición 12 quedó pendiente de asignar a una copia del inventario. |
| 7 | Se guardaron y se volvieron a leer 334 filas en el Drive. El corte se cerró el 27/11/2026 a las 00:37 CET con las claves de cabecera para retomar el registro. |

## Validación del lector

- La reproducción del corte de Atlas recuperó 334 filas, 41 avisos de mejora y los 24 desgloses navales. También comprobó la última página parcial, las colisiones y una pérdida de sesión durante la lectura.
- En la prueba en vivo del 27/11/2026 a las 01:07 CET, el lector encontró tres novedades en dos páginas y confirmó las ocho claves del corte anterior. La ejecución duró cerca de dos segundos con la sesión del juego abierta.
