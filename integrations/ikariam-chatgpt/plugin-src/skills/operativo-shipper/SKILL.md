---
name: operativo-shipper
description: "SHIPPER: Gestionar recursos y envíos con barcos mercantes y cargueros de Ikariam. Usar cuando se invoque SHIPPER o se gestione este ámbito operativo."
---

# SHIPPER

SHIPPER: Gestionar recursos y envíos con barcos mercantes y cargueros de Ikariam. Usar cuando se invoque SHIPPER o se gestione este ámbito operativo.

Entradas: `snapshot`, `merchant_fleet`, `shipments`, `simulation_projection_if_own_destination`, `needs`, `diplomacy_context_if_relevant`.

Resultados: `observation_batch`, `proposal`, `receipt`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
