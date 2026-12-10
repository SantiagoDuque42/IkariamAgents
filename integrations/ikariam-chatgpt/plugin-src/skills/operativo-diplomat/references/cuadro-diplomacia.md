# Diplomacia en Planificación

La pestaña consulta los registros privados de la cuenta y el censo de WORLDLORD. Los acuerdos y el seguimiento de contactos siguen en `ops-module-diplomat-v1`. Las fichas del museo y la Embajada se leen de las ciudades registradas por MAYOR. Las observaciones del menú de la Embajada se guardan mediante su [lector](embajada.md).

## Aliados

Al actualizar el censo, WORLDLORD comprueba el mundo, el alias de la cuenta y el tag que figura en la misma clasificación que sus compañeros. Usar el nombre de la alianza y su tag observado. Mantener el ID de jugador cuando conste y conservar la fecha de cada puntuación. Clasificar por puntos totales y dejar pendientes los que carezcan de observación.

Guardar el último corte en `ops-diplomat-roster-v1` con `save_entry`, `kind: "note"` y la revisión vigente. Mantener `account_id`, `world`, `name`, `tag`, `observed_at`, `source_url` y la lista `members`. Cada miembro contiene `alias`, `alliance_tag`, `points` y, cuando se conozcan, `player_id`, `rank` y `observed_at`. Registrar la cobertura de la consulta. Conservar el último censo acreditado si una fuente queda temporalmente inaccesible.

## Alianzas por cercanía

Tomar las islas de cada alianza de las fichas observadas por WORLDLORD y contrastar el tag con la afiliación del censo individual del mismo mundo cuando el alias coincida de forma inequívoca. Incluir las ciudades propias acreditadas por MAYOR en el territorio desde el que se calcula la distancia.

Para cada alianza mostrar el par de islas más próximo, su distancia euclidiana en casillas, las islas compartidas y los recuentos observados. Resolver empates por el número de islas compartidas y el tag. Las alianzas pendientes de ubicar siguen al final. Los puntos representan la suma de las puntuaciones de sus miembros en el censo individual fechado. El censo de Atlas del cuartel se genera con `data/build-alliance-atlas.py` a partir de las capturas guardadas por WORLDLORD.

Cruzar los pactos vigentes y los contactos documentados de DIPLOMAT mediante el tag explícito de la contraparte. Para cada acuerdo, guardar el tag observado en `counterparty.alliance_tag` cuando conste y conservar su alcance. Identificar los acuerdos o comunicaciones de ámbito de alianza con el alcance `alliance_tag` o `alliance_id`. Los contactos con jugadores se muestran con el nombre del jugador. La proximidad es evidencia geográfica.

## Tratados y museos

Al revisar la hoja configurada en `config.cultural_tracker`, cargar las filas útiles de la pestaña verificada. Guardar la lectura en `ops-diplomat-cultural-v1` con su revisión, `account_id`, `world`, `modified_at`, `source_url` y la lista `contacts`. Cada fila puede conservar `alias`, `alliance_tag`, `points`, `points_date`, `order`, `row`, `status`, `last_contact_at`, `next_review_at` y `acceptance_reference`.

El seguimiento de la hoja conserva candidatos, solicitudes enviadas y respuestas. Para declarar vigente un tratado cultural, verificar la aceptación en el museo y guardar el acuerdo con tipo `cultural` y su evidencia en `ops-module-diplomat-v1.agreements`. El comprobante y los términos privados se conservan en la cuenta.

## Relaciones y contratos

La vista de relaciones muestra pactos vigentes y contactos abiertos con constancia de contacto. Usar el registro privado de DIPLOMAT para incorporar permisos de guarnición (`garrison`), guarnición de alianza (`alliance_garrison`), acuerdos comerciales (`trade`), paz entre alianzas (`peace`), no agresión (`non_aggression`), coordinación insular (`island_coordination`) y apoyo militar (`military_support`). Conservar contraparte, alcance, fechas, estado, términos y evidencia según el alcance real de cada pacto.

Las confirmaciones y envíos siguen el procedimiento habitual de DIPLOMAT y EXECUTOR. La actualización del cuartel refleja las observaciones guardadas con sus fechas.
