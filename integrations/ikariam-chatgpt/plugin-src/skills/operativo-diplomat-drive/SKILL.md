---
name: operativo-diplomat-drive
description: "Drive de la alianza, submódulo de DIPLOMAT. Cataloga archivos, detecta cambios y conserva referencias para la consulta de los módulos de Ikariam."
---

# Drive de la alianza

Usar al abrir cada turno configurado y ante «DIPLOMAT, revisa el Drive de la alianza». Resolver cuenta y mundo con `get_account`. Leer la nota `ops-module-diplomat-drive-v1` y el [catálogo informativo](references/catalogo-informativo.md). El modo predeterminado es `information_only`. La revisión de fuentes y registro se describe en [turnos](references/turnos.md).

1. Listar la carpeta registrada y sus subcarpetas mediante el conector de Google Drive. Comparar IDs y revisión o fecha de modificación con el último corte. Leer el contenido relevante de fuentes nuevas, cambiadas y pendientes.
2. Registrar hechos, ofertas y peticiones explícitas con procedencia. Dar a las peticiones una identidad estable y conservar recepción, estado, posibles plazos y datos pendientes. Usar WORLDLORD para comprobar jugador, alianza y destino cuando afecten a una decisión.
3. Actualizar el catálogo y su cobertura. En modo informativo, dirigir cada referencia a los módulos indicados solo para consulta. Informar a ORQUESTRADOR del resultado de la revisión para el diario. Para usar datos en planes se requiere una instrucción posterior del usuario y una cuenta configurada en modo `planning`.
4. Informar el desenlace por el diario del ciclo. Cuando haya despacho, cierre o resultado incierto, usar el recibo de SEGUIMIENTO para conciliar su ID antes de volver a proponerlo.

Reutilizar la versión de un archivo mientras sus metadatos coincidan. Si cambia un archivo o falta un campo para una consulta, abrir la sección pertinente. Si falla el conector, conservar el corte previo con su fecha e indicar qué parte quedó sin revisar.

## Recursos en Aliados y relaciones

Al revisar el Excel registrado de MAYOR, aplicar [el balance por jugador](references/recursos-por-jugador.md) si cambió el libro. Incorporar el histórico cotejado a Diplomacia y comunicar al turno las entregas pendientes de identificar.

## Debugger y Learner

Aplicar los [controles comunes](../operativo-orquestador/references/upgraders.md). Aislar estado y aprendizaje por cuenta, mundo y módulo. Deduplicar lecturas por archivo, revisión y rango o sección. Conservar cobertura y resolver cambios simultáneos antes de volver a leer o guardar. Aprender nombres de pestañas y campos únicamente cuando coincidan con evidencia del conector. Mantener como criterios propuestos las prioridades deducidas de documentos. Aplicar las preferencias que confirme el usuario.

Aplica el [motor de aprendizaje](../learning-engine/SKILL.md) a los casos de este módulo.
