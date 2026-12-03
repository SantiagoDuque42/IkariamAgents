# Noticias de la ciudad

## Ejecutar la lectura

1. Usar `list_accounts` y `get_account` para identificar la cuenta, el mundo y el código de servidor. Leer `ops-module-mayor-v1` para obtener `city_news.coverage`, la hoja de Drive de esa cuenta y los iconos ya verificados para ese servidor si constan.
2. Localizar la pestaña autenticada del mundo en el navegador conectado a ChatGPT Work. Si el lobby sigue autenticado, abrir el mundo con el control visible de esa cuenta y seleccionar la pestaña nueva. Cerrar avisos informativos que tapen el asesor mediante su propio botón. Una verificación humana o una sesión cerrada requieren completar el acceso por los controles del navegador. Retomar con exportación, texto o captura aportados si la pestaña sigue inaccesible y anotar el alcance de esa evidencia.
3. Leer [el script de extracción](../scripts/noticias-ciudad.mjs) del paquete y cargarlo una vez en el entorno del navegador autorizado. En el navegador en la nube con carpeta compartida habilitada, copiar los dos archivos de scripts a un directorio de trabajo bajo `/workspace/shared` e importarlos en la herramienta del navegador. Si el entorno no comparte archivos, incorporar la función del lector como un bloque de código en la herramienta del navegador, omitiendo la línea de exportación del módulo. El formateador puede ejecutarse localmente sobre el JSON devuelto. El script recibe el objeto `Tab` del navegador y utiliza sus locators y su lectura del DOM visible.

