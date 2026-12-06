# Consulta del Drive de la alianza

En Atlas el modo vigente es `information_only`, registrado en `ops-module-diplomat-drive-v1`. Abrir `ops-alliance-drive-catalog-v1` para resolver un archivo por nombre, ruta o módulo. Recuperar la última revisión mediante `get_history` si la nota queda fuera del listado de cuenta. Verificar cuenta, mundo y carpeta antes de leer.

| Consulta | Referencia |
| --- | --- |
| Archivos compartidos, contenido y destinatarios | `ops-alliance-drive-catalog-v1` |
| Correspondencias de Farmeos con el censo | `ops-worldlord-farmeos-v1` |
| Informes, candidatos y batallas archivadas | `ops-general-farmeos-v1` |

Cada entrada del catálogo identifica archivo, ruta, enlace original, versión por fecha de modificación, contenido revisado, módulos y alcance. Consultar el archivo original cuando falte un campo o cambie su versión. Mantener fecha, unidades y fuente del dato. Un catálogo actualizado comprueba el archivo. La vigencia en el juego se determina por la observación original.

Al encontrar cambios, actualizar solo las entradas afectadas por ID de archivo. Guardar la revisión de `ops-alliance-drive-catalog-v1` con `expected_revision` y conservar las otras fichas. Para cambios de Farmeos, actualizar primero el índice WORLDLORD y los datos históricos de GENERAL y después sus referencias en el catálogo.

Para [cruzar Farmeos con WORLDLORD](../../operativo-worldlord/references/cruce-farmeos.md), usar la hoja de Atlas y la referencia de cobertura de WORLDLORD. Las hojas de Legacy permanecen como antecedentes archivados. Para compararlas con Atlas hace falta confirmar mundo y fecha de cada registro pertinente. Dos CSV con el mismo SHA-256 representan una sola fuente de valores con ambos enlaces. Las tablas de costes y los libros de economía son referencias para cotejo histórico.

En cada turno, las lecturas nuevas pasan únicamente a este canal de consulta. Informar cobertura o incidencias en el diario. En modo `information_only`, mantener los archivos, hechos, solicitudes y cruces fuera de los cortes de planificación y de DELIBERACIÓN, ARBITRAJE y EXECUTOR. Un cambio a `planning` exige una instrucción posterior del usuario y una revisión explícita del alcance en la cuenta.
