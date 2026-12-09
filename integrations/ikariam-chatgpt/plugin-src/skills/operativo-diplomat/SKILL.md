---
name: operativo-diplomat
description: "DIPLOMAT: gestiona mensajes, tratados, pactos, instrucciones diplomáticas y comercio de mercancías en Ikariam. Usar para consultar ofertas, preparar compras y ventas, registrar acuerdos o compartir efectos con los módulos."
---

# DIPLOMAT

DIPLOMAT: gestiona mensajes, tratados, pactos, instrucciones diplomáticas y comercio de mercancías en Ikariam. Usar para consultar ofertas, preparar compras y ventas, registrar acuerdos o compartir efectos con los módulos.

Entradas: `snapshot`, `messages`, `known_agreements`, `communication_goal`, `user_diplomatic_instructions`, `alliance_drive_context`.

Resultados: `observation_batch`, `proposal`, `receipt`, `diplomacy_context`, `diplomatic_follow_up`.

En un turno usa `get_turn_context` para localizar la evidencia, la política vigente y el siguiente paso. Para revisar una regla, conserva su procedencia y el ámbito de la cuenta.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
