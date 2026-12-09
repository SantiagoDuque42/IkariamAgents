---
name: operativo-planificacion
description: "PLAN OPERATIVO de Orquestador. Calcula horizontes de 24 horas, siete días y 30 días, organiza hitos de los proyectos activos y aporta necesidades fechadas a las decisiones de cada turno de Ikariam."
---

# Plan operativo

PLAN OPERATIVO de Orquestador. Calcula horizontes de 24 horas, siete días y 30 días, organiza hitos de los proyectos activos y aporta necesidades fechadas a las decisiones de cada turno de Ikariam.

Entradas: `snapshot`, `active_projects`, `simulation_projection_if_available`, `verified_construction_quotes`, `shipper_route_options_if_available`, `next_turn_if_scheduled`.

Resultados: `rolling_operational_plan`, `turn_candidates`, `supply_deadlines`, `planning_gaps`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
