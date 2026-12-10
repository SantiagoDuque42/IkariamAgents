# Canal operativo de DIPLOMAT

El registro `ops-module-diplomat-v1` es la fuente privada por cuenta y mundo. DIPLOMAT guarda cada pacto o instrucción con vigencia, alcance, evidencia y efectos estructurados. ORQUESTRADOR lo consulta al preparar un ciclo que afecte a una relación diplomática. Si se invoca directamente un área para planificar una acción de este tipo, el área hace la misma consulta y evaluación.

## Publicar un pacto o instrucción

1. Verificar estado, partes, vigencia y alcance según el [registro](seguimiento-y-pactos.md). Guardar el registro antes de distribuir el efecto. Un mensaje de la contraparte se registra como evidencia o solicitud. Una instrucción activa se atribuye al usuario que la dio.
2. Usar un objeto `scope` con `kind` y `value`. Valores de `kind`: `player_id`, `player_alias`, `alliance_id`, `alliance_tag`, `city_id`, `island`. Guardar IDs como cadenas. Preferir ID estable cuando se conozca. Usar `X:Y` para islas. Un compromiso que cubra varios destinos se registra con un alcance por destino y referencias comunes al pacto original.
3. Cada regla contiene `domain`, `action`, `effect` y `summary`. `avoid` excluye la acción si coincide con el alcance. `coordinate` indica una opción a planificar con costes, dependencias y autorización habitual. `inform` incorpora el contexto al resultado. `summary` describe el efecto en lenguaje del usuario. Las decisiones se basan en los campos estructurados.
4. Hacer visible la nueva revisión en el siguiente corte. En una consulta directa, usar `get_account` para leer la última nota. Si la lectura falla, o la cuenta o el mundo no coinciden, marcar ese contexto como indisponible para las acciones afectadas. Usar revisión cero solo cuando la nota esté verificada como ausente. En ausencia verificada, indicar que la cuenta todavía no tiene registro diplomático.

## Consultar y aplicar

| Destinatario | Uso | Acciones del canal |
| --- | --- | --- |
| **GENERAL** | Verificar restricciones y apoyos acordados antes de proponer o entregar operaciones contra una ciudad, jugador o alianza. Mantener los alcances explícitos de defensa, hostilidades y apoyos. | `military` → `attack`, `raid`, `blockade`, `occupation`, `military_support`, `defend` |
| **SPY** | Comprobar si el compromiso cubre misiones de espionaje para ese objetivo. | `espionage` → `spy` |
| **SHIPPER** | Usar cantidades, destino y ventana acordados para proponer entregas o intercambios con terceros. | `logistics` → `external_transport`, `trade` |
| **INVESTIGATOR** | Incorporar la ventana acordada en una coordinación de templos o maravillas en una isla. | `religion` → `island_religious_coordination` |
| **WORLDLORD** | Resolver identidades, cambios de alianza y alcance territorial con observaciones fechadas. Remitir las discrepancias a DIPLOMAT. | `world` → `resolve_counterparty`, `observe_island` |
| **MAYOR** | Aportar observaciones fechadas de ciudades e islas relacionadas con compromisos. Las observaciones pendientes de verificación vuelven a DIPLOMAT. | `city` → `observe_city`, `observe_island`; `piracy` → `piracy_raid` para acciones frente a otro jugador |
| **ORQUESTRADOR** | Coordinar compromisos de expansión y distribuir a cada módulo los efectos aplicables. | `expansion` → `coordinate_settlement` |
| **DIPLOMAT** | Aplicar las indicaciones del usuario para contactar o negociar con actores concretos. | `diplomacy` → `contact`, `negotiate` |

Para una acción diplomáticamente relevante, ESTADO proyecta la nota en `snapshot.data.entities.diplomacy` y añade `note:ops-module-diplomat-v1` a `snapshot.data.revisions`. Generar la proyección con `python3 scripts/diplomacy.py project estado-diplomat.json` desde ORQUESTRADOR si hay entorno local. También se puede construir por las mismas reglas sin script. La proyección incluye `schema_version`, `account_id`, `world`, `status` y `rules`. El estado vale `available`, `not_configured` o `unavailable`. La proyección de errores lleva `rules: []` y una causa. Cada regla publicada añade `record_id`, `scope`, `starts_at`, `ends_at`, `source_ref` y `observed_at` a los campos de regla. Incluir únicamente efectos de pactos confirmados o instrucciones activas aportados por DIPLOMAT. Mantener los mensajes originales en el registro privado.

La acción incorpora `diplomacy.kind` con su tipo de la tabla y `diplomacy.target` con hechos verificados del destinatario. Añadir `diplomacy.planned_at` si se conoce la hora prevista. Usar solo hechos actuales y exactos. Una cadena vacía en campos de alianza representa ausencia de alianza verificada. Si falta un dato, omitir su clave. Para acciones sobre varios destinos, evaluar cada destino. Resolver la identidad con WORLDLORD si una restricción podría aplicar y falta el dato que lo confirma.

El núcleo comprueba cuenta, mundo, acción, alcance y vigencia. La vigencia comienza en `starts_at` con la evidencia disponible y termina en `ends_at`, que se interpreta como extremo exclusivo. Un `avoid` coincidente bloquea esa acción. Si un `avoid` de esa clase podría aplicar y falta el dato de alcance, dejar la acción en revisión. Comunicar a ORQUESTRADOR los IDs de las reglas aplicadas y el motivo. Continuar alternativas e investigaciones independientes. Las reglas de coordinación pasan por deliberación, presupuesto y autorización del usuario.

Antes de entregar una orden, EXECUTOR relee `get_account` y compara la revisión de la nota con la decisión. Comprueba la vigencia en ese momento y la identidad y afiliación relevantes del destino. Un cambio material o un plan anterior sin el contexto requerido vuelve a ORQUESTRADOR para nuevo arbitraje. Una orden ya entregada se concilia por el cauce de seguimiento. Al confirmar un resultado, seguimiento devuelve a DIPLOMAT el recibo si afecta a un compromiso registrado.
