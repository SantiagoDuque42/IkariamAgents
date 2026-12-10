# Correspondencias entre Farmeos y el mapa de Atlas

Consultar `ops-worldlord-farmeos-v1` para buscar por alias, ciudad o coordenadas. Cada ficha conserva las filas de Farmeos y las observaciones fechadas del censo. GENERAL puede abrir `ops-general-farmeos-v1` para ver sus informes, batallas y el reparto de botín, con el origen de cada cifra. Ambos registros están destinados a consulta.

Para actualizar un cruce por cambios, reunir las filas con ciudad y jugador de **Reportes**, **Potenciales farmeos** y las entradas de batalla de **Registro de saqueos** de la hoja de Atlas. Extraer la fecha que conste para el informe, censo o batalla. Usar el mapa de WORLDLORD por coordenadas, la copia fechada devuelta por `search_atlas_map` y la cobertura de **Atlas bruto**. Mantener las dos fechas y sus referencias.

Ejecutar `python3 scripts/cruzar_farmeos.py entrada.json` desde WORLDLORD si hay intérprete. La entrada contiene `server`, `records`, `islands` y `cities`. Cada fila declara `server`, `coordinates` y `ref`. Las filas de Farmeos añaden `player`, `city`, `kind` y, si figura, `observed_at` o `reported_state`. Las ciudades del mapa aportan `player`, `city` y los datos observados de identificación o estado, con fecha cuando conste.

La coincidencia exige el mismo servidor, coordenadas, nombre de ciudad y alias. Conservar ciudades de igual nombre en islas distintas. Si solo se puede ubicar la isla, usar `island_only`. Si hay lista de ciudades y no coincide, usar `city_unverified`. Mantener las filas sin coordenadas como `missing_coordinates`. Conservar la incertidumbre de las fuentes y ambas versiones ante discrepancias. Filas de varias hojas pueden referirse a la misma ciudad y siguen conservando sus propias fechas.

El cruce solo documenta lo que coincide entre los registros accesibles. Datos de un mismo censo conservan su procedencia común. El estado observado de una ciudad es histórico. En Atlas esta ficha se actualiza en modo informativo y queda fuera de los planes.
