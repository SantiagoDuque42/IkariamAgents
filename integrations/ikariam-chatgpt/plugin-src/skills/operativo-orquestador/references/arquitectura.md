# Arquitectura de módulos operativos

ORQUESTRADOR coordina SPY, DIPLOMAT, GENERAL, INVESTIGATOR, SHIPPER, WORLDLORD y MAYOR como [áreas independientes](dominios.md). Cada módulo conserva sus propios [Debugger y Learner](upgraders.md).

Versión del contrato: 1.0.0. Familia incorporada el 24/11/2026. El registro ejecutable de capacidades está en modulos.json.

## Flujo y responsabilidades

```mermaid
flowchart TD
    O["Orquestación"] --> C["Recolección"]
    C --> S["Estado común"]
    S --> D["Deliberación por dominio"]
    S --> P["Plan operativo"]
    P --> D
    S --> M["SIMULADOR"]
    M --> P
    M -->|"Previsión si hay datos"| D
    D --> A["Arbitraje"]
    A -->|"ORQUESTRADOR entrega la decisión autorizada"| E["EXECUTOR"]
    E --> R["Seguimiento"]
    R --> S
    R --> O
```

ORQUESTRADOR coordina el ciclo. Los recolectores aportan observaciones y el normalizador conserva hechos y antigüedad. Los asesores calculan alternativas. ORQUESTRADOR elige un conjunto viable con arbitraje y entrega la decisión a EXECUTOR dentro del alcance autorizado. EXECUTOR reserva y despacha las órdenes elegibles por la interfaz interactiva. SEGUIMIENTO concilia las evidencias y las incorpora al siguiente corte.

| Módulo | Entrada | Salida | Efectos admitidos |
| --- | --- | --- | --- |
| operativo-orquestador | Petición, configuración y último ciclo | cycle | Diario y configuración |
| operativo-recoleccion | Fuentes identificadas | observation_batch | Lectura |
| operativo-estado | observation_batch, revisiones y reservas | snapshot | Observaciones consolidadas |
| SIMULADOR (`operativo-simulador`) | snapshot, series observadas, eventos y horizonte | previsión, cobertura y contraste al recibir observaciones | Cálculo y diario de previsiones |
| Plan operativo (`operativo-planificacion`) | snapshot, proyectos activos, previsión y alternativas | Hitos, faltantes y acciones de 24 h, 7 d y 30 d | Cálculo y referencia en el diario |
| operativo-deliberacion | snapshot, objetivo y previsión disponible | proposal por dominio | Cálculos y alternativas |
| operativo-arbitraje | snapshot y propuestas | decision | Selección de acciones por prioridad |
| EXECUTOR (`operativo-ejecucion`) | snapshot, decision arbitrada, estado y alcance autorizado | Siguiente orden lista, bloqueos y receipt | Reserva, despacho por la interfaz de Work y verificación con evidencia del juego |
| operativo-seguimiento | receipt y nueva evidencia | cycle, nuevos lotes | Conciliación y liberación de compromisos |

Las dependencias del registro describen el orden de una iteración y forman un grafo sin ciclos. La realimentación de seguimiento abre la siguiente iteración; no es una dependencia circular de carga.

## Plano común de datos

El [registro de entregas](coordinacion.md) comparte los IDs del corte y valida las revisiones de cada resultado. Si falla una etapa, conservan vigencia sus salidas parciales válidas y las de etapas independientes. SIMULADOR devuelve una salida opcional y no es una dependencia obligatoria de deliberación.

Usar sobres con schema_version, kind, id, account_id, world, created_at, producer y data. Separar las siguientes identidades:

- Cuenta: identidad estable de la ficha autenticada, no solo alias.
- Mundo: código canónico, por ejemplo s74-es, tomado del registro.
- Entidad: account, city:<id> o entidad externa identificada.
- Observación: campo, valor, unidad, fecha, calidad y fuente.
- Acción: ID estable, clave de idempotencia y snapshot de origen.
- Ciclo: una ejecución lógica con salidas por etapa y errores parciales.

Las lecturas conservan origen por campo. El inventario es observado; una proyección se guarda como cálculo; un envío se conserva como tránsito. La calidad uncertain impide comprometer su presupuesto. Campos no presentes no equivalen a cero.

Cada snapshot incluye las revisiones de las entidades que lo sustentan. Una actualización material invalida decisiones dependientes. No mezclar cortes de varias cuentas para suplir datos ausentes.

## Presupuestos y reservas

Expresar el consumo de cada acción en claims, con claves compartidas por todos los dominios:

| Clave orientativa | Unidad |
| --- | --- |
| city:<id>:wood, wine, marble, crystal, sulfur | Unidades de material |
| account:gold | Oro |
| account:merchant-ships | Barcos disponibles |
| account:freighters | Cargueros disponibles |
| city:<id>:citizens | Ciudadanos reasignables |
| city:<id>:construction-slot | Huecos de construcción utilizables |

Cada budget conserva observed_quantity, reserved_quantity, floor_quantity, observed_at y source_ref. Disponible = observado − reservado − mínimo. Los mínimos son parámetros del plan, no una mecánica inventada del juego.

