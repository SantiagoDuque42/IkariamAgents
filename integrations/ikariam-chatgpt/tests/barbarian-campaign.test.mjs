import assert from 'node:assert/strict';
import test from 'node:test';
import { barbarianStage, draftBarbarianCampaign, evaluateBarbarianCampaign } from '../lib/icariam/barbarian-campaign.mjs';
import { barbarianVillage } from '../lib/icariam/barbarian-expedition.mjs';

const id = 'farmeo-barbaros-marmoria';
const createdAt = '2026-12-03T22:52:15+01:00';
const draft = draftBarbarianCampaign(id, 1, 50);
const base = { id, status: 'active', islandKey: '20:33', baseCityId: '6002', targetLevel: 50, allowPartial: true, createdAt, ...draft };
const observe = (level, extra = {}) => ({ level, observed_at: createdAt, ...extra });

function confirmInitialLevel(campaign) {
  return evaluateBarbarianCampaign(campaign, observe(1, { base_army: draft.stage.army }));
}

test('la activación prepara un único destacamento que supera los diez niveles con bajas acumuladas simuladas', () => {
  assert.deepEqual({ from: draft.stage.from, to: draft.stage.to, reviewAt: draft.stage.reviewAt }, { from: 1, to: 10, reviewAt: 9 });
  assert.equal(draft.stage.through, 10);
  assert.equal(draft.stage.losses, 0);
  assert.ok(draft.stage.army.mortar);
  assert.equal(draft.stage.army.swordsman, 60);
  assert.deepEqual(draft.order.units, draft.stage.army);
  assert.equal(draft.order.transfers.length, 0);
});

test('el nivel confirmado de inicio ancla diez niveles y la última ventana queda acotada a 50', () => {
  const actual = evaluateBarbarianCampaign(base, observe(5));
  assert.equal(actual.firstLevel, 5);
  assert.equal(actual.stage.to, 14);
  assert.deepEqual(barbarianStage(7, 48), { from: 47, to: 50, reviewAt: null });
  assert.deepEqual(barbarianStage(1, 50), { from: 41, to: 50, reviewAt: null });
});

test('en nivel 9 se abre un refuerzo por el déficit del tramo 11–20 y su ID se conserva al pasar de tramo', () => {
  const ready = confirmInitialLevel(base);
  assert.equal(evaluateBarbarianCampaign(ready, observe(8, { base_army: draft.stage.army })).upcoming, null);
  const next = evaluateBarbarianCampaign(ready, observe(9, { base_army: draft.stage.army }));
  assert.equal(next.upcoming.to, 20);
  assert.equal(next.order.id, `${id}-refuerzo-20`);
  assert.equal(next.order.units.mortar, next.upcoming.army.mortar - draft.stage.army.mortar);
  const moving = evaluateBarbarianCampaign(next, observe(9, {
    base_army: draft.stage.army, incoming_army: next.order.units,
  }));
  assert.equal(moving.order, null);
  assert.deepEqual(moving.incoming, next.order.units);
  const nextStage = evaluateBarbarianCampaign(next, observe(11, { base_army: draft.stage.army }));
  assert.equal(nextStage.order.id, next.order.id);
});

test('los donantes cercanos cubren solo el déficit y un traslado entre islas usa el peso de tropa', () => {
  const next = evaluateBarbarianCampaign(base, observe(1, { donors: [
    { city_id: 'remota', army: draft.stage.army, travel_seconds: 1400 },
    { city_id: 'local', army: { 'steam-giant': 10 }, sameIsland: true, travel_seconds: 400 },
  ] }));
  assert.deepEqual(next.order.remaining, {});
  assert.deepEqual(next.order.transfers.map(transfer => transfer.originCityId), ['local', 'remota']);
  assert.equal(next.order.transfers[0].estimatedShips, 0);
  assert.equal(next.order.transfers[1].troops['steam-giant'], draft.stage.army['steam-giant'] - 10);
  assert.equal(next.order.transfers[1].estimatedShips, Math.ceil(next.order.transfers[1].weight / 500));
});

test('la expedición espera por ruinas o por tropas y solo presenta candidato con evidencia completa', () => {
  const village = barbarianVillage(1);
  const observed = observe(1, { attackable: true, wall_level: 0, field_level: 4, defenders: village.army,
    loot: village.loot, base_army: draft.stage.army, warehouse_space: village.loot, available_ships: 1 });
  const ready = evaluateBarbarianCampaign(base, observed);
  assert.equal(ready.raid.status, 'candidate');
  assert.ok(!ready.raid.army.mortar);
  assert.equal(evaluateBarbarianCampaign(base, { ...observed, attackable: false }).raid.status, 'waiting_village');
  assert.equal(evaluateBarbarianCampaign(base, { ...observed, defenders: undefined }).raid.status, 'needs_checks');
  assert.equal(evaluateBarbarianCampaign(base, { ...observed, base_army: { hoplite: 5 } }).raid.status, 'waiting_reinforcements');
  const enTransito = evaluateBarbarianCampaign(base, { ...observed, base_army: {}, incoming_army: draft.stage.army });
  assert.equal(enTransito.order, null);
  assert.equal(enTransito.raid.status, 'waiting_reinforcements');
});

test('el botín parcial se propone solo donde ni la flota completa cabe, con espacio y una victoria estimada', () => {
  const village = barbarianVillage(1);
  const loot = { ...village.loot, wood: 2000 };
  const partial = observe(1, { attackable: true, wall_level: 0, defenders: village.army, base_army: draft.stage.army,
    warehouse_space: { ...village.loot, wood: 500 }, loot, available_ships: 1, fleet_total: 4 });
  assert.equal(evaluateBarbarianCampaign(base, partial).raid.status, 'partial_candidate');
  assert.equal(evaluateBarbarianCampaign(base, { ...partial, fleet_total: 5 }).raid.status, 'needs_checks');
  assert.equal(evaluateBarbarianCampaign({ ...base, allowPartial: false }, partial).raid.status, 'needs_checks');
});

test('alcanzar nivel 50 y ganar el nivel 50 son estados distintos, y una pausa impide emitir nuevas propuestas', () => {
  const started = confirmInitialLevel(base);
  const atCap = evaluateBarbarianCampaign(started, observe(50));
  assert.equal(atCap.status, 'active');
  assert.equal(atCap.stage.to, 50);
  assert.equal(atCap.upcoming, null);
  assert.equal(evaluateBarbarianCampaign(started, observe(50, { defeated_level: 50, evidence: 'informe-50' })).status, 'done');
  assert.throws(() => evaluateBarbarianCampaign({ ...started, status: 'paused' }, observe(50)), /Activa el plan/);
});
