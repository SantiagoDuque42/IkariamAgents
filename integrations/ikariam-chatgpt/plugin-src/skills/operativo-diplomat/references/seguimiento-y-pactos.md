# Seguimiento diplomático

## Solicitudes culturales

Leer `config.cultural_tracker` de la nota `ops-module-diplomat-v1`. Cuando el conector de Drive esté disponible, abrir el documento allí indicado y verificar pestaña, cabeceras y fila por jugador exacto. Resolver homónimos por mundo, ficha del jugador y datos de WORLDLORD. Si falta acceso, usar los hilos privados disponibles e indicar que falta consultar la hoja.

- En **Tratados culturales**, conservar candidatos, puntuación, actividad y fuente. Actualizar solo **Contacto** (K), **Último contacto**, **Próxima revisión** y **Evidencia de aceptación** (O–Q) en la fila identificada, según los hechos nuevos. Usar fechas de la hoja en Europe/Madrid para Atlas.
- **Pendiente de contactar** identifica candidatos. **Borrador listo** indica que hay texto para revisar. **Envío por conciliar** requiere comprobar el historial de enviados. **Solicitud enviada** requiere constancia del envío. **Respuesta por preparar** indica que hay una respuesta pendiente de redactar. Usar **Aceptado** al verificar el acuerdo cultural en el museo. **Rechazado** requiere un rechazo observado y **Cerrado** documenta el cierre decidido por el usuario.
- En **Evidencia de aceptación**, escribir solo una referencia compartible como «Museo, 27/11/2026». Conservar capturas, textos, términos privados y notas en la cuenta. **Pendientes** se calcula a partir de los estados y fechas de la primera pestaña. **Plantillas** contiene textos para el equipo.
- Evitar recontactar en la misma conversación por el mismo propósito. Si hubo un fallo de escritura, releer y conciliar antes de actualizar; confirmar cada cambio en su fuente. Una corrección de la hoja compartida puede aportar un dato a revisar. Registrar la evidencia privadamente antes de confirmar el pacto o publicar efectos operativos.

## Registro privado de Atlas y otros mundos

Guardar en `ops-module-diplomat-v1` de la cuenta autenticada con `get_account` y `save_entry(kind="note")`. Leer y usar `expected_revision` del registro recién leído. Inicializar con revisión cero solo cuando se confirme su ausencia. Ante conflicto, fundir únicamente los registros afectados por ID estable y volver a comprobar la escritura. Mantener históricos en sus revisiones o en referencias privadas si el conjunto activo alcanza el límite de la nota. Conservar toda regla vigente y toda revisión pendiente.

El contenido es JSON. La nota tiene `schema_version` igual a `1.0.0`, `module_id` igual a `operativo-diplomat`, `account_id`, `world`, `config` y tres listas `agreements`, `directives` y `threads`. Usar IDs distintos para pactos, instrucciones e hilos. Conservar las fechas ISO 8601 con zona.

| Registro | Campos y estados |
| --- | --- |
| Pacto o compromiso | `id`, `type` (por ejemplo `cultural`, `non_aggression`, `garrison`, `trade` o `island_coordination`), `counterparty`, `scope`, `starts_at`, `ends_at`, `terms`, `evidence` y `rules`. Estados `proposed`, `confirmed`, `expired`, `revoked`. |
| Instrucción del usuario | `id`, `counterparty`, `scope`, `starts_at`, `ends_at`, `terms`, `evidence` y `rules`. Estados `proposed`, `active`, `expired`, `revoked`. Guardar la autorización o indicación literal con referencia de origen. |
| Hilo privado | `id`, `counterparty`, `channel`, `purpose`, `state` y `evidence`, con contenido o referencia privada. Añadir `last_contact_at`, `next_review_at` y `next_action` al disponer de ellos. Estados `contact_due`, `draft`, `ready`, `reconcile`, `sent`, `answer_due`, `resolved`, `rejected` o `closed`. |

El pacto requiere evidencia de aceptación por las partes para pasar a `confirmed`. La instrucción requiere evidencia de lo que indicó el usuario para pasar a `active`. En `evidence` guardar `kind`, `reference` y `observed_at`. Para pactos, usar `game`, `accepted_reply` o `user_confirmation` según la evidencia. Para instrucciones, usar `user_instruction`. Si la aceptación o el alcance siguen sin aclarar, mantener el estado pendiente y registrar la siguiente acción. Usar `ends_at: null` solo si consta vigencia indefinida o hasta revocación. Los tratados culturales verificados quedan en el registro con `rules: []`.

## Vista de pendientes y plantillas

Al pedir «DIPLOMAT, pendientes», combinar los seguimientos privados abiertos con los culturales de la hoja cuando sea accesible. Vincular el hilo privado y su fila cultural por identidad y propósito verificados y mostrar una sola entrada. Usar la acción más reciente comprobada y conservar sus fuentes. Mostrar responsable si se conoce, estado, siguiente acción y fecha. Priorizar los compromisos con plazo, las respuestas por preparar, los envíos por conciliar y los demás seguimientos, por fecha dentro de cada grupo. Después aparecen los borradores y los candidatos sin contacto. Para pactos e instrucciones, `follow_up` puede guardar `action`, `due_at` y `done`.

Cuando haya un entorno local, usar `python3 ../operativo-orquestador/scripts/diplomacy.py pending estado-diplomat.json` desde la carpeta de DIPLOMAT para ordenar el registro privado. El comando lee el JSON de la nota sin modificarlo. Aplicar el mismo orden desde el chat si el entorno local no está disponible.

Para redactar, usar [las plantillas](plantillas.json). Sustituir los campos entre llaves con los datos del caso. Tomar alias y alianza de la configuración verificada y aclarar si la hora indica salida, llegada o plazo. Las plantillas son borradores hasta que se confirme un envío concreto.