No crear un presupuesto para un saldo desconocido. Los recursos futuros permanecen condicionados. Una acción presupuestada exige costes conocidos. Consumir de forma conservadora el mismo presupuesto durante todo el ciclo; la reutilización de una cola o barco requiere un corte nuevo. La extensión futura de reservas por intervalos deberá considerar salida, carga, llegada y retorno.

Una propuesta queda disponible para revisión. Al preparar la entrega de una orden autorizada, EXECUTOR guarda sus `claims` y su intención en el mismo cambio del estado central con comparación de revisión. Cada despacho se prepara de forma secuencial desde ORQUESTRADOR. Después de cada acción, EXECUTOR verifica el cambio y el coordinador revalida el resto del turno.

## Adaptadores

| Adaptador | Estado actual | Función |
| --- | --- | --- |
| account-records | available | Leer fichas, ciudades, planes e historial |
| supplied-evidence | available | Interpretar archivos y capturas accesibles |
| atlas-map | available | Leer la copia fechada del mapa disponible |
| shared-drive | planned | Leer archivos del grupo cuando exista acceso comprobado |
| work-browser-evidence | available | Leer la pestaña seleccionada cuando Work tenga acceso en esa sesión |
| authorized-game | conditional | Despachar y conciliar por la interfaz de Work si se verifica la sesión interactiva y la autorización |
| manual-game | available | Entregar instrucciones cuando lo solicite el usuario y conciliar con evidencia |

Un adaptador declara discover_capabilities, collect o preflight/dispatch/reconcile, errores recuperables, versión de contrato y efectos. Cada operación devuelve cuenta, mundo, fecha, correlación y resultado. Nunca transportar credenciales en el sobre ni en save_entry.

El comprobador local valida contratos y presupuestos; la etapa de estado verifica que las cifras y sus fuentes pertenecen a la cuenta correcta. Un JSON formalmente válido no demuestra la veracidad de sus datos. Una dependencia ordenada hace viable el plan, pero solo queda lista para despacho después de confirmar sus precondiciones.

Para `dispatch` usar `action_id` y la clave de idempotencia. Una entrega previa o un resultado incierto requiere `reconcile` antes de un nuevo intento. El [protocolo de EXECUTOR](../../operativo-ejecucion/references/entrega-y-confirmacion.md) define el despacho y la conciliación. La confirmación del acceso se comprueba en cada sesión, independientemente de que el turno sea interactivo o programado.

## Estados y eventos

El ciclo puede estar collected, normalized, deliberated, arbitrated, awaiting_execution, reconciled, partial, blocked o failed. No es una máquina que avanza por temporizador: cada transición requiere una salida válida de la etapa o evidencia.

Los eventos lógicos son observation.received, snapshot.ready, proposal.ready, decision.selected, action.issued, action.confirmed, action.failed y cycle.reconciled. Por ahora se representan en el diario y las salidas del ciclo; no existe un bus de eventos residente ni un trabajador autónomo.

Errores por módulo: source_unavailable, incomplete_data, stale_data, world_mismatch, revision_conflict, budget_conflict, dependency_blocked, unsupported_capability y outcome_unknown. Conservar los resultados independientes y pausar solo lo que dependa del error.

## Objetivos y extensión

Usar un horizonte inicial de 12 horas, revisión orientativa a las 6 horas y objetivos configurables. El crecimiento rápido es el objetivo inicial de proyecto; los mínimos operativos y los acuerdos confirmados siguen siendo restricciones. Cambiar el objetivo no modifica datos ni supone una orden de atacar.

Para añadir un módulo:

1. Elegir responsabilidad e ID estable.
2. Añadir su carpeta con SKILL.md y descriptor en modulos.json.
3. Declarar versiones, dependencias, entradas, salidas, herramientas y efectos.
4. Reutilizar el estado común; evitar un inventario privado por asesor.
5. Añadir ejemplos y pruebas del contrato y del fallo parcial.
6. Habilitar únicamente las capacidades implementadas y verificadas.

Los contratos 1.x permiten extensiones opcionales documentadas. Los consumidores estrictos deben actualizar el esquema menor antes de recibir nuevos campos. Cambios semánticos de unidades, identidad o estados requieren una versión mayor y migración explícita.

El núcleo local valida contratos, grafo de módulos, coherencia temporal, orden de dependencias y presupuesto agregado. La deliberación se realiza al invocar los módulos en ChatGPT. El turno programado invoca el mismo flujo operativo y comprueba su capacidad de interacción en el entorno que lo ejecuta.

## Aprendizaje transversal

Cada módulo conserva un perfil de investigación, evidencias, caducidades y métricas en `learning-engine`. ORQUESTRADOR comparte una cola acotada y la invalidación por dependencias. El núcleo local valida afirmaciones; `save_entry` conserva los registros con control de revisión. Los casos antiguos de preguntas siguen compatibles. El ciclo se activa al trabajar con nuevos datos; no hay un proceso residente ni un programador implícito.
