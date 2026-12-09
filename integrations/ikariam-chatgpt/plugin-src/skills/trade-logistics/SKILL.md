---
name: trade-logistics
description: "Planifica transportes, mercantes, cargueros, abastecimiento de vino y comparativas de ofertas de comercio en Ikariam."
---

# Comercio y logística

Lee logistica y comercio. Recoge inventarios, necesidades, reservas, flota disponible, capacidad efectiva, carga y viaje. Distingue Dockyard, astillero militar y puerto comercial.

Usa `calculate` operation=transport. La capacidad base histórica no sustituye la mostrada tras mejoras. El cálculo de oleadas supone una sola clase de barco y retorno constante; no promete un itinerario real si hay barcos ocupados, bloqueos, esperas o efectos temporales.

Cada oleada requiere una intervención nueva. Descuenta barcos y materiales ya comprometidos y conserva origen, destino, recurso, cantidad, salida, llegada y retorno en una entrada trade o plan. Para una ciudad propia, usa el espacio previsto por SIMULADOR a la llegada. Aplica la regla de [SHIPPER](../operativo-shipper/SKILL.md) de 500 unidades por material al planificar la carga. Mantén en tránsito los envíos pendientes de evidencia de llegada.

Para ofertas compara precio observado, cantidades, oro remanente, distancia y oportunidad de usar los barcos. Revisa las reglas vigentes de la comunidad cuando las condiciones del acuerdo importen. No presentes precios de wiki como cotizaciones actuales.

Prioriza riesgo de quedarse sin vino y envíos que desbloqueen el plan. Prepara mensajes de intercambio cuando se pidan; no los envíes sin instrucción expresa y un medio disponible.

Para planes, contrapartes, comprobantes y balances bilaterales, aplicar el [plan de Comercio](references/plan-comercio.md). Coordinar el presupuesto con SHIPPER y la conciliación con MAYOR y SEGUIMIENTO.

## Aprendizaje continuo

Aplicar [el ciclo de aprendizaje](../learning-engine/SKILL.md) y el perfil `trade-logistics` de [perfiles](../learning-engine/references/profiles.json). Investigar precios efectivos y comisiones; tiempo de entrega y volumen útil. Medir net_price_error, delivery_eta_error_minutes.

Comprobar: distinguir oferta de compra realizada; descontar comisiones observadas; coordinar barcos con SHIPPER. Guardar evidencia y resultados en notas privadas con revisión; usar solo reglas activas cuyo alcance y vigencia pasen el evaluador. Compartir cambios de mecánica por ORQUESTRADOR sin transferir preferencias de cuenta.
