# Operación de SPY

## Cola de «Potenciales farmeos»

Leer la fuente enlazada en `candidate_source` de `ops-module-spy-v1`. Usar el ID
de la hoja y el nombre confirmado en sus metadatos. Al revisar la cola, obtener
los valores sin formato desde A1 e incluir todos los tramos con datos. Guardar
fecha del censo, fecha del ranking y fila de origen. Son datos del censo.
Usar la columna «Qué comprobar» como contexto para deliberar y conservar
«Revisar» de «Seguimiento» como revisión diplomática pendiente.

`spy.py import` recibe `{"spy_state": ..., "feed": {"source": ..., "values": [...]}}`.
En `source` indicar `spreadsheet_id`, `sheet_id` y `time_zone` de Google Sheets.
Actualizar `state.targets` con el resultado y guardar la revisión. Mantener
los candidatos retirados por la hoja como históricos. Si falla la lectura,
seguir con la revisión guardada e informar la fecha de sus datos.

Para cada candidato activo, confirmar con WORLDLORD o con evidencia del juego
la identidad actual del jugador, la ciudad y su afiliación. Guardar
`city_id`, `target_source_ref` y `target_observed_at` tras confirmarlos. Los
nombres y las coordenadas sirven para localizar la ficha, y el ID verificado
vincula el candidato con los informes. Reunir los candidatos cuya identidad
verificada coincida, conservando las filas originales; dos «Marmoria» en islas
distintas siguen siendo dos ciudades. Guardar estado y motivo al descartar.
Revisar los candidatos activos por prioridad de la hoja.

## Consulta, evidencia y misión

SPY recibe un objetivo del ciclo y la decisión concreta que necesita el dato.
Para farmeo, ordenar primero un criterio que pueda descartar el objetivo.
Usar umbrales que indique GENERAL u ORQUESTRADOR. Tras un informe, retomar
solo la siguiente comprobación cuya respuesta siga siendo necesaria. Ante
un ataque entrante, GENERAL comunica el ID del evento, la hora estimada de
impacto y qué respuesta cambiaría con ese dato. Continuar el análisis de
ataque con la evidencia disponible mientras haya una misión pendiente. Las
incursiones piratas siguen el tratamiento de GENERAL.

El archivo de entrada de `spy.py plan` contiene `snapshot`, `spy_state`,
`objective`, `requests` y `mission_options`. Se usa la revisión de SPY y la
de DIPLOMAT en `snapshot.data.revisions`. Si la nota diplomática guarda el
nombre de un mundo y el corte usa su código, comprobar nombre y código en
la misma ficha autenticada. Pasar el nombre a `diplomacy.project(..., world_label=...)`
y conservar el código canónico en el corte. Un ejemplo de petición:

```json
{
  "id": "consulta-de-general",
  "target": {"city_id": "101", "player_alias": "Ejemplo", "island": "18:30"},
  "target_observed_at": "2026-11-27T16:00:00+01:00",
  "target_source_ref": "captura de ejemplo",
  "mode": "incoming_attack",
  "need_by": "2026-11-27T17:00:00+01:00",
  "checks": [
    {"fact": "guarnicion", "decision_if_known": "Comparar las dos opciones de refuerzo"}
  ]
}
```

- Cada comprobación lleva `fact`, con `max_age_minutes` opcional. Para
  descartar al verificar un valor, añadir `exclude_if` con operación
  `eq`, `lt`, `lte`, `gt` o `gte` y `value` en la misma unidad.
  Conservar el mismo ID de petición mientras corresponda a la misma incógnita.
- Cada opción observada lleva `city_id`, `fact`, `mission`, `origin_city_id`,
  `spies`, `gold`, `cost_source_ref` y `observed_at`. Incluir
  `displayed_risk` cuando se lea. `report_eta` es la hora a la que se estima
  disponer del informe, incluyendo el tiempo de despliegue si procede.
  Para una decisión con límite, debe ser anterior a ese límite.
