# Árbol de investigación y academias

## Consejero científico

1. Abrir **Investigación** desde el consejero superior. El bloque central indica los investigadores, los puntos de investigación disponibles y su producción por hora.
2. Elegir una rama en la barra izquierda. En la lista central, abrir la ficha de la tecnología objetivo. Leer el nivel exacto de los futuros, la disponibilidad, el coste y los requisitos marcados como cumplidos.
3. Seguir los requisitos pendientes, aunque estén en otra rama. Ordenarlos antes de la tecnología que habilitan. Si dos objetivos comparten una investigación pendiente, su coste se suma una sola vez en la ruta conjunta.
4. Usar **Investigar** para aplicar una decisión aprobada tras volver a comprobar los requisitos y el saldo. El cálculo del script usa los puntos disponibles y el ritmo de la cuenta en el momento de la lectura.
5. **Al informe general** abre el Informe científico. La tabla reúne nivel, investigadores, plazas y coste diario de las academias. El enlace **Academia** de cada fila abre el edificio correspondiente.

## Academia

| Control | Qué muestra o cambia |
|---|---|
| **Asignar trabajadores** | Muestra ciudadanos libres, investigadores asignados, rendimiento de la ciudad e ingresos por hora. |
| **min**, **máx.**, deslizador y campo | Preparan el número de investigadores que se quiere asignar. **Confirmar** aplica esa cifra. |
| **Realizar experimento** | La oferta muestra puntos, coste en cristal y descanso. La propuesta usa la oferta de esa academia y el cristal que figura en la ciudad. |
| **Utilizar el pergamino de Atenea** | Muestra un precio con descuento. Verificar el pergamino en inventario antes de considerar esta opción. |
| **Balances** | El botón de oro abre el desglose. Sus columnas de ingresos y mantenimiento de investigadores permiten estimar el impacto de una alta. |

## Comparar rutas

- El tiempo base divide los puntos pendientes por el ritmo neto del Consejero. Cada paso muestra su coste acumulado. Volver a calcular tras una investigación que cambie la producción o tras una variación de la dotación.
- Para añadir investigadores, estimar la ganancia marginal a partir del rendimiento actual de cada academia. Limitar las altas a la menor cifra entre las plazas libres y los ciudadanos disponibles. El coste marginal estimado incluye el mantenimiento del investigador y los ingresos de ese ciudadano que se pierden al asignarlo.
- Comparar el ritmo actual con la asignación adicional, un experimento financiable en una academia concreta y la combinación de ambos cuando aporte tiempo. El script usa una oferta de experimento por escenario y la cotización de la interfaz. Refrescarla antes de presupuestar otro experimento o un pergamino.
- Usar el coste estimado y los minutos ahorrados al elevar las alternativas a ORQUESTRADOR. El script recorre vistas de consulta. El jugador aplica los cambios en `Confirmar`, `Investigar` o `Realizar experimento` cuando correspondan.
- Si falta el coste o un requisito del árbol, conservar la parte verificada y dar el dato pendiente antes de fijar el plazo.
- Entregar a ORQUESTRADOR, para SIMULADOR, el saldo y ritmo del Consejero, la ruta de un objetivo o `ruta_conjunta` y las observaciones de academias y experimentos. Al verificar el resultado, publicar la tecnología y nivel acreditados, el gasto de puntos y cualquier cambio de tasa. Seguir el [contrato en común](../../operativo-simulador/references/estado-paralelo.md#ruta-científica).

## Ejecutar en ChatGPT Work

Cargar [el script](../scripts/arbol-investigacion.mjs) mediante el directorio de trabajo accesible a la pestaña autenticada. El selector de ciudades propias permite recorrer las academias por separado. Para una consulta rápida del árbol, pasar `incluirAcademias: false`. Para revisar un subconjunto de academias, pasar sus nombres en `ciudades`.

```js
const { leerInvestigacion, planificarInvestigacion } =
  await import("file://" + directorioDeTrabajo + "/arbol-investigacion.mjs");
const lectura = await leerInvestigacion(tab, {
  cuenta: ficha.alias,
  mundo: ficha.world,
  servidor: ficha.server_settings.server_code,
  objetivos: ["Futuro de la ciencia (3)"]
});
const plan = planificarInvestigacion(lectura, {
  maxOroHora: presupuesto.oroPorHora,
  maxCristal: presupuesto.cristal
});
```

Los objetivos admiten nombre exacto o ID. Con la lista vacía, la lectura toma la primera investigación pendiente de cada rama disponible. El plan calcula una ruta por objetivo y, al pasar varios, una ruta conjunta. Los límites son opcionales para comparar la capacidad visible y se fijan con el presupuesto acordado cuando haya que elegir una propuesta.

## Evidencia

- Consejero científico, Informe científico, Balances y academias de Atlas, versión visible 17.6.1, 27/11/2026.
- Guía comunitaria de academias y experimentos. [Foro oficial de Ikariam](https://forum.ikariam.gameforge.com/forum/thread/116006-guia-constru%C3%A7%C3%A3o-imperial-ikariam-vers%C3%A3o-14-0-1-3/)
