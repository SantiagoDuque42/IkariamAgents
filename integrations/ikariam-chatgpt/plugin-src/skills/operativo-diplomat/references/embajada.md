# Lectura de la Embajada

DIPLOMAT lee el edificio de la capital y guarda las opciones que muestra el juego a esta cuenta. El resumen y los paneles de consulta pueden aportar puntos diplomáticos, datos de la alianza, miembros, cargos, buscador, relaciones y tratados. La lista visible depende del cargo y de los permisos de la cuenta. [Guía de la Embajada de Gameforge](https://gameforge.com/en-GB/games/ikariam-embassy.html)

## Identificar la sesión y abrir el edificio

1. Consultar `get_account`. Usar la ficha de ciudad con `capital: true`, su `record_id`, nombre y mundo. En Atlas la capital registrada es Premium [20:31]. Resolver la ciudad desde el registro vigente para cada cuenta.
2. Desde la sesión visible de esa cuenta, identificar la capital en el selector superior izquierdo, abrir la vista de ciudad y localizar el edificio **Embajada**. El script valida origen, jugador y ciudad propia antes y después de abrirlo.
3. Importar [leer-embajada.mjs](../scripts/leer-embajada.mjs). Crear el adaptador con `crearVistaEmbajada(tab, controles)`. Resolver los controles desde la interfaz de la sesión, como en el resto de recorridos de los módulos.

| Control | Valor observado |
|---|---|
| `vistaCiudad(tab)` | Localizador opcional para volver a la capital desde una vista de isla o mundo. |
| `edificio(tab)` | Localizador único del edificio con su nombre visible o accesible. |
| `menu(tab)` | Contenedor visible de los enlaces o botones del menú de la Embajada. |
| `panel(tab, seccion, etiqueta)` | Localizador del contenido de la opción leída. Para la primera pantalla usar `resumen`. |

El lector recorre las opciones de consulta reconocidas y toma las tablas y el texto visibles de cada panel. Las opciones de gestión y las que requieren comprobación quedan etiquetadas en el inventario del menú. Si falta un panel de consulta o su acceso, se conserva la última lectura con su fecha.

## Guardar y utilizar la lectura

- Leer la revisión más reciente con `get_history`, `kind: "note"` y `record_id: "ops-diplomat-embassy-v1"`. Pasar el JSON de `data.content` como `previa` y su revisión como `revision`. Usar cero tras comprobar que todavía no existe.
- Ejecutar `leerEmbajada(vista, { cuenta, previa, revision, registrar })`. En `cuenta` indicar `account_id`, `world` como código del servidor, `servidor` como origen HTTPS, `jugador` y `capital: { id, nombre }`. `registrar` recibe la solicitud para `save_entry`. Ante un conflicto, recuperar la última revisión, conciliar los paneles por fecha y guardar la observación conciliada.
- La pestaña **Embajada** de Diplomacia lee esa nota y presenta el menú observado y los datos de cada sección. Un resultado de búsqueda registra información sobre la alianza. Un pacto confirmado requiere identificar partes, estado, alcance, vigencia y evidencia de aceptación. DIPLOMAT puede registrarlo en `ops-module-diplomat-v1` siguiendo su procedimiento habitual.
- Para transferir puntos, enviar una solicitud, cambiar un cargo o modificar un acuerdo, preparar la acción concreta en DIPLOMAT y aplicar el flujo de autorización y recibos de EXECUTOR.
