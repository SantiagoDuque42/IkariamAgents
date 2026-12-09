# Santuario y bendiciones

## Abrir el Santuario

1. Identificar la cuenta y el mundo a partir de la ficha de la cuenta y de la pestaña autenticada de Ikariam en ChatGPT Work. En Atlas, la ciudad sede comprobada es **Premium [20:31]** (ID 6051).
2. En el plano de la ciudad, abrir el edificio rotulado **Santuario de los Dioses**. En la visita del 27/11/2026 era de nivel 21 y ocupaba la posición 13. Buscar siempre el rótulo del edificio.
3. En **Vista general**, leer el **Favor** disponible y el estado de cada dios. En **Venerar**, leer las asignaciones de todas las ciudades en el mismo panel. El triángulo a la derecha de cada fila despliega la fecha de inicio de la veneración, los recursos por bendición y el porcentaje actual.

## Controles del edificio

| Control | Qué hace y qué leer |
|---|---|
| **Vista general** | Abre las tarjetas de Pan (madera), Dioniso (vino), Tique (mármol), Pluto (oro), Tea (cristal) y Hefesto (azufre). Cada tarjeta muestra el contador de **Benevolencia**, los puntos donados y, cuando procede, sus controles. |
| **Donar** | Gasta **100 de Favor al pulsarlo** y reinicia a **tres días** la Benevolencia de ese dios. Si su barra está por debajo del máximo, la sube un escalón de 100 puntos hasta 1.000. En 1.000/1.000, la donación renueva el plazo. |
| **Vellocinos de bronce, plata y oro** | Ofrecen extensiones de **3, 7 y 14 días**, respectivamente. Consultar en la interfaz el precio y las condiciones de la extensión antes de proponerla. La compra usa Ambrosía. |
| **Venerar** | Muestra los pares **Ciudad → Deidad**. Los dos desplegables de cada fila permiten cambiar la asignación. Leer la opción actual en los dos antes de proponer un cambio. |
| **Triángulo de cada fila** | Expande o contrae el detalle de la ciudad. «Veneración desde» indica cuándo se asignó la deidad. |
| **Panel lateral** | Los encabezados plegables muestran nivel, costes y cola de edificios. **Ampliar**, **Demoler**, **Cancelar** y **Reducir tiempo de construcción** corresponden al plan de construcción. |
| **×** | Cierra la ventana y devuelve al plano de la ciudad. |

## Revisar el ciclo de tres días

- Cruzar **Venerar** con **Vista general** y tomar la barra de cada dios venerado como referencia para renovar desde el máximo. Mientras muestre **1.000/1.000**, esperar con coste previsto de **0 de Favor**. La cuenta atrás de **Benevolencia** indica cuándo conviene volver a mirar la barra, incluso si llega a cero.
- En cuanto la barra muestre **900/1.000**, priorizar **una donación de 100 de Favor por dios**, aunque tenga varias ciudades asignadas. La misma donación devuelve la barra a 1.000 y renueva el plazo. Si la barra está ausente o resulta ilegible, revisarla antes de proponer un gasto.
- Para barras por debajo de 900, usar la cuenta atrás vigente y un margen de aviso configurable, de 24 horas por defecto. Un guion requiere revisar el contador. Presupuestar aparte las donaciones adicionales para subir escalones. Si falta Favor, consultar el saldo y las tareas cobrables de MAYOR.
- Desde la versión 17.5.0, prolongar la gracia o canjear la bendición diaria de un dios requiere que al menos una ciudad lo venere.
- Pasar las renovaciones propuestas a ORQUESTRADOR si corresponde. Para verificar una renovación de 900 a 1.000 aplicada por el jugador, volver a leer **Vista general** y conciliar la subida de la barra, la reducción de 100 de Favor en el saldo y el reinicio del contador.
- Para comprobar el efecto en una ciudad que venere al dios, seleccionar esa ciudad y situar el cursor sobre el recurso correspondiente en la barra superior. Leer el porcentaje de bonificación visible y guardar el momento de la observación, la ciudad, el recurso y el dios. En Atlas esta ruta fue indicada por el usuario. Tomar lecturas antes y después para acotar la transición y para distinguir el porcentaje visible de la tasa neta resultante.
- Guardar la última observación validada en `sanctuary.latest_observation` de `ops-module-investigator-v1` cuando se solicite actualizar el registro. Conservar cuenta, mundo, ciudad sede, hora del juego, saldo, tarjetas, asignaciones y comprobación posterior cuando corresponda.
- Publicar al corte compartido las tarjetas y asignaciones que se hayan leído. Usar `temporizador_benevolencia` del script para los segundos restantes y la precisión según la unidad visible. Registrar cualquier bendición temporal diaria con su propio reloj. Asociar los porcentajes efectivos a la ciudad que los muestra y las tasas posteriores verificadas a la serie afectada. Ver el [contrato del SIMULADOR](../../operativo-simulador/references/estado-paralelo.md#santuario).

## Ejecutar en ChatGPT Work

El [script del Santuario](../scripts/santuario-bendiciones.mjs) reutiliza la pestaña autenticada, abre el edificio si hace falta y lee ambas pestañas y el detalle de la sede. Sus clics abren vistas o despliegan información. Usa el objeto `Tab` documentado por el navegador de Work. En el navegador en la nube, cargar el módulo desde el directorio de trabajo compartido conforme a las capacidades de la sesión.

```js
const { leerSantuario } = await import("file://" + directorioDeTrabajo + "/santuario-bendiciones.mjs");
const lectura = await leerSantuario(tab, {
  cuenta: ficha.alias,
  mundo: ficha.world,
  servidor: ficha.server_settings.server_code,
  ciudad: ciudadSedeVerificada,
  horasAviso: 24,
  subirPanel: punto => tabConGestos.scroll(punto, "up", 4)
});
```

`ciudadSedeVerificada` contiene `id` y `nombre`, y admite `url` si es la ruta canónica de la ciudad comprobada en la pestaña. Si Work carece de gestos, omitir `subirPanel`. El argumento ayuda a recuperar el encabezado si quedó recortado al desplegar una fila. Si el resultado es `parcial`, conservar la evidencia visible y revisar la etapa pendiente antes de arbitrar.

## Fuentes

- Interfaz en vivo del Santuario de Premium en Atlas, versión visible 17.6.1, 27/11/2026.
- [Guía de Edificación Imperial V5, sección Santuario](https://forum.ikariam.gameforge.com/forum/thread/110466-gu%C3%ADa-de-edificaci%C3%B3n-imperial-v5-versi%C3%B3n-de-ikariam-14-0-1/?postID=1311565)
- [Renovación de tres días con 1.000 de Favor donado](https://forum.ikariam.gameforge.com/forum/thread/97635-no-issue-shrine-can-donate-past-maximum-1000-favor/?postID=1171553)
- [Vellocinos de benevolencia](https://forum.ikariam.gameforge.com/forum/thread/111870-tutorial-santu%C3%A1rio-dos-deuses-2/)
- [Condiciones de veneración desde la versión 17.5.0](https://forum.ikariam.gameforge.com/forum/thread/118428-versi%C3%B3n-17-5-0-08-09-2026/?postID=1342684)
