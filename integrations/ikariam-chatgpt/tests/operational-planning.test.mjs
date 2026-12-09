import assert from 'node:assert/strict';
import test from 'node:test';
import { MATERIALS, planOperations, planPremiumIntake } from '../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';

const start = Date.parse('2026-12-04T15:00:00Z');
const at = (hours) => new Date(start + hours * 3_600_000).toISOString();
const line = (cityId, stock, options) => ({
  cityId, material: 'wood', stock, observedAt: at(0), validUntil: at(720),
  capacity: 10000, floor: 100, rate: 0, ...options,
});
const work = (id, cost, options = {}) => ({
  id, cityId: 'novaria', cityName: 'Novaria', projectId: 'residencia', projectTitle: 'Residencia',
  title: id, sequence: 0, after: [], priority: 1,
  quote: { cost: { wood: cost }, durationSeconds: 4 * 3600, quality: 'verified', source: 'cotizacion-de-prueba' },
  ...options,
});
const route = (id, originId, arrives, returns) => ({
  id, originId, destinationId: 'novaria', departAt: at(1), portReleaseAt: at(1.25),
  arriveAt: at(arrives), returnAt: at(returns), cargo: { wood: 500 }, ships: 1,
  source: 'ruta-de-prueba',
});
const cut = {
  asOf: at(0), nextTurnAt: at(1), queueFreeAt: { novaria: at(4) },
  milestones: [work('gobernador-9', 1000)], series: [line('novaria', 100), line('a', 600), line('b', 600)],
  events: [], routes: [route('a-novaria', 'a', 2, 4), route('b-novaria', 'b', 3, 5)],
  fleet: { observedAt: at(0), validUntil: at(24), free: 2, total: 2 },
};

test('Planifica una residencia con dos orígenes, protege sus reservas y calcula los tres horizontes', () => {
  const plan = planOperations(cut);
  const goal = plan.milestones[0];
  assert.equal(goal.status, 'planned');
  assert.equal(goal.startAt, at(4));
  assert.equal(goal.finishAt, at(8));
  assert.deepEqual(goal.ships, ['a-novaria', 'b-novaria']);
  assert.deepEqual(plan.actions.filter((row) => row.kind === 'ship').map((row) => row.originId), ['a', 'b']);
  assert.deepEqual(plan.horizons.map(({ hours, finishIds }) => [hours, finishIds]), [
    [24, ['gobernador-9']], [168, ['gobernador-9']], [720, ['gobernador-9']],
  ]);
});

test('Dos cargas simultáneas comparten la flota y dejan el déficit residual tras la primera', () => {
  const plan = planOperations({ ...cut, fleet: { ...cut.fleet, free: 1 } });
  assert.equal(plan.milestones[0].status, 'supply_pending');
  assert.equal(plan.milestones[0].finishAt, null);
  assert.equal(plan.actions.filter(({ kind }) => kind === 'ship').length, 1);
  assert.deepEqual(plan.actions.find(({ kind }) => kind === 'fund').missing, { wood: 500 });
});

test('Un presupuesto compartido conserva las obras posteriores y cada entrega se descuenta una sola vez', () => {
  const arrival = { id: 'mov-1:in', at: at(2), cityId: 'novaria', delta: { wood: 1000 } };
  const plan = planOperations({
    ...cut,
    milestones: [work('gobernador-9', 1000), work('gobernador-10', 1000, { after: ['gobernador-9'], sequence: 1 })],
    events: [arrival, arrival], routes: [],
  });
  assert.equal(plan.milestones[0].finishAt, at(8));
  assert.deepEqual(plan.milestones[1].budget.missing, { wood: 1000 });
  assert.equal(plan.milestones[1].finishAt, null);
  const protectedDonor = planOperations({ ...cut, events: [{ id: 'obra-a', at: at(3), cityId: 'a', delta: { wood: -500 } }] });
  assert.deepEqual(protectedDonor.milestones[0].ships, ['b-novaria']);
});

test('Una obra ya en cola sigue el inicio previo y evita un segundo alta o un doble débito', () => {
  const queued = work('gobernador-9', 1000, { phase: 'queued', queuedStartAt: at(4), queuedFinishAt: at(8) });
  const plan = planOperations({
    ...cut, milestones: [queued],
    events: [{ id: 'charge:gobernador-9', at: at(4), cityId: 'novaria', delta: { wood: -1000 } }],
  });
  assert.equal(plan.milestones[0].status, 'queued');
  assert.equal(plan.milestones[0].startAt, at(4));
  assert.deepEqual(plan.actions.map(({ kind }) => kind), ['ship', 'ship', 'verify']);
});

