import assert from 'node:assert/strict';
import test from 'node:test';
import { executionDashboard } from '../lib/icariam/execution-dashboard.ts';

const now = '2026-12-03T22:52:00+01:00';
const at = (time) => '2026-12-03T' + time + ':00+01:00';
const entry = (record_id, body, data = {}) => ({
  record_id, kind: 'report', account_id: 'test-atlas', revision: 1, updated_at: now,
  data: { content: JSON.stringify(body), ...data },
});
const build = (entries, clock = now) => executionDashboard(entries, new Map([['marmoria-id', 'Marmoria']]), Date.parse(clock));

test('a calendar occurrence never counts as a verified opening or execution', () => {
  const config = entry('ops-config-v1', { account_preferences: { turn_schedule: {
    schedule_status: 'verified', next_run_time: at('23:10'),
  } } });
  assert.equal(build([config]).scheduled.stage, 'scheduled');
  const model = build([config], at('23:20'));
  assert.equal(model.scheduled.stage, 'unrecorded');
  assert.equal(model.scheduled.openedAt, undefined);
  assert.equal(model.scheduled.verifiedOrders, 0);
});

test('a historic night projection reports access blocked even when a scheduler ran', () => {
  const blocked = entry('ops-cycle-night', { id: 'night', data: {
    status: 'failed',
    errors: ['La programación omitió la apertura del lobby.'],
    output_ids: { projections: ['some-projection'] },
  } }, { status: 'in_progress' });
  const { turns: [turn] } = build([blocked]);
  assert.equal(turn.stage, 'access_blocked');
  assert.equal(turn.verifiedOrders, 0);
  assert.equal(turn.openedAt, undefined);
});

test('a verification-only turn cannot claim a completed work from an earlier turn', () => {
  const cycle = entry('ops-cycle-morning', {
    cycle_id: 'morning', start_at: at('09:20'), closed_at: at('09:28'), orders_sent: 0,
    output_ids: { receipts: ['ops-receipt-old-residence'] },
  });
  const receipt = entry('ops-receipt-old-residence', {
    status: 'issued', executed_this_turn: false,
    completion: { status: 'confirmed', reconciled_at: at('18:09'), source: 'Noticias de la ciudad' },
  }, { status: 'done' });
  const { turns: [turn] } = build([cycle, receipt]);
  assert.equal(turn.stage, 'closed_without_orders');
  assert.equal(turn.verifiedOrders, 0);
  assert.equal(turn.orders.length, 0);
});

test('legacy completion wins and a movement is counted once despite two references', () => {
  const cycle = entry('ops-cycle-evening', {
    cycle_id: 'evening', scheduled_occurrence: at('20:55'), observed_live_close: at('21:08'),
    orders: [
      { entry_id: 'ops-receipt-architect', action: { id: 'architect', building: 'Oficina del Arquitecto', level: 6 } },
      { entry_id: 'transporte-123', proof: { movement_id: '123', at: at('21:06'), observed: 'En carga' } },
    ],
    output_ids: { receipts: ['ops-receipt-architect', 'transporte-123'] },
  });
  const architect = entry('ops-receipt-architect', {
    cycle_id: 'evening', status: 'issued', phase: 'queued',
    completion: { status: 'confirmed', reconciled_at: at('22:40'), source: 'Noticias de la ciudad' },
  }, { status: 'done' });
  const transport = entry('transporte-123', {
    cycle_id: 'evening', status: 'confirmed', action: { type: 'transport_goods', cargo: { wood: 4000 } },
    proof: { movement_id: '123', at: at('21:06'), observed: 'En carga' },
    follow_up: { observed: 'Descarga y regreso en Flota', reconciled_at: at('22:40'), ships_returned: 8 },
  }, { status: 'done' });
  const { turns: [turn] } = build([cycle, architect, transport]);
  assert.equal(turn.stage, 'executed');
  assert.equal(turn.openedAt, undefined);
  assert.equal(turn.verifiedOrders, 2);
  assert.deepEqual(turn.orders.map((order) => order.stage), ['completed', 'returned']);
});

test('specific approval shows material cost and does not count as an executed order', () => {
  const cycle = entry('ops-cycle-check', { id: 'check', data: { execution: {
    scheduled_at: at('21:45'), opened_at: at('21:47'), access: { status: 'verified', checked_at: at('21:48') },
    order_reviews: [{
      action_id: 'optic', title: 'Proconnesio · Óptico 36', state: 'awaiting_specific_authorization',
      reason: 'Hace falta visto bueno para este gasto', claims: { 'city:demo:wood': 39865, 'city:demo:marble': 30182 },
    }],
  } } });
  const { turns: [turn], approvals } = build([cycle]);
  assert.equal(turn.stage, 'open');
  assert.equal(turn.openedAt, at('21:47'));
  assert.equal(turn.verifiedOrders, 0);
  assert.equal(approvals[0].stage, 'approval');
  assert.deepEqual(approvals[0].cost, [['city:demo:wood', 39865], ['city:demo:marble', 30182]]);
});

test('new receipts show a delivery as complete with a separate pending fleet return', () => {
  const cycle = entry('ops-cycle-check', { id: 'check', data: {
    output_ids: { receipts: ['ops-receipt-transport'] },
    execution: { opened_at: at('20:00'), closed_at: at('20:12'), access: { status: 'verified' } },
  } });
  const receipt = entry('ops-receipt-transport', { kind: 'receipt', data: {
    cycle_id: 'check', action_id: 'shipment', idempotency_key: 'stable-shipment', status: 'confirmed', milestones: {
      loading: { observed_at: at('20:10'), evidence_ref: 'fleet-reading' },
      delivered: { observed_at: at('21:30'), evidence_ref: 'city-news' },
    },
  } });
  const { turns: [turn] } = build([cycle, receipt]);
  assert.equal(turn.verifiedOrders, 1);
  assert.equal(turn.orders[0].stage, 'delivered');
  assert.match(turn.orders[0].detail, /Retorno de mercantes pendiente/);
});
