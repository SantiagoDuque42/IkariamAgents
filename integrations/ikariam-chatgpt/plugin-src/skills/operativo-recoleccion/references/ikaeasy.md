# Leer Ikariam con IkaEasy

El usuario comunicó el 25/11/2026 que descargó IkaEasy para facilitar la extracción en su cuenta de Atlas España. La edición y los paneles activos se identifican cuando estén visibles. Usar la extensión como capa visual de la interfaz del juego a través de capturas, transcripciones o una pantalla que el usuario comparta y esté accesible en ChatGPT. Mantener el adaptador `supplied-evidence`; la descarga no habilita acceso directo al navegador, sincronización ni acciones en el juego.

| Vista | Módulo | Qué registrar si está visible |
| --- | --- | --- |
| Ciudad y detalle del edificio | MAYOR | Edificio y copia, nivel actual, nivel objetivo, coste por recurso y cola. Separar coste total de recursos faltantes. |
| Recursos de ciudad | MAYOR y SHIPPER | Stock, producción, consumo y saldo neto con su unidad. Identificar qué valor muestra la interfaz antes de usarlo. |
| Isla y mapa | WORLDLORD | Coordenadas, niveles de yacimientos, filtros de recurso, maravilla u ocupación y marcas de alianza verificadas. SHIPPER puede usar el tiempo de travesía cuando conoce origen y destino. |
| Resumen del imperio si está disponible | MAYOR, SHIPPER, GENERAL o SPY según el panel | Datos visibles por ciudad. Contrastar cifras dinámicas en la vista correspondiente si falta la hora de actualización o la identidad. |

1. Identificar cuenta, mundo, ciudad o isla y hora de observación. Si la hora de captura es desconocida, registrar la hora de recepción como tal y dejar la de observación sin verificar.
2. Conservar la captura como referencia del dato, con etiqueta IkaEasy solo para sus rótulos y paneles. Anotar edición si se ve. Valores recortados, abreviados o ilegibles quedan con su incertidumbre. Las estimaciones de escasez y llegada se conservan como proyecciones.
3. Si discrepan el rótulo y la vista nativa, comprobar el detalle del juego y usar el dato inequívoco más reciente. Antes de comprometer recursos, comprobar coste, existencias y cola en la interfaz correspondiente.
4. Enviar el lote a `operativo-estado`. Los atajos de la extensión quedan fuera de la lectura. Un mapa filtrado o una captura parcial solo acredita lo visible.

Referencias consultadas el 25/11/2026. La ficha de [IkaEasy V3](https://chromewebstore.google.com/detail/ikaeasy-v3/ajadldpgpliefphimkcmoggeidkilpod?hl=en) describe niveles y costes de edificios, balance de recursos y datos de isla y mapa. El [proyecto IkaEasy V4 de RandGor](https://github.com/RandGor/IkaEasy/) documenta además su resumen del imperio. Usar las vistas descritas solo cuando estén presentes en la instalación observada.
