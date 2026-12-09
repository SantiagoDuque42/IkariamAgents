# Modelo de proyección

Integrar los cambios entre hitos fechados. Por tramo, sumar `tasa_neta_por_hora × horas` y aplicar los límites conocidos. Conservar precisión durante el cálculo. Usar la precisión visible al comparar una lectura redondeada. Registrar excedente por saturación, demanda que superó el saldo y primera llegada a un límite cuando el dato sea calculable.

| Variable | Serie y hechos de entrada |
| --- | --- |
| Materiales | `city:<id>:wood`, `wine`, `marble`, `crystal`, `sulfur`. Usar `stocks.<recurso>`, su fecha, `net_per_hour.<recurso>` y capacidad efectiva si consta. |
| Oro y puntos | Una serie de cuenta para oro y otra para investigación cuando consten sus saldos y tasas netas. |
| Población | Usar población y tasa efectiva por ciudad. Aplicar límites observados. Marcar los efectos condicionados por cambios de taberna, corrupción o satisfacción. |
| Flota | Una serie por tipo de barco en la cuenta. Incluir salida, ocupación y retorno con sus plazos y evidencia. |
| Colas | Una serie de huecos por ciudad y tipo. Modelar inicio y fin. Aplicar un coste en el instante en que se cobra según evidencia, y los efectos del edificio desde su finalización cuando sean conocidos. |

Para materiales, `maximum` es la capacidad total efectiva registrada del material. La salida `free_capacity` es el hueco previsto para ese instante, `max(0, maximum − stock)`. Queda en `null` cuando falta el límite o el saldo. Para entregar el margen utilizable a SHIPPER, descontar también los compromisos de recepción que falten en los eventos aplicados. Comparar las lecturas pasivas de capacidad con `maximum`, además de contrastar el stock, antes de reanclar esos campos.

Para una serie movida solo por eventos, usar tasa cero cuando se conozca ese comportamiento. Para una tasa de producción ausente, omitirla. No aplicar retroactivamente una tasa medida después del saldo. Conservar una tasa previa si su vigencia cubre el tramo. Expresar una tasa nueva como evento cuando se conozca la hora efectiva. Usar la fecha de cada saldo y cada tasa, y marcar las lecturas que excedan la ventana de frescura del plan. Una proyección histórica puede mostrar sus supuestos, con esa antigüedad visible.

Usar IDs estables por evento y efecto, por ejemplo `<movimiento>:cargo:origen:wine` y `<movimiento>:arrival:destino:wine`. Debitar el origen en el instante observado en que el saldo cambia y no volver a hacerlo si el ancla ya lo refleja. Proyectar el abono de la carga en destino en su ETA y el retorno de los barcos por separado. Cada ETA es una hipótesis hasta la nueva lectura. Si hay efectos simultáneos sobre una serie, consolidarlos en un evento según el orden conocido. Si se desconoce ese orden y altera el resultado, señalar el dato como incierto.

## Cálculo local

```bash
python3 scripts/simulator.py project entrada.json
python3 scripts/simulator.py compare contraste.json
```

La entrada de `project` incluye `account_id`, `world`, `snapshot_id`, `as_of`, `series` y opcionalmente `events`. Una serie incluye `key`, `unit`, `observed_at`, `stock` y opcionalmente `net_per_hour`, `minimum` y `maximum`. Un evento incluye `id`, `key`, `at` y uno o más efectos `delta`, `net_per_hour`, `minimum` o `maximum`. Usar fechas ISO con zona. El stock observado ya cubre eventos hasta su fecha. El cálculo aplica los posteriores que caen dentro del horizonte.

```json
{
  "account_id": "demo-account",
  "world": "demo-world",
  "snapshot_id": "demo-0200",
  "as_of": "2026-12-01T04:00:00+01:00",
  "series": [{
    "key": "city:demo-vinaria:wine",
    "unit": "wine",
    "observed_at": "2026-12-01T02:00:00+01:00",
    "stock": 2000,
    "net_per_hour": 1400
  }]
}
```

En el ejemplo, la salida a las 04:00 es de 4.800 unidades si se mantiene la tasa y no hay salidas ni un límite inferior a esa cifra.

Para `compare`, enviar `account_id`, `world`, el resultado anterior en `projection` y `observations`. Cada observación contiene `key`, `unit`, `observed_at`, `stock` y opcionalmente `absolute_tolerance`. La tolerancia corresponde a la precisión de la fuente y por defecto es cero. El resultado incluye `delta`, `absolute_error` y `relative_error` cuando se pueden calcular. Si la hora o unidad no coincide, el campo queda pendiente de una comparación válida. Conservar la fecha, la fuente y el ID del lote junto al resultado. Los dos comandos devuelven `schema_version` y fechas normalizadas a UTC.

Sin ejecutor local, usar `calculate(operation=projection)` para cada tramo con tasa conocida. Aplicar después el evento y los límites conocidos y llevar la trazabilidad de cada ID. Si faltan insumos, mantener la serie incompleta y continuar las demás.

## Evidencia y registro

Guardar una previsión con su hora de emisión, revisiones del snapshot, entrada reproducible, fuentes por campo y eventos, cobertura y resultado. En un contraste guardar el ID de esa previsión, los IDs de captura y resultados por campo. Una revisión parcial puede cubrir varias ciudades en distintos instantes. Agrupar las comparaciones de hora común sin cambiar las fechas originales. Para una nueva proyección usar el snapshot actualizado y recuperar solo eventos aún pertinentes.
