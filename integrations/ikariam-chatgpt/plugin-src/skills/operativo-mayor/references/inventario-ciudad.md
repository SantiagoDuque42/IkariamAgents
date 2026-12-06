# Lectura de edificios y recursos de una ciudad propia

Usar la vista **Mostrar ciudad** cuando el turno ya abre una ciudad propia por una obra, un transporte u otra gestión. Verificar el alias en la cabecera, el servidor, el nombre y las coordenadas del selector y el ID de la ciudad del mapa. Un panel abierto encima del mapa no sustituye la identificación del fondo. La ficha de Marmoria [20:33] de Jugador de ejemplo es la `6002`.

1. Aplicar [la lectura compacta](lectura-compacta.md) donde se haya habilitado y conservar el árbol de accesibilidad durante el piloto o como respaldo. Para leer ese árbol con `getAXState`, usar `disableDiffing: true` y la URL de la misma vista. Si solo se ven algunos campos, conservarlos con su hora y señalar la cobertura. Usar una captura aportada como evidencia fechada cuando la sesión la requiera.
2. Recuperar la ciudad y `ops-mayor-city-inventory-<id>`. Pasar los niveles registrados como `knownBuildings` y las posiciones comprobadas como `knownPositions`. Para las ciudades antiguas, recuperar las posiciones de **Edificios** o del historial antes de asociar copias repetidas. Si un edificio se movió o la copia es ambigua, conservar la evidencia y conciliar antes de asignar otra clave.
3. Leer los rótulos de todas las parcelas. En Atlas, las posiciones 0 a 24 acreditan la cobertura completa. Los depósitos, almacenes y puertos de un mismo tipo conservan su propia clave y parcela. El nivel que figura en la cola y el cronómetro se guardan como evidencia de obra aparte. Un nivel objetivo no actualiza el nivel efectivo. Una parcela sin lectura inequívoca queda pendiente.
4. Incorporar el panel visible **Depósito → Visión general de mercancías de la ciudad** cuando el objetivo requiera capacidad o protección y falte una lectura vigente. Conservar su propia hora. Usar los encabezados **Total**, **Capacidad**, **Asegurado contra robo** e **Inseguro**. Si todo el stock aparece seguro, el valor protegido puede representar solo el stock. Obtener el umbral del desglose de almacenes y modificadores visibles antes de actualizarlo, o conservar el último umbral verificado. Nunca deducirlo de un nivel.

El [lector](../scripts/inventario-ciudad.mjs) normaliza el árbol visible. Su entrada no interactúa con controles del juego. En Work, cargar el script desde el paquete y pasar el árbol completo de la misma pestaña, o ejecutar el formateo fuera del navegador a partir del árbol ya leído.

```js
const resultado = leerInventarioCiudad({
  cityScreen, storageScreen, cityUrl, storageUrl,
  accountId, alias, world, server,
  city: { id, name, x, y }, knownBuildings, knownPositions,
});
```

`storageScreen` y `storageUrl` se omiten cuando la visita normal no muestra el panel. El resultado contiene el `observation_batch`, las posiciones, los niveles, los campos de recursos verificados y la cobertura. Antes de guardar, ORQUESTRADOR entrega el lote a SIMULADOR para el contraste y a ESTADO para la conciliación. ESTADO guarda los niveles por clave y hora en la ficha de ciudad y las parcelas en la nota de inventario. SIMULADOR incorpora esos campos al inventario observado de su siguiente corte. Las existencias, capacidad y protección siguen siendo series independientes.
