import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSpyOverview } from '../outputs/service-test.mjs';

test('Espionaje conserva candidatos homónimos, fechas de observación y cantidades explícitas', () => {
  const first = '2026-11-25T18:00:00Z';
  const later = '2026-12-03T22:00:00Z';
  const account = { record_id: 'atlas-test' };
  const cities = [
    { record_id: 'own-a', data: {
      name: 'Sulfuria', buildings: { escondite: 25 }, _field_observed_at: { 'buildings.escondite': later },
    } },
    { record_id: 'own-b', data: { name: 'Marmoria', buildings: { escondite: 1 } } },
    { record_id: 'own-c', data: { name: 'Colonia' } },
  ];
  const state = {
    targets: [
      { id: 'target-1', player_alias: 'Jugador', city_name: 'Marmoria', island: '40:60', priority: 2, status: 'resolve_identity', diplomacy_review: true },
      { id: 'target-2', player_alias: 'Jugador', city_name: 'Marmoria', island: '41:60', priority: 1, city_id: '200', target_observed_at: first,
        target_source_ref: 'Ficha de WORLDLORD', diplomacy_review: true, diplomacy_review_pending: false },
      { id: 'target-3', player_alias: 'Antiguo', city_name: 'Otra', island: '42:60', source_present: false },
    ],
    hideouts: [{ city_id: 'own-a', level: 24, level_observed_at: first, spies_at_home: 0, spies_observed_at: first }],
    missions: [{ id: 'mission-1', city_id: '200', player_alias: 'Jugador', mission: 'guarnicion', status: 'issued', displayed_risk: 0.5 }],
    reports: [{ id: 'report-1', city_id: '200', player_alias: 'Jugador', observed_at: later, facts: { guarnicion: 0, barcos: null } }],
  };
  const data = { account, cities, entries: [{
    kind: 'note', record_id: 'ops-module-spy-v1', account_id: account.record_id, updated_at: later,
    data: { content: JSON.stringify({ state, candidate_source: { url: 'https://docs.google.com/example', last_imported_at: first } }) },
  }] };
  const spy = buildSpyOverview(data);

  assert.deepEqual(spy.targets.map((target) => target.id), ['target-2', 'target-1', 'target-3']);
  assert.deepEqual(spy.targets[0].coordinates, { x: 41, y: 60 });
  assert.equal(spy.targets[0].verifiedIdentity, true);
  assert.equal(spy.targets[0].diplomacyReview, false);
  assert.equal(spy.targets[1].verifiedIdentity, false);
  assert.equal(spy.targets[1].diplomacyReview, true);
  assert.equal(spy.targets[2].archived, true);
  assert.equal(spy.missions[0].inProgress, true);
  assert.equal(spy.missions[0].risk, 0.5);
  assert.deepEqual(spy.reports[0].facts, [['guarnicion', 0]]);
  assert.equal(spy.hideouts[0].level, 25);
  assert.equal(spy.hideouts[0].atHome, 0);
  assert.equal(spy.hideouts[0].countAt, first);
  assert.equal(spy.hideouts[1].level, 1);
  assert.equal(spy.hideouts[1].atHome, null);
  assert.equal(spy.hideouts[2].level, null);
  assert.equal(spy.source.importedAt, first);
  assert.equal(buildSpyOverview({ ...data, account: { record_id: 'other' } }).targets.length, 0);
});
