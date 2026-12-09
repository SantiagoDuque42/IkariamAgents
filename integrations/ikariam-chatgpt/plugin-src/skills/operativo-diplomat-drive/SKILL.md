---
name: operativo-diplomat-drive
description: "Drive de la alianza, submódulo de DIPLOMAT. Cataloga archivos, detecta cambios y conserva referencias para la consulta de los módulos de Ikariam."
---

# Drive de la alianza

Drive de la alianza, submódulo de DIPLOMAT. Cataloga archivos, detecta cambios y conserva referencias para la consulta de los módulos de Ikariam.

Entradas: `account_identity`, `turn_projects`, `shared_drive`, `previous_index`.

Resultados: `alliance_drive_context`, `alliance_drive_catalog`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
