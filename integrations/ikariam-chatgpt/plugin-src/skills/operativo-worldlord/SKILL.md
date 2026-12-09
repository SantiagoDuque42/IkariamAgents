---
name: operativo-worldlord
description: "WORLDLORD: Extraer datos del mapamundi de Ikariam: islas, jugadores, ciudades, puntuaciones y clanes o alianzas. Usar cuando se invoque WORLDLORD o se gestione este ámbito operativo."
---

# WORLDLORD

WORLDLORD: Extraer datos del mapamundi de Ikariam: islas, jugadores, ciudades, puntuaciones y clanes o alianzas. Usar cuando se invoque WORLDLORD o se gestione este ámbito operativo.

Entradas: `server_identity`, `map_sources`, `coverage`, `diplomacy_context_if_relevant`.

Resultados: `observation_batch`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
