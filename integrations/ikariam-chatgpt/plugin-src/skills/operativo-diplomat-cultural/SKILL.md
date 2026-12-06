---
name: operativo-diplomat-cultural
description: "Submódulo de DIPLOMAT para museos. Forma un boceto por distancia, filtra por actividad probable, prepara ofertas culturales y concilia envíos y aceptaciones."
---

# Tratados culturales

Aplicar el [procedimiento](references/procedimiento.md) ante una petición de candidatos, huecos de museo, preparación de ofertas o revisión de tratados culturales. DIPLOMAT mantiene la titularidad de las comunicaciones y los acuerdos.

1. Resolver cuenta y mundo. Leer el [seguimiento cultural de DIPLOMAT](../operativo-diplomat/references/cuadro-diplomacia.md), las coordenadas e identidades de WORLDLORD, el estado diplomático y las observaciones de los museos. Consultar solo el ámbito necesario para la petición.
2. Ejecutar `node scripts/tratados-culturales.mjs ranking entrada.json` con los datos normalizados. Formar el boceto de mayor a menor distancia, aplicar la criba de actividad y conservar el orden de distancia entre los activos probables. Presentar la evidencia, incluidos los descartes y casos de actividad sin acreditar. Aplicar las mismas reglas cuando el ejecutor local esté indisponible.
3. Ante una petición de preparación, resolver la ciudad exacta de cada candidato seleccionado, comprobar cupo y tratar cada destinatario como un borrador separado. Usar `borrador` para generar pasos y la acción cultural. Una consulta de candidatos se devuelve como observación. Enviar una propuesta por DIPLOMAT a ORQUESTRADOR solo cuando el objetivo vigente incluya conseguir tratados.
4. En un turno operativo, comprobar el [envío por turnos](references/procedimiento.md#envío-por-turnos) con el interruptor de Acuerdo comercial. Con ON, presentar a ORQUESTRADOR hasta diez destinatarios autorizados en el orden de la selección y dentro del cupo comprobado. Calcular el cupo a partir de la suma de niveles de todos los museos menos los acuerdos vigentes y las solicitudes salientes pendientes. ORQUESTRADOR pondera el lote frente al resto de acciones del turno. Con OFF, conciliar las ofertas pendientes.
5. EXECUTOR valida la decisión y el visto bueno que abarca cada destinatario y texto. Sigue el recorrido visible de Ver mundo a Enviar con el modo autorizado. Contar las reservas del mismo ciclo antes de pulsar Enviar. Actualizar el seguimiento con el recibo de una salida comprobada. Si la salida es incierta, conciliar el mismo intento antes de repetir.
6. Conciliar las respuestas con evidencia del museo. Un mensaje entrante puede quedar en `Respuesta por preparar` hasta que DIPLOMAT revise el destinatario, la solicitud y el cupo. Usar `Aceptado` únicamente tras verificar el tratado en el museo.

Conservar la configuración de criba por cuenta y mundo en `ops-module-diplomat-cultural-v1`. Reutilizar el registro central de EXECUTOR y las filas de seguimiento. Aplicar [Debugger y Learner](../operativo-orquestador/references/upgraders.md) con ámbito de este submódulo y su [perfil de aprendizaje](../learning-engine/references/profiles.json). Evaluar la señal de actividad frente a las respuestas observadas y conservar evidencia para ajustar la criba.

Aplica el [motor de aprendizaje](../learning-engine/SKILL.md) a los casos de este módulo.