- Cada informe lleva `id`, `city_id`, `player_id` o `player_alias`,
  `observed_at`, `source_ref` y `facts`. Un cero explícito es un hecho.
  Registrar como desconocido un campo sin observación. Mantener el informe
  original y sus revisiones. Si dos informes vigentes del mismo momento
  discrepan, la comprobación sigue pendiente.
- Una misión lleva `id`, `city_id`, el propietario, `fact`, `mission`,
  `status` y `report_eta` si consta. Al preparar el corte, incluir las
  intenciones equivalentes de EXECUTOR (`manual_pending` y `dispatch_pending`)
  y las misiones `issued`, `in_progress` u `outcome_unknown` hasta conciliarlas.
  Si la misma ciudad y dato
  ya tienen una solicitud en curso, asociar la nueva consulta a la existente.
- Ante `diplomacy_review` o `diplomacy_blocked`, pasar los resultados y las
  referencias de regla a DIPLOMAT y conservar las consultas independientes.
  Para una comprobación pendiente marcada en la hoja, incorporar el resultado
  de la revisión a la ficha antes de enviar esa petición a arbitraje. Usar
  `diplomacy_review_pending` para trasladar al plan esa condición vigente.
- Entregar a GENERAL las evidencias, sus fechas y las incógnitas relevantes.
  Enviar el sobre `proposal` a ORQUESTRADOR. EXECUTOR aplica el control de
  identidad, revisión diplomática y hora límite cuando corresponda. Un
  cambio vuelve a ORQUESTRADOR. Una entrega incierta pasa a seguimiento.

## Reservas y aprendizaje

MAYOR aporta nivel de escondite y conteos visibles. Guardar en `state.hideouts`
el `city_id`, `spies_at_home`, `spies_observed_at`, `assigned_defense` si
consta, y señales fechadas `hostile_activity`, `hostile_observed_at`,
`exposed_resources`, `exposure_observed_at` cuando estén observadas. El
nivel del edificio y los espías son lecturas distintas.

`spy.py defense` recibe `spy_state` y el límite `max_age_minutes` del corte.
El cálculo propone conservar los espías en casa ante indicios recientes
y verificados de espionaje. Si se observan recursos expuestos, propone
conservar al menos la mitad redondeada al alza, con el mínimo defensivo ya
registrado cuando sea mayor. En los demás casos se propone el mínimo
conocido. Es un criterio inicial de planificación. ORQUESTRADOR acepta o
ajusta la cifra y la incorpora como `floor_quantity` de `city:<id>:spies`
antes de congelar el presupuesto. Los espías comprometidos van en
`reserved_quantity`; usar `account:gold` para el oro.

Conciliar cada intento con su ID. Guardar `status: resolved`,
`result_source_ref`, `outcome` (éxito o fallo, usando `success` y `failure`),
`detected` observado, `gold_spent` y horas reales `started_at` y
`finished_at` cuando consten. Al recibir la valoración de GENERAL u
ORQUESTRADOR, guardar la referencia de la decisión y `plan_effect`
(`confirmed`, `changed`, `discarded` o `no_effect`). Un efecto pendiente
queda desconocido. `spy.py metrics` usa los intentos conciliados y muestra
cuántos tenían cada dato, tanto en éxitos como en fallos. Para el coste y
tiempo por informe útil usa el esfuerzo de todos los intentos medidos
cuando la serie es completa. Para guardar historiales largos, conservar
un índice en SPY y notas enlazadas con la revisión y alcance de cuenta.

Desde la carpeta de SPY:

```sh
python3 scripts/spy.py import entrada-cola.json
python3 scripts/spy.py defense entrada-reserva.json --now 2026-11-27T16:00:00+01:00
python3 scripts/spy.py plan entrada-plan.json --now 2026-11-27T16:00:00+01:00
python3 scripts/spy.py metrics entrada-metricas.json
```
