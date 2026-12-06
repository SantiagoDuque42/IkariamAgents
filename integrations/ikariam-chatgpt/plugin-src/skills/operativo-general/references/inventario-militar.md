# Inventario militar del imperio

## Recorrer la vista

Usar `leerInventarioMilitar(vista, { cuenta, catalogo, registrar })` durante la recogida de datos del turno. La cuenta aporta `account_id`, `jugador` y el origen HTTPS del `servidor`. Pasar el catálogo devuelto por `combat_catalog` con sus dos modalidades. La lectura comprueba mundo, jugador y ciudades propias antes y después de abrir la vista.

En Work, construir `vista` con `crearVistaInventarioMilitar(tab, controles)`. Resolver estos elementos desde la sesión visible y usar el mismo visor durante la lectura.

| Control o lector | Valor que debe devolver |
| --- | --- |
| `masConsejeroMilitar(tab)` | Localizador único del **+** justo debajo y a la derecha del consejero militar. |
| `panelDeInventario(tab)` | Localizador del resumen general de unidades. |
| `seccion(tab, modo)` | Lectura de la vista `tropas` o `barcos`. Abrir su pestaña cuando corresponda. Devolver `null` si esa sección no está disponible. |

Si la vista tiene una tabla, devolver su localizador en `tabla`, su `orientacion` como `ciudades_en_filas` o `ciudades_en_columnas` y, si hay varios encabezados, el índice de fila `encabezado` desde cero. El lector toma celdas visibles, etiquetas e iconos. Usar la tabla de unidades apostadas de la cuenta. La pestaña de producción muestra encargos aún en cola. [Notas de actualización de la vista militar](https://forum.ikariam.gameforge.com/forum/thread/117402-versi%C3%B3n-17-0-4-11-08-2026/)

Cuando el panel use celdas combinadas u otra estructura, aportar directamente `filas`. Identificar cada fila con `ciudadId` o con el nombre en `ciudad` y sus `coordenadas` observadas. En `unidades`, aportar `id` del catálogo o `nombre`, y el valor visible en `cantidad`. Indicar `vaciaVerificada` solo con un vacío explícito del juego. Para un recuento conocido como parcial, usar `parcial: true`. Si el guion equivale a cero en esa vista, pasar `guionEsCero: true` tras comprobar su significado. Cada sección puede añadir su referencia de evidencia en `referencia`.

Si el resumen o los movimientos visibles identifican unidades de la cuenta fuera de sus ciudades, pasarlas en `despliegues` con `estado` (`en_transito` o `estacionadas_fuera`), `referencia` inequívoca, `lugar` (destino y, si consta, origen en tránsito) y sus `unidades`. Distinguir las unidades militares de los mercantes.

## Guardar y usar la lectura

Usar `registrar` para entregar a ESTADO las secciones leídas, su `observed_at`, las cantidades por ciudad, la referencia y la cobertura. Usar el registro de cuenta y actualizar las fichas de inventario `general-inventario-tropas-v1` (`army`) y `general-inventario-barcos-v1` (`fleet`) con la revisión recién leída. Una sección sin datos visibles se puede anotar en el corte, conservando el último inventario válido con su fecha. Para una lectura parcial, conservar los datos antiguos de las ubicaciones pendientes con su fecha anterior. Separar `ciudadesPendientes` y las incidencias del total de cantidades efectivamente leídas.

Entregar al modelo `resumirInventarioMilitar(inventario, anterior)`, pasando como referencia el corte completo previo de la misma cuenta y mundo. El resumen conserva fechas, ciudades leídas y pendientes, cambios por ID y despliegues que necesitan conciliación. Guardar el original por el flujo de ESTADO. Si una ciudad o unidad queda fuera de lo leído, conservar su dato previo hasta observarlo. La ausencia de una fila de despliegue no acredita su llegada.

ORQUESTADOR y SIMULADOR pueden usar las filas de cada ciudad que tengan evidencia actual. Para refuerzos y saqueos, partir de la guarnición presente y descontar las reservas ya asignadas. Conciliar las tropas y barcos en tránsito por su referencia. Incorporarlos al nuevo destino cuando MAYOR o el movimiento acrediten su llegada.
