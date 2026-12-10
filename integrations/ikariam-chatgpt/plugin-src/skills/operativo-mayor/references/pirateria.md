# Piratería y puntos de rapiña

## Acceso a la Fortaleza pirata

1. Verificar la cuenta y el mundo con `get_account` y abrir una ciudad propia en la pestaña autenticada de Ikariam. En Atlas, la sede comprobada para Jugador de ejemplo es **Premium [20:31]**, ID `6051`. El selector superior ofrece **Mostrar ciudad** para volver al mapa de la ciudad elegida.
2. Localizar **Fortaleza pirata** por el rótulo del edificio o reutilizar el panel si ya está abierto. En Premium se vio en la posición 17 y a nivel 11 el 27/11/2026. Buscar el rótulo en cada ciudad.
3. Abrir **Misiones de rapiña → Enviar a la tripulación a una incursión**. La opción predeterminada es **Barco-espolón · 1 h → Abordar**, entre **Barco mercante** (30 min) y **Submarino** (2 h) en el panel comprobado. En Premium ofrecía **1.131 puntos de rapiña y 560 de oro**. Leer siempre la recompensa de la fila actual.
4. Si aparece un requisito de nivel o un aviso de incursión, registrar el texto que muestra el juego. Para preparar el pirateo predeterminado, exigir una única fila válida de **Barco-espolón** de 3.600 segundos y su control **Abordar** habilitado.

## Controles y datos de la fortaleza

| Control o dato | Uso |
| --- | --- |
| **Misiones de rapiña** | Muestra los destinos, la duración, el oro, los puntos de rapiña y el estado de **Abordar** de cada fila. Si hay una incursión en marcha, recoger el aviso o contador que esté visible. |
| **Abordar** | Inicia la misión de su fila. Para el valor predeterminado, localizar **Barco-espolón · 1 h**. |
| **Puntos de rapiña** y **Tiempo restante hasta evaluación** | Dan el saldo actual y el plazo del ciclo que muestra la cabecera. |
| **Clasificación diaria** y flechas | Muestran la posición y los puntos de la última actualización. Leer solo la fila de la cuenta y conservar esos puntos por separado del saldo actual. Las flechas recorren la clasificación. |
| **Brío de la tripulación** | Muestra el brío antes de la bonificación y el indicador de bonificación. La explicación del panel muestra el umbral de puntos y el extra correspondiente. |
| **Canjear puntos de rapiña por brío de la tripulación** | Usa el deslizador o campo de cantidad, **min** y **máx.** para ajustar la cantidad. **Confirmar** aplica el canje. Leer los puntos y el tiempo mostrados antes de preparar esa orden. |
| **Panel lateral del edificio** | Muestra los controles de construcción según el estado de la ciudad. |

Ante «MAYOR, revisa la piratería», presentar saldo, posición, brío y próxima evaluación con su fecha de lectura. Ante «MAYOR, prepara un pirateo», usar por defecto **Barco-espolón · 1 h** y devolver la instrucción que corresponde al estado del panel. Para un canje solicitado, comprobar la cantidad, los puntos que quedarían y el efecto sobre la bonificación visible. En un turno operativo, ORQUESTRADOR arbitra el abordaje o canje y [EXECUTOR](../../operativo-ejecucion/references/entrega-y-confirmacion.md) pulsa el control correspondiente de la fila autorizada. Verificar cualquier misión iniciada con la evidencia visible de su comienzo, y el abono con una nueva observación del saldo y del resultado cuando esté disponible.

## Ejecutar en ChatGPT Work

El [lector](../scripts/pirateria.mjs) recibe la pestaña y los IDs comprobados de las ciudades propias. Si empieza en el mapa, abre el enlace de vista del edificio tal como aparece en la interfaz, incluso si el mapa deja el edificio fuera de pantalla. Si empieza con el panel abierto, lo reutiliza. El catálogo contabiliza únicamente las filas y las recompensas observadas.

```js
const { leerPirateria } = await import("file://" + directorioDeTrabajo + "/pirateria.mjs");
const lectura = await leerPirateria(tab, {
  cuenta: ficha.alias,
  mundo: ficha.world,
  servidor: ficha.server_settings.server_code,
  ciudadesPropias: idsCiudadesPropias
});
```

En el navegador en la nube, cargar el archivo desde el directorio compartido conforme a las capacidades de la sesión. El resultado incluye `pirateo_predeterminado.estado` y, si la fila está disponible, `pirateo_predeterminado.instruccion`. Los campos ausentes se devuelven como `null`. Ante `requiere_vista_ciudad`, usar **Mostrar ciudad**. Ante `fortaleza_no_visible`, comprobar la sede registrada cuando la petición permita cambiar de ciudad. Una lectura `parcial` se puede usar como evidencia puntual indicando qué campo falta.

Guardar solo lecturas `verificada` en `piracy.latest_observation` de `ops-module-mayor-v1`, mediante `save_entry` con revisión. Conservar el resto de secciones y registrar la ciudad origen y la hora del juego. La preferencia de misión se mantiene en `piracy.default_mission` y la sede verificada en `piracy.verified_city`.

Fuente de comprobación en vivo de la ruta y los controles. Fortaleza pirata de Premium, Atlas, versión 17.6.1, 27/11/2026.
