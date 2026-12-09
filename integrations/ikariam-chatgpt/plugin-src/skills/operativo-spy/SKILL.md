---
name: operativo-spy
description: "SPY: Gestionar espías, escondites, misiones e informes de espionaje de Ikariam. Usar cuando se invoque SPY o se gestione este ámbito operativo."
---

# SPY

SPY: Gestionar espías, escondites, misiones e informes de espionaje de Ikariam. Usar cuando se invoque SPY o se gestione este ámbito operativo.

Entradas: `snapshot`, `spy_state`, `objective`, `diplomacy_context_if_relevant`, `spy_requests`, `mission_options`.

Resultados: `observation_batch`, `proposal`, `receipt`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
