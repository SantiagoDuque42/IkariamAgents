---
name: operativo-investigator
description: "INVESTIGATOR: Gestionar investigación, científicos y rezos a los dioses, bendiciones y milagros de Ikariam. Usar cuando se invoque INVESTIGATOR o se gestione este ámbito operativo."
---

# INVESTIGATOR

INVESTIGATOR: Gestionar investigación, científicos y rezos a los dioses, bendiciones y milagros de Ikariam. Usar cuando se invoque INVESTIGATOR o se gestione este ámbito operativo.

Entradas: `snapshot`, `research`, `religious_state`, `objective`, `diplomacy_context_if_relevant`.

Resultados: `observation_batch`, `proposal`, `receipt`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
