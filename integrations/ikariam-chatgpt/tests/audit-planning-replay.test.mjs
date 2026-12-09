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

test('Atlas: los recibos y la cola comprobada sobreviven a un corte incompatible, sin contar doble una carga ni certificar una ETA', async () => {
  const db = store();
  const account_id = 'atlas-regression-test';
  const base = Date.now();
  const t = (minutes) => new Date(base + minutes * 60000).toISOString();
  const call = (name, args = {}) => runTool(name, { account_id, ...args }, 'audit-test-owner', db);
  const save = (kind, entry_id, content, status = 'in_progress', expected_revision = 0) => call('save_entry', {
    kind, entry_id, expected_revision, data: { title: entry_id, status, content: JSON.stringify(content), observed_at: t(-4) },
  });
  const putLoad = (movement, destination, amount, ships, arrival, source = 'donor', extra = {}) => {
    const verified_loading = { movement_id: movement, observed_at: t(-12), arrival_estimate: t(arrival), return_estimate: t(60) };
    return {
      origin_city_id: source, destination_city_id: destination, cargo: { wood: amount }, merchant_ships: ships,
      last_verified_milestone: 'verified_loading', milestones: { verified_loading }, proof: verified_loading, ...extra,
    };
  };
  try {
    await call('save_account', { data: { alias: 'Atlas de prueba', world: 'Atlas' } });
    for (const [id, name] of [['donor','Donante Uno'],['second-donor','Bosquedal'],['novaria','Novaria'],['marmoria','Marmoria']]) {
      await call('save_city', { city_id: id, observed_at: t(-20), data: { name,
        buildings: id === 'marmoria' ? { oficina_arquitecto: 34, carpinteria: 12 } : undefined,
      } });
    }
    await save('note', 'ops-state-v1', { snapshot_id: 'atlas-old' });
    await save('note', 'ops-planificacion-evidencia-v1', {
      schema_version: '1.0.0', account_id, world: 'Atlas', snapshot_id: 'atlas-old', observed_at: t(-30),
      revisions: { 'note:ops-state-v1': 1 },
    });
    await save('note', 'ops-state-v1', { snapshot_id: 'atlas-old', last_cycle_id: 'cycle-synthetic-001' }, 'in_progress', 1);
    await save('plan', 'marmoria-reductores-35', {
      project_id: 'marmoria-reductores-35', city_id: 'marmoria', target_levels: { oficina_arquitecto: 35, carpinteria: 35 },
      observed_levels: { oficina_arquitecto: 34, carpinteria: 12 }, latest_verified_at: t(-5),
      queue: { last_verified: { active: 33, waiting: [34] } },
      latest_verified_queue: [
        { building_key: 'oficina_arquitecto', position: 11, level: 35, phase: 'active', ends_estimated: t(90) },
        ...[13,14,15].map(level => ({ building_key: 'carpinteria', position: 16, level, phase: 'queued', cost: { wood: 400 } })),
      ],
      queue_slots: { occupied: 4, total: 6 },
    });
    await save('report', 'ops-receipt-donor-novaria', putLoad('90000001', 'novaria', 37000, 74, 30));
    await save('report', 'ops-receipt-second-donor-novaria', putLoad('90000002', 'novaria', 35000, 70, 30, 'second-donor'));
    await save('report', 'ops-receipt-donor-marmoria', putLoad('90000003', 'marmoria', 2000, 4, -2));
    await save('report', 'transporte-90000001', {
      action: { type: 'transport_goods', city_id: 'donor', destination_city_id: 'novaria', cargo: { wood: 37000 } },
      proof: { at: t(-12), eta: t(30), movement_id: '90000001' },
    });
    await save('report', 'ops-receipt-older-returned', {
      origin: 'donor', destination: 'novaria', movement_id: '90000004', cargo: { wood: 37000 }, stage: 'returned',
      milestones: { loading: { observed_at: t(-90) }, delivery: { occurred_local: t(-40), observed_at: t(-32) }, fleet_return: { observed_at: t(-32) } },
    });
    await save('report', 'ops-receipt-cancelled', putLoad('90000005', 'novaria', 72500, 145, 10, 'donor', {
      last_verified_milestone: 'cancelled',
      milestones: { loading: { observed_at: t(-75) }, cancelled: { observed_at: t(-45) } },
      movement_id: '90000005',
    }));
    await save('report', 'ops-receipt-foreign', putLoad('90000006', 'novaria', 500, 1, 45, 'donor', { world: 'Not Atlas' }));
    const plan = await call('get_operational_plan');
    assert.equal(plan.evidenceQuality.issues[0].reason, 'state_mismatch');
    const queue = plan.milestones.slice(0, 4);
    assert.deepEqual(queue.map(x=>[x.level,x.phase,x.status]), [
      [35,'active','queued'],[13,'queued','queued'],[14,'queued','queued'],[15,'queued','queued'],
    ]);
    assert.ok(queue.slice(1).every(x=>x.startAt == null && x.finishAt == null));
    assert.ok(!plan.actions.some(x=>queue.some(m=>m.id===x.milestoneId) && ['build','ship'].includes(x.kind)));
    assert.equal(plan.verifiedTransports.length, 3);
    const novaria = plan.verifiedTransports.filter(x=>x.destinationId==='novaria');
    assert.equal(novaria.reduce((sum,x)=>sum+x.cargo.wood,0),72000);
    assert.equal(plan.verifiedTransports.reduce((sum,x)=>sum+x.ships,0),148);
    const marmoria = plan.verifiedTransports.find(x=>x.destinationId==='marmoria');
    assert.ok(marmoria.needsReconciliation);
    assert.equal(marmoria.deliveredAt,null);
    assert.equal(marmoria.returnedAt,null);

    const closed = { stage: 'delivered_and_merchants_released', movement_id: '90000003', observed_at: t(-1), time: t(-2) };
    await save('report', 'ops-receipt-donor-marmoria', putLoad('90000003', 'marmoria', 2000, 4, -2, 'donor', { latest_milestone: closed }), 'done', 1);
    const after = await call('get_operational_plan');
    assert.ok(!after.verifiedTransports.some(x=>x.id==='90000003'));
    assert.equal(after.verifiedTransports.length, 2);
  } finally { db.close(); }
});

