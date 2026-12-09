# Misiones diarias

## Leer el panel

1. Resolver la cuenta y el mundo con `list_accounts` y `get_account` con `view: summary`. Identificar los IDs de las ciudades propias y abrir una de ellas en la sesión de Ikariam de ChatGPT Work.
2. Buscar el icono físico de la pequeña asamblea de personajes en el cuadrante inferior derecho. En la vista de ciudad comprobada, corresponde a `#worldmap #cityDailyTasks` y abre **Tareas diarias**.
3. Ejecutar [el lector](../scripts/misiones-diarias.mjs). Aprovecha el panel si ya está abierto. Si muestra **Recompensas**, selecciona **Tareas**. Comprueba que el clic recae sobre el icono. Si la lista de amigos lo tapa, usa una parte despejada. Si queda fuera de pantalla, puede desplazar el mapa desde una zona libre y vuelve a comprobar la posición.
4. Contrastar el contador con las filas visibles antes de aceptar el corte. La lectura usa la hora del juego, el tiempo restante y los estados mostrados. Los contadores que la interfaz representa sin cifras quedan ausentes. El estado `cobrada` requiere texto o marca visible de cobro.

MAYOR lee el panel y eleva a ORQUESTRADOR las tareas civiles o recompensas disponibles del ciclo. Cuando se seleccione el cobro, EXECUTOR verifica la fila, registra la intención y pulsa **Recoger**. Identificar la recompensa por ciclo y tarea para evitar cobros duplicados. El **Favor disponible** es el saldo visible. **Favor por recoger** suma el Favor de las tareas que muestran **Recoger**.

## Ejecutar en Work

Cargar el módulo desde el paquete y usar el objeto `Tab` del navegador conectado. En el navegador en la nube, copiar el script a un directorio de trabajo bajo `/workspace/shared` e importarlo desde allí. En un entorno sin carpeta compartida, incorporar la función al entorno del navegador y omitir la línea final de exportación.

```js
const { leerMisionesDiarias } = await import(`file://${directorioDeTrabajo}/misiones-diarias.mjs`);
const lectura = await leerMisionesDiarias(tab, {
  cuenta: ficha.alias,
  mundo: ficha.world,
  servidor: ficha.server_settings.server_code,
  ciudadesPropias: registros.filter(r => r.kind === "city").map(r => r.record_id),
  clicEnPunto: punto => tabConGestos.click(punto),
  arrastrarMapa: (inicio, fin) => tabConGestos.drag(inicio, fin)
});
```

`tabConGestos` es el control nativo de la misma pestaña. Las dos funciones de gestos son opcionales con el icono centrado y despejado o con el panel abierto. Si el icono está tapado y el navegador carece de gestos, encuadrar el mapa en la vista de ciudad y volver a invocar el lector.

## Conservar la observación

- Guardar la última lectura `verificada` en `daily_tasks.latest_observation` de `ops-module-mayor-v1`. Usar la última revisión de `get_account` y conservar las demás secciones al actualizar con `save_entry`.
- Preservar cuenta, mundo, ciudad de lectura, hora de observación, contador, Favor y tiempo restante. La ciudad identifica el punto de acceso al panel. En Atlas, Premium y KNO3 mostraron las mismas ocho tareas, el mismo progreso y el mismo Favor el 27/11/2026.
- Una lectura parcial aporta evidencia de consulta. Mantener como referencia el último corte completo, indicar qué falta y conservar los datos visibles. Usar una captura del panel si la sesión no está disponible. Una captura del icono acredita la entrada al panel.
- Usar el tiempo restante tal como figura en el juego. Los reinicios se interpretan con el reloj y la evidencia del mundo correspondiente.
