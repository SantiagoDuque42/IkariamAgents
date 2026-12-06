import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { runTool } from '../outputs/service-test.mjs';
import { MATERIALS, freeInvestmentResources, planOperations, planPremiumIntake } from '../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';

const stamp = Date.parse('2026-12-05T10:00:00Z');
const at = (hours) => new Date(stamp + hours * 3600000).toISOString();
const resource = (cityId, material, stock, extras = {}) => ({
  cityId, material, stock, capacity: 1000, floor: 0, rate: 0, observedAt: at(0), validUntil: at(12), ...extras,
});
const work = (extras) => ({
  id: 'architect31', cityId: 'marmoria', cityName: 'Marmoria', projectId: 'marmoria-priority', projectTitle: 'Marmoria',
  title: 'Arquitecto 31', priority: 1, sequence: 0, after: [],
  quote: { cost: { wood: 800 }, durationSeconds: 3600, quality: 'verified', source: 'test' }, ...extras,
});
const model = {
  asOf: at(0), nextTurnAt: at(1), queueFreeAt: { marmoria: at(1) },
  milestones: [work()], series: [resource('marmoria', 'wood', 1000)], events: [], routes: [],
};

test('Auditoría: obra planificada reserva 800 una sola vez para inversión y Premium', () => {
  const plan = planOperations(model);
  assert.equal(plan.milestones[0].status, 'planned');
  assert.equal(plan.commitments[0].id, 'charge:architect31');
  assert.equal(plan.commitments[0].delta.wood, -800);
  const available = freeInvestmentResources({ ...model, events: [...plan.commitments, ...plan.commitments] });
  assert.equal(available.marmoria.wood, 200);
  const queued = planOperations({ ...model, milestones: [work({
    phase: 'queued', queuedStartAt: at(1), queuedFinishAt: at(2),
  })], events: plan.commitments });
  assert.equal(queued.commitments.length, 0);
});

const premium = { cityId: 'novaria', at: at(0), targetFraction: 0.8,
  capacity: Object.fromEntries(MATERIALS.map((material) => [material, 1000])),
  series: [...MATERIALS.map((material) => resource('novaria', material, material === 'wood' ? 1000 : 0)),
    resource('donor', 'wood', 800, { floor: 100 })],
};

test('Auditoría: la recepción de Novaria usa el hueco a su llegada, no el de ahora', () => {
  const use = { id: 'charge:novaria', cityId: 'novaria', at: at(1), delta: { wood: -500 } };
  const arrival = { id: 'a', cityId: 'novaria', at: at(2), delta: { wood: 500 } };
  const ordered = planPremiumIntake({ ...premium, events: [arrival, use, arrival] });
  assert.equal(ordered.inbound, 500);
  assert.equal(ordered.missing, 0);
  const early = planPremiumIntake({ ...premium, events: [{ ...arrival, at: at(0.5) }, use] });
  assert.equal(early.inbound, 0);
  assert.equal(early.missing, 300);
  const crowded = planPremiumIntake({ ...premium, events: [use, arrival, { ...arrival, id: 'b', at: at(3) }] });
  assert.equal(crowded.inbound, 500);
  const production = planPremiumIntake({
    ...premium,
    series: premium.series.map((line) => line.cityId === 'novaria' && line.material === 'wood' ? { ...line, rate: 200 } : line),
    events: [use, arrival],
  });
  assert.equal(production.inbound, 300);
});

test('Auditoría: un turno tardío no programa la obra como puntual y conserva la diferencia de 136 segundos', () => {
  const launch = Date.parse(at(1));
  const later = new Date(launch + 136000).toISOString();
  const late = planOperations({ ...model, nextTurnAt: later, milestones: [work({ dueAt: at(2) })] });
  assert.equal(late.milestones[0].status, 'deadline_unreachable');
  assert.equal(late.milestones[0].materialDeadline, at(1));
  assert.equal(late.actions[0].at, later);
  assert.equal(late.actions[0].latestAt, at(1));
  assert.equal(late.actions[0].timing, 'late');
  assert.deepEqual(late.actions.map(({ kind }) => kind), ['inspect']);
  const queued = planOperations({ ...model, nextTurnAt: later, milestones: [work({
    phase: 'queued', queuedStartAt: at(1), queuedFinishAt: at(2),
  })] });
  assert.equal(queued.milestones[0].status, 'queued');
  assert.equal(queued.actions[0].timing, 'late');
  assert.equal(queued.actions[0].kind, 'verify');
  assert.equal(queued.commitments.length, 0);
});