test('El plan operativo limita los depósitos en cola y deja planificar el Almacén y las ampliaciones', () => {
  const extra = work('deposito-extra', 100, { building: 'Depósito 5', level: 1 });
  const warehouse = work('almacen-nuevo', 100, { building: 'Almacén', level: 1 });
  const queued = work('deposito-en-curso', 100, {
    building: 'Depósito 4', level: 1, phase: 'active', queuedFinishAt: at(4),
  });
  const upgrade = work('deposito-ampliar', 100, { building: 'Depósito 1', level: 6, sequence: 1 });
  const model = {
    ...cut, milestones: [queued, extra, warehouse, upgrade], series: [line('novaria', 4000)],
    storage: { buildingsByCity: { novaria: { deposito_1: 5, deposito_2: 6, deposito_3: 6 } } },
  };
  const plan = planOperations(model);
  assert.equal(plan.milestones.find((item) => item.id === extra.id).status, 'storage_limit');
  assert.equal(plan.milestones.find((item) => item.id === upgrade.id).status, 'planned');
  assert.deepEqual(plan.actions.filter(({ kind }) => kind === 'build').map((action) => action.milestoneId), [warehouse.id, upgrade.id]);

  const exception = planOperations({ ...model, storage: { ...model.storage, manualExceptions: { novaria: 5 } } });
  assert.equal(exception.milestones.find((item) => item.id === extra.id).status, 'planned');
  const missing = planOperations({ ...model, storage: undefined });
  assert.equal(missing.milestones.find((item) => item.id === extra.id).status, 'storage_pending');
});

test('El acopio se ciñe a la meta, protege la reserva de Comercio y cuenta las recepciones una vez', () => {
  const capacity = Object.fromEntries(MATERIALS.map((resource) => [resource, 1000]));
  const series = [
    ...MATERIALS.map((material) => line('novaria', material === 'wood' ? 150 : 100, { material, capacity: 1000 })),
    line('origen-a', 600), line('origen-b', 500, { material: 'marble' }),
    line('origen-sin-corte', 1000, { validUntil: at(-1) }),
  ];
  const data = {
    cityId: 'novaria', at: at(0), targetFraction: 0.8, capacity, series,
    tradeReserve: { 'origen-a': { wood: 200 } },
    events: [
      { id: 'm-1', cityId: 'novaria', at: at(2), delta: { wood: 150 } },
      { id: 'm-1', cityId: 'novaria', at: at(2), delta: { wood: 150 } },
      { id: 'm-2', cityId: 'novaria', at: at(2), delta: { wood: -10 } },
      { id: 'obra-1', cityId: 'origen-a', at: at(1), delta: { wood: -100 } },
    ],
  };
  const intake = planPremiumIntake(data);
  assert.equal(intake.target, 800);
  assert.equal(intake.gathered, 40);
  assert.equal(intake.inbound, 150);
  assert.equal(intake.missing, 610);
  assert.deepEqual(intake.candidates, [
    { originId: 'origen-b', material: 'marble', amount: 400 },
    { originId: 'origen-a', material: 'wood', amount: 200 },
  ]);
  assert.deepEqual(planPremiumIntake({ ...data, series: series.filter((row) => row.material !== 'wine') }).candidates, []);
});

test('La producción proyectada por SIMULADOR usa su vigencia y las fechas del plan se mueven entre horizontes', () => {
  const model = { ...cut, queueFreeAt: { novaria: at(0) }, routes: [],
    series: [line('novaria', 100, { rate: 10 })] };
  const plan = planOperations(model);
  assert.equal(plan.milestones[0].startAt, at(100));
  assert.equal(plan.milestones[0].finishAt, at(104));
  assert.deepEqual(plan.horizons.map(({ finishIds }) => finishIds.length), [0, 1, 1]);
  const expired = planOperations({ ...model, series: [line('novaria', 100, { rate: 10, validUntil: at(10) })] });
  assert.equal(expired.milestones[0].finishAt, null);
});

test('La fecha objetivo de una obra fija un plazo para su predecesora', () => {
  const plan = planOperations({
    ...cut,
    milestones: [work('gobernador-9', 1000), work('gobernador-10', 1000, { after: ['gobernador-9'], dueAt: at(23) })],
  });
  assert.equal(plan.milestones[0].latestFinishAt, at(19));
  assert.equal(plan.actions.find((action) => action.kind === 'build').latestAt, at(15));
});
