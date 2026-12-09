---
name: operativo-mayor
description: "MAYOR: Leer ciudades propias, edificios, noticias, misiones diarias y piratería de Ikariam. Usar para inventario, Favor, puntos de rapiña o para preparar el Barco-espolón de 1 h."
---

# MAYOR

MAYOR: Leer ciudades propias, edificios, noticias, misiones diarias y piratería de Ikariam. Usar para inventario, Favor, puntos de rapiña o para preparar el Barco-espolón de 1 h.

Entradas: `account_identity`, `city_sources`, `registered_cities`, `diplomacy_context_if_relevant`.

Resultados: `observation_batch`, `proposal_if_piracy_or_daily_tasks`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
