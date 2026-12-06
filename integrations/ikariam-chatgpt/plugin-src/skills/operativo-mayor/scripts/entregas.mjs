import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const destinations = {
  observation_batch: ['estado', 'simulador'],
  daily_tasks: ['estado', 'simulador'],
  city_news: ['estado', 'simulador', 'drive'],
};

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  }
  return value;
}

function hash(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function timestamp(value) {
  return typeof value === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/u.test(value) ? Date.parse(value) : NaN;
}

export function abrirEntrega({ batch, references, previous }) {
  const { id: batchId, account_id: accountId, world, kind, data } = batch;
  if (![batchId, accountId, world].every(hasText) || !Object.hasOwn(destinations, kind) || !data
    || !Array.isArray(references) || !references.length || !references.every(hasText)) {
    throw Error('Se requiere un lote identificado con referencias a su evidencia guardada.');
  }
  const identity = { account_id: accountId, world, batch_id: batchId, batch_kind: kind };
  // Transport timestamps and report pointers can change on retry. The observed payload is immutable.
  const digest = hash({ ...identity, data });
  const id = `ops-mayor-entrega-${hash(identity).slice(0, 24)}`;
  if (previous) {
    if (previous.id !== id || previous.digest !== digest) throw Error('El lote guardado no coincide con esta entrega.');
    return previous;
  }
  return {
    schema_version: '1.0.0', kind: 'mayor_delivery', id, ...identity, digest,
    references: [...new Set(references)],
    destinations: Object.fromEntries(destinations[kind].map(name => [name, { status: 'pending' }])),
  };
}

export function reconocerEntrega(delivery, acknowledgement) {
  const { batch_id: batchId, digest, destination, checked_at: checkedAt, references } = acknowledgement;
  const slot = Object.hasOwn(delivery.destinations, destination) && delivery.destinations[destination];
  if (delivery.batch_id !== batchId || delivery.digest !== digest || !slot
    || !Number.isFinite(timestamp(checkedAt)) || !Array.isArray(references) || !references.length
    || !references.every(hasText)) throw Error('Acuse incompleto o de otro lote.');
  const checkedRefs = [...new Set(references)].sort();
  if (slot.status === 'confirmed') {
    if (JSON.stringify(slot.references) !== JSON.stringify(checkedRefs)) throw Error('El acuse confirmado ya tiene otras referencias.');
    return delivery;
  }
  return { ...delivery, destinations: { ...delivery.destinations,
    [destination]: { status: 'confirmed', checked_at: checkedAt, references: checkedRefs } } };
}

export function destinosPendientes(delivery) {
  return Object.entries(delivery.destinations).filter(([, value]) => value.status !== 'confirmed').map(([key]) => key);
}

export function ordenarLecturas({ cities, inventory = {}, visited = [], needed = [], extraBudget = 1 }) {
  if (!Number.isInteger(extraBudget) || extraBudget < 0 || extraBudget > 1) throw Error('Presupuesto de una vista adicional como máximo.');
  const own = new Set(cities.map(city => String(city.id)));
  const touched = new Set(visited.map(String));
  const required = [...new Set(needed.map(String))].filter(id => own.has(id) && !touched.has(id));
  const requiredSet = new Set(required);
  const pending = cities.filter(city => !touched.has(String(city.id)) && !requiredSet.has(String(city.id)))
    .map(city => {
      const id = String(city.id);
      const cut = inventory[id];
      const complete = cut?.last_complete ?? (cut?.status === 'complete' ? cut : null);
      const at = timestamp(complete?.observed_at);
      return { id, priority: city.priority === true, incomplete: !Number.isFinite(at), at: Number.isFinite(at) ? at : 0 };
    })
    .sort((a, b) => Number(b.incomplete) - Number(a.incomplete) || (a.incomplete ? Number(b.priority) - Number(a.priority) : 0)
      || a.at - b.at || a.id.localeCompare(b.id));
  return { required, extra: pending.slice(0, extraBudget).map(city => city.id), pending: pending.map(city => city.id) };
}

export function actualizarDiarias(previous, { observation, entry_id: entryId, simulation_entry_id: simEntryId }) {
  const observed = observation.observed_at ?? observation.observado_en;
  const reset = observation.reset_estimate ?? observation.proximo_reinicio_estimado;
  const previousObserved = previous.latest_observation?.observed_at ?? previous.latest_observation?.observado_en;
  if (!hasText(entryId) || !Number.isFinite(timestamp(observed)) || !Number.isFinite(timestamp(reset))
    || timestamp(reset) <= timestamp(observed)) throw Error('La lectura de diarias requiere fecha, ciclo y referencia verificados.');
  if (timestamp(previousObserved) > timestamp(observed)) return previous;
  if (timestamp(previousObserved) === timestamp(observed)
    && hash(previous.latest_observation) !== hash(observation)) throw Error('Dos lecturas de diarias discrepan a la misma hora.');
  const previousReset = previous.account_cycle?.expected_reset;
  const sameCycle = timestamp(previousReset) === timestamp(reset);
  const { simulation_plan_entry_id: previousSim, ...rest } = previous;
  const simRef = simEntryId ?? (sameCycle ? previousSim : undefined);
  return {
    ...rest, latest_observation: observation, latest_observation_entry_id: entryId, latest_entry_id: entryId,
    account_cycle: { observed_on: observed.slice(0, 10), expected_reset: reset, clock_precision: 'minutos' },
    ...(simRef ? { simulation_plan_entry_id: simRef } : {}),
  };
}

export function confirmarArchivo({ prepared, eventKeys, detailKeys }) {
  const eventos = new Set(eventKeys);
  const detalles = new Set(detailKeys);
  const missingEvents = prepared.filas.map(row => row[14]).filter(key => !eventos.has(key));
  const missingDetails = prepared.detalles.map(row => `${row[8]}:${row[9]}`).filter(key => !detalles.has(key));
  return { confirmed: !missingEvents.length && !missingDetails.length, missingEvents, missingDetails };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const operations = {
    abrir: abrirEntrega,
    reconocer: ({ delivery, acknowledgement }) => reconocerEntrega(delivery, acknowledgement),
    pendientes: destinosPendientes,
    cobertura: ordenarLecturas,
    diarias: ({ previous, update }) => actualizarDiarias(previous, update),
    archivo: confirmarArchivo,
  };
  const action = operations[process.argv[2]];
  if (!action) throw Error('Indica abrir, reconocer, pendientes, cobertura, diarias o archivo.');
  const input = JSON.parse(readFileSync(process.argv[3] && process.argv[3] !== '-' ? process.argv[3] : 0, 'utf8'));
  console.log(JSON.stringify(action(input), null, 2));
}