```js
const { leerNoticiasCiudad } = await import(`file://${directorioDeTrabajo}/noticias-ciudad.mjs`);
const { prepararFilasNoticias } = await import(`file://${directorioDeTrabajo}/filas-noticias-ciudad.mjs`);
const lectura = await leerNoticiasCiudad(tab, {
  cuenta: ficha.alias,
  mundo: ficha.world,
  servidor: ficha.server_settings.server_code,
  corte: estadoMayor?.city_news?.coverage,
  iconosVerificados: estadoMayor?.city_news?.iconos_verificados
});
if (lectura.estado === "incremental" || lectura.estado === "completo") {
  const ciudadesPropias = registros.filter(registro => registro.kind === "city")
    .map(registro => ({ nombre: registro.data.name, id: registro.record_id }));
  const { filas, mejoras, detalles } = prepararFilasNoticias(lectura, ciudadesPropias);
  // Verificar e incorporar el log, el desglose y las mejoras en Drive.
}
```

Para una lectura grande, guardar el JSON de la ejecución en un directorio de trabajo privado y devolver primero el resumen, las páginas, el contador y el estado. La fuente corresponde a la pestaña autenticada del usuario. El código maneja la interfaz en español.

## Qué comprueba el script

1. **Cuenta y vista.** Comprueba el origen del servidor y el alias del perfil. Abre **Ciudades → Intendente → Noticias de la ciudad**. Lee el reloj del juego, el contador de eventos y los siete filtros. Si faltan categorías, devuelve `filtros_incompletos` para que se restablezca el alcance acordado.
2. **Una extracción por página.** Recoge fecha, lugar, ciudad, categorías y asunto original. La misma lectura incorpora referencias visibles a origen y destino, edificio y posición, iconos de recursos y etiquetas de unidades terrestres y navales. Los iconos sin etiqueta se identifican si el mismo archivo de esa cuenta y servidor se ha visto con una etiqueta inequívoca. Una identificación ambigua queda pendiente con la evidencia original.
3. **Lectura incremental.** Compara las claves de la cabecera con las del corte verificado. Un contador coherente y un tramo guardado que coincide en orden permiten devolver solo las noticias anteriores a ese tramo en la pantalla, es decir, las más recientes. Con páginas de diez filas y ocho claves guardadas, hasta dos avisos nuevos caben en una sola página.
4. **Lectura completa.** Cuando falta el corte o hay una diferencia sin explicar, avanza con **Próximos** y valida el contador, el rango y las filas útiles de cada página. En Atlas, la última página puede figurar como `331-340` aunque solo queden dos filas. Una relectura de la cabecera detecta avisos entrantes. El script incorpora el nuevo prefijo cuando el contador y las filas solapadas lo explican.
5. **Identidad de la fila.** Calcula una clave compatible con el archivo de Atlas a partir del servidor, la cuenta, la fecha literal, la ciudad o lugar, las categorías y el asunto normalizado. El número de página y la hora de lectura acreditan cobertura. Los eventos con la misma fecha se conservan por separado. Si dos filas comparten clave, conserva ambas y devuelve `requiere_conciliacion` para revisar sus detalles y su multiplicidad.
6. **Interrupciones.** Si cambia el contador o se desplaza la cabecera, permite una relectura para conciliar. Si persiste la discrepancia o se interrumpe el acceso, devuelve la mejor cobertura parcial y deja el cursor pendiente. `sesion_requerida` indica que la pestaña está en el lobby. `identidad_sin_verificar` requiere seleccionar la cuenta correcta.

## Guardar y validar

1. Usar el destino de la cuenta registrado en `ops-module-mayor-v1`. [El formateador](../scripts/filas-noticias-ciudad.mjs) devuelve las filas de **Log de ciudades** A:O, los candidatos de mejora y `detalles` para **Detalle del log** A:O. Escribir horas y cantidades como celdas numéricas y el asunto como texto literal.
2. Leer las claves ya archivadas y verificar su correspondencia con el corte. Insertar las novedades debajo del encabezado en el orden del Intendente. En **Detalle del log**, usar el par clave de evento y número de detalle, una fila por recurso o unidad. La cantidad se toma del desglose visible cuando existe. El total militar queda en el log cuando ya figuran las unidades que lo componen. Conservar las cantidades de iconos sin etiqueta como identificación pendiente. Los avisos de carga de una flota mantienen su propia operación. Las entradas contabilizadas en la vista se apoyan en avisos de llegada, descarga o regreso con bienes.
3. Usar **Edificios** A:N para conciliar ciudad, parcela, clave de inventario, nivel y fecha. Las columnas J:N registran la posición, la hora de la verificación, el nivel rotulado, el estado visible y la fuente. Confirmar las copias del mismo edificio con su ubicación. Si la vista muestra un traslado de edificio o una discrepancia, conservar la evidencia de cada fecha y dejar pendiente el vínculo que resulte ambiguo. Aplicar la mejora del log al nivel posterior del inventario cuando la correspondencia sea inequívoca.
4. Mantener **Vista por ciudad** vinculada a **Recursos**, **Detalle del log**, **Log de ciudades** e **Importaciones**. El selector identifica la ciudad por su ID. Mostrar el saldo con su fecha real y antigüedad, las llegadas posteriores por material y los avisos con niveles confirmados. Los saldos proceden de vistas observadas de ciudad.
5. Registrar cada lectura en **Importaciones** A:M con un identificador estable en los reintentos, su inicio y cierre, operación, estado, páginas, contador, avisos nuevos, avisos añadidos, coincidencias, detalles escritos, último evento archivado y las comprobaciones o dudas. Usar `Archivado` cuando el cotejo de un corte se haya verificado, incluso si no agrega filas. Conservar las pruebas y cortes parciales con sus propios estados. Si el resultado de la escritura es incierto, consultar el identificador y las claves ya existentes antes de reintentar.
6. Releer y verificar los rangos escritos, sus claves y cantidades, y la fila de importación. Guardar después el cursor candidato, la cobertura, los iconos confirmados y las incidencias en `ops-module-mayor-v1`, con la revisión recién leída. Una lectura parcial conserva el último cursor verificado y el historial mantiene los eventos que el juego retire de su ventana visible.

## Validación del lector

Se verificaron en Atlas la última página parcial, los avisos concurrentes, los desgloses de unidades y la reanudación desde un corte verificado. Consultar el historial privado de la cuenta para reconstruir una importación concreta.
