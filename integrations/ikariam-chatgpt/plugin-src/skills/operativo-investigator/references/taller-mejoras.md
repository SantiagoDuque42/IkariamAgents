# Taller de invenciones

## Localizar el edificio

1. Abrir el selector superior de ciudades propias y entrar en la ciudad indicada.
2. Abrir **Mostrar ciudad** y localizar el edificio rotulado **Taller de invenciones**. En la lectura de las ocho ciudades de Atlas del 27/11/2026, se encontró en **Novaria [19:30]**, nivel **28**, posición **9**.
3. Abrir el Taller. **Unidades** muestra las mejoras terrestres. **Barcos** agrupa las navales y las de espacio de carga para mercantes y naves de carga.

| Control | Qué leer |
|---|---|
| **Tarjeta de mejora** | Unidad o nave, próximo nivel, bono actual y siguiente, coste mostrado en oro y cristal y duración. |
| **¡Nivel de construcción insuficiente!** | La tarjeta muestra la mejora y el bloqueo por el nivel del taller de esa ciudad. |
| **¡Mejorar!** | Inicia la mejora cuya tarjeta se ha elegido. Volver a comprobar el nivel y los recursos antes de aplicar una decisión aprobada. |
| **Ampliar** | Gestiona el nivel del edificio. La barra lateral muestra el coste de su siguiente nivel. |

El script consulta las dos pestañas y cruza el coste visible con el cristal de esa ciudad. Usa los costes efectivos del taller para valorar una propuesta. El control visible y las existencias aportan comprobaciones distintas. Para comprometer recursos, confirmar también el oro de la cuenta y cualquier mejora en curso.

## Ejecutar en ChatGPT Work

Cargar [el script](../scripts/taller-mejoras.mjs) desde el directorio de trabajo accesible a la pestaña autenticada. Sin ciudades indicadas, recorre todas las que figuran como propias.

```js
const { leerTalleres, buscarMejoras } =
  await import("file://" + directorioDeTrabajo + "/taller-mejoras.mjs");
const lectura = await leerTalleres(tab, {
  cuenta: ficha.alias,
  mundo: ficha.world,
  servidor: ficha.server_settings.server_code,
  ciudades: ["Novaria"]
});
const opciones = buscarMejoras(lectura, { unidad: "Hoplita", tipo: "daño" });
```

`buscarMejoras` admite unidad y tipo. Los tipos son daño, armadura y carga. Para una misma mejora en varios talleres, muestra primero las tarjetas con control visible y después el menor déficit de cristal. Las lecturas parciales conservan la ciudad y el motivo pendiente.

El recorrido se verificó en Atlas sobre 24 tarjetas terrestres y 22 navales. La versión 14.0.0 actualizó los bonos del taller. Preferir los valores que muestra la tarjeta actual. [Notas oficiales de Ikariam](https://forum.ikariam.gameforge.com/forum/thread/109542-version-14-0-0-21-05-2025/)