test('Auditoría: un regreso real habilita Novaria antes de Marmoria sin pisar reservas ni confundir llegada y regreso', () => {
  const route = (id, depart, arrive, returns) => ({
    id, originId: 'donor', destinationId: 'novaria', departAt: at(depart), portReleaseAt: at(depart + 0.1),
    arriveAt: at(arrive), returnAt: at(returns), cargo: { wood: 300 }, ships: 1, source: 'observación SHIPPER',
  });
  const early = route('first', 1, 2, 4);
  const overlapping = route('overlap', 2.5, 3, 5);
  const later = route('later', 4, 5, 7);
  const spent = { id: 'charge:warehouse', cityId: 'novaria', at: at(1.5), delta: { wood: -500 } };
  const donorCharge = { id: 'charge:donor', cityId: 'donor', at: at(2), delta: { wood: -200 } };
  const data = { ...premium, events: [spent, donorCharge],
    routes: [later, overlapping, early], tradeReserve: { donor: { wood: 200 } },
    fleet: { observedAt: at(0), validUntil: at(12), free: 0, total: 1, returns: [{ at: at(1), ships: 1 }] } };
  const justified = planPremiumIntake(data);
  assert.deepEqual(justified.routeCandidates.map(({ id, departAt, arriveAt, returnAt }) => [id, departAt, arriveAt, returnAt]),
    [['first', at(1), at(2), at(4)]]);
  assert.equal(freeInvestmentResources({ asOf: at(0), series: data.series,
    events: [...data.events, ...justified.routeCommitments], tradeReserve: data.tradeReserve }).donor.wood, 0);
  const onlyReturnLater = planPremiumIntake({ ...data, fleet: { ...data.fleet, returns: [{ at: at(3), ships: 1 }] } });
  assert.deepEqual(onlyReturnLater.routeCandidates.map(({ id }) => id), ['later']);
  const fullAtArrival = planPremiumIntake({ ...data, events: [{ ...spent, at: at(5.5) }, donorCharge], routes: [early] });
  assert.deepEqual(fullAtArrival.routeCandidates, []);
});

function store() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(new URL('../drizzle/0000_daily_ink.sql', import.meta.url), 'utf8'));
  const prepare = (query, values = []) => ({
    bind: (...args) => prepare(query, args),
    first: () => sql.prepare(query).get(...values) ?? null,
    all: () => ({ results: sql.prepare(query).all(...values) }),
    run: () => ({ meta: { changes: Number(sql.prepare(query).run(...values).changes) } }),
  });
  return { prepare, batch: async (statements) => statements.map((statement) => statement.run()), close: () => sql.close() };
}

test('Auditoría: transición de una revisión de ciudad mantiene evidencia independiente y explica los descartes', async () => {
  const db = store();
  const account_id = 'atlas-audit-test';
  const recent = new Date(Date.now() - 600000).toISOString();
  const until = new Date(Date.now() + 3600000).toISOString();
  const call = (name, args = {}) => runTool(name, { account_id, ...args }, 'audit-test-owner', db);
  const note = (entry_id, content) => call('save_entry', { kind: 'note', entry_id, expected_revision: 0,
    data: { title: entry_id, content: JSON.stringify(content) } });
  try {
    await call('save_account', { data: { alias: 'Atlas de prueba', world: 'Atlas' } });
    const first = await call('save_city', { city_id: 'a', observed_at: recent, data: { name: 'A' } });
    const second = await call('save_city', { city_id: 'b', observed_at: recent, data: { name: 'B' } });
    const state = await note('ops-state-v1', { snapshot_id: 'cut-a' });
    await note('ops-planificacion-evidencia-v1', {
      schema_version: '1.0.0', account_id, world: 'Atlas', snapshot_id: 'cut-a', observed_at: recent,
      revisions: { 'note:ops-state-v1': state.revision, 'city:a': first.revision, 'city:b': second.revision },
      series: ['a', 'b'].map((city) => resource(city, 'wood', 500, { observedAt: recent, validUntil: until })),
    });
    const initially = await call('get_operational_plan');
    assert.equal(initially.evidenceQuality.status, 'usable');
    await call('save_city', { city_id: 'a', observed_at: recent, expected_revision: first.revision, data: { name: 'A+' } });
    const partial = await call('get_operational_plan');
    assert.equal(partial.evidenceQuality.status, 'partial');
    assert.ok(partial.revisions.evidence > 0);
    assert.deepEqual(partial.evidenceQuality.issues, [{
      field: 'series:a:wood', source: 'ops-planificacion-evidencia-v1',
      observedAt: recent, validUntil: until, reason: 'city_revision_unverified:a',
    }]);
  } finally { db.close(); }
});
