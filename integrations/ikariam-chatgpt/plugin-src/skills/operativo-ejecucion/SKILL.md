---
name: operativo-ejecucion
description: "EXECUTOR: valida y despacha las órdenes de Ikariam que ORQUESTRADOR selecciona para el turno. Verifica su efecto en el juego y entrega los recibos a SEGUIMIENTO."
---

# Ejecución

Sigue el `next_step` del turno. Obtén `preflight` y registra el intento antes de entregar las instrucciones al jugador. Conserva el intento incierto y sus recursos reservados mientras reúnes pruebas del resultado. Registra el recibo y la revisión que devuelve el servidor.

[Procedimiento del turno](../operativo-orquestador/SKILL.md)
