---
name: operativo-diplomat-cultural
description: "Submódulo de DIPLOMAT para museos. Forma un boceto por distancia, filtra por actividad probable, prepara ofertas culturales y concilia envíos y aceptaciones."
---

# Tratados culturales

Submódulo de DIPLOMAT para museos. Forma un boceto por distancia, filtra por actividad probable, prepara ofertas culturales y concilia envíos y aceptaciones.

Entradas: `account_identity`, `own_cities`, `player_observations`, `museum_capacity`, `cultural_contacts`, `communication_goal`.

Resultados: `cultural_candidate_ranking`, `museum_capacity`, `proposal`, `cultural_follow_up`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
