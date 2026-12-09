---
name: operativo-general
description: "GENERAL: Gestionar batallas terrestres, navales y contra bárbaros, defensa, ejército y flota militar de Ikariam. Usar cuando se invoque GENERAL o se gestione este ámbito operativo."
---

# GENERAL

GENERAL: Gestionar batallas terrestres, navales y contra bárbaros, defensa, ejército y flota militar de Ikariam. Usar cuando se invoque GENERAL o se gestione este ámbito operativo.

Entradas: `snapshot`, `army`, `military_fleet`, `battle_reports`, `objective`, `diplomacy_context_if_relevant`.

Resultados: `observation_batch`, `proposal`, `receipt`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
