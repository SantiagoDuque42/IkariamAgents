---
name: operativo-recoleccion
description: "Recoge observaciones operativas de Ikariam desde fichas, capturas, archivos y mapa; usar al incorporar datos del imperio o preparar entradas para los módulos de decisión."
---

# collect

Recoge observaciones operativas de Ikariam desde fichas, capturas, archivos y mapa; usar al incorporar datos del imperio o preparar entradas para los módulos de decisión.

Entradas: `sources`.

Resultados: `observation_batch`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
