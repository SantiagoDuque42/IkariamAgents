# Entregas entre módulos

ORQUESTRADOR conserva un corte inmutable por iteración. A cada módulo entrega `cycle_id`, `account_id`, `world`, `snapshot_id` y `basis_revisions` junto con las referencias y los campos que necesita. Un dominio puede usar el mismo lote de MAYOR o SHIPPER que otro dominio. Pedir una lectura nueva cuando un campo requerido falte, haya caducado o haya cambiado, y reutilizar las demás.

Cada módulo devuelve una entrega agregada para el corte. `ready` indica salida utilizable. `partial` identifica salidas válidas y las carencias que afectan a las restantes. `blocked` indica que la etapa necesita una revisión antes de producir resultados. Registrar los IDs de los objetos guardados o recuperables y explicar las incidencias por campo, fuente o dependencia.

```json
{
  "cycle_id": "ciclo-demo",
  "account_id": "demo-account",
  "world": "demo-world",
  "snapshot_id": "snapshot-demo",
  "basis_revisions": {"city:demo": 7},
  "module_id": "operativo-simulador",
  "status": "ready",
  "output_ids": {"simulation_projection": ["ops-sim-proj-ciclo-demo"]},
  "issues": []
}
```

Entregar `snapshot_digest` si el verificador local está disponible. Con Python, validar las entregas y agrupar referencias con el script de ORQUESTRADOR. El segundo archivo incluye `cycle_id`, `expected_modules`, `results` y, al reanudar, el resultado persistido como `previous`. Pasar `current_revisions` al revalidar el mapa material ya normalizado. Aplicar las mismas comprobaciones en el flujo si no se puede invocar Python.

```bash
python3 scripts/handoff.py snapshot.json entregas.json
```

Publicar los `output_ids` aceptados y las incidencias en el diario del ciclo. Persistir el resultado breve del verificador cuando el turno quede pendiente para que otro turno pueda continuarlo. Reutilizar entregas idénticas. Tras una entrega parcial, incorporar sus referencias a la respuesta corregida. Los módulos de `retry_modules` pueden recuperar solo el paso pendiente cuando sus insumos estén disponibles. Conciliar las entregas contradictorias de `quarantined_modules` antes de reutilizarlas. Si una revisión material cambia, emitir otro snapshot y revalidar las dependencias afectadas. Una observación de otra cuenta, mundo o ciclo nunca modifica el corte.

En modo informativo, recuperar la referencia del catálogo de DIPLOMAT en el diario sin adjuntar sus datos al corte. Solo en modo de planificación autorizado, incluir al submódulo en las entregas del snapshot y registrar `alliance_drive` como salida.

Los asesores comunican propuestas y dependencias a ORQUESTRADOR. ARBITRAJE selecciona con el presupuesto observado. EXECUTOR recibe la decisión, el snapshot, el modo operativo y las acciones autorizadas. Verifica la sesión, concilia intenciones anteriores, guarda la reserva y confirma cada orden elegible. Pasa el recibo y la observación a SEGUIMIENTO. ORQUESTRADOR revalida lo que queda del turno. El registro de entregas permite retomar cálculos y lecturas. El estado central y los recibos siguen siendo la autoridad para cualquier orden o reserva.
