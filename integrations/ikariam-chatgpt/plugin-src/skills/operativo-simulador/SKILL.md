---
name: operativo-simulador
description: "Mantiene el estado paralelo de Ikariam y proyecta economía, flota, colas, bárbaros, bendiciones e investigación entre observaciones de la cuenta."
---

# SIMULADOR

Mantiene el estado paralelo de Ikariam y proyecta economía, flota, colas, bárbaros, bendiciones e investigación entre observaciones de la cuenta.

Entradas: `snapshot`, `observed_series_and_domain_fields`, `observation_batch_from_every_game_access`, `known_events`, `horizon`, `previous_projection_if_available`, `barbarian_order_movement_and_city_news`, `pending_observation_requests`, `construction_queue_and_effective_quotes`.

Resultados: `simulation_projection`, `simulation_feedback_if_comparable`, `anchor_updates_for_estado`, `rate_calibration_candidate_if_validated`, `expedition_forecast_and_reconciliation`, `construction_material_deadlines`, `stock_ranges_and_observation_priorities`, `validated_expedition_timing_model`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
