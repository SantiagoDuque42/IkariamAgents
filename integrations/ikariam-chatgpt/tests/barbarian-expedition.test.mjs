import test from 'node:test';
import assert from 'node:assert/strict';
import catalogue from '../data/combat-units.json' with { type: 'json' };
import {
  barbarianCargoWeight, barbarianFleet, barbarianVillage, barbarianVillages, rebuildingEnds,
  simulateBarbarianExpedition, suggestBarbarianArmy,
} from '../lib/icariam/barbarian-expedition.mjs';

test('El catálogo cubre los 50 niveles con botín, muralla y tropas simulables', () => {
  const ids = new Set(catalogue.land.filter((unit) => unit.faction === 'barbarian').map((unit) => unit.id));
  assert.deepEqual(barbarianVillages.map((row) => row.level), Array.from({ length: 50 }, (_, i) => i + 1));
  for (const village of barbarianVillages) {
    assert.ok(village.rebuildMinutes > 0);
    assert.equal(Object.keys(village.loot).length, 5);
    assert.ok(Object.keys(village.army).every((id) => ids.has(id)));
  }
  assert.equal(barbarianVillage(1).rebuildMinutes, 30);
  assert.equal(barbarianVillage(10).wallLevel, 1);
  assert.equal(barbarianVillage(39).rebuildMinutes, 108);
  assert.equal(barbarianVillage(40).rebuildMinutes, 150);
  assert.equal(barbarianVillage(50).rebuildMinutes, 600);
});

test('Las victorias previas del nivel 50 amplían la guarnición sin cambiar el botín', () => {
  const first = barbarianVillage(50);
  const repeated = barbarianVillage(50, 2);
  assert.equal(first.army['barbarian-knifeman'], 2540);
  assert.equal(repeated.army['barbarian-knifeman'], 3556);
  assert.equal(repeated.army['barbarian-war-walker'], 840);
  assert.equal(repeated.wallLevel, first.wallLevel);
  assert.deepEqual(repeated.loot, first.loot);
  assert.equal(barbarianVillage(49, 3), barbarianVillage(49));
});

test('El tiempo de reconstrucción usa el fin observado o la hora del nivel que cayó', () => {
  const victoryAt = Date.parse('2026-11-27T09:00:00+01:00');
  const now = victoryAt + 5 * 60_000;
  const estimated = rebuildingEnds({ victoryAt, defeatedLevel: 20, now, observedEnd: NaN });
  assert.deepEqual(estimated, { at: victoryAt + 70 * 60_000, observed: false });
  const at = victoryAt + 43 * 60_000;
  assert.deepEqual(rebuildingEnds({ observedEnd: at, victoryAt, defeatedLevel: 20, now }), { at, observed: true });
  assert.equal(rebuildingEnds({ observedEnd: NaN, victoryAt: now + 60_000, defeatedLevel: 20, now }), null);
  assert.equal(rebuildingEnds({ observedEnd: NaN, victoryAt: NaN, defeatedLevel: 20, now }), null);
});

test('Los mercantes de la misma isla solo llevan el botín y los de otra isla añaden el peso de tropas', () => {
  const loot = Object.values(barbarianVillage(20).loot).reduce((sum, count) => sum + count, 0);
  assert.equal(loot, 21801);
  const troops = barbarianCargoWeight({ hoplite: 100, swordsman: 60, mortar: 12, cook: 10 });
  assert.equal(troops, 1240);
  assert.deepEqual(barbarianFleet({ loot, troopWeight: 0, capacity: 500, available: 44 }),
    { lootShips: 44, required: 44, deficit: 0, lootInOneTrip: loot });
  assert.deepEqual(barbarianFleet({ loot, troopWeight: troops, capacity: 500, available: 44 }),
    { lootShips: 44, required: 47, deficit: 3, lootInOneTrip: 20760 });
  assert.equal(barbarianFleet({ loot: 2500, troopWeight: 0, capacity: 500, available: 5 }).required, 5);
  assert.equal(barbarianFleet({ loot, troopWeight: troops, capacity: 580, available: null }).required, 40);
  assert.equal(barbarianFleet({ loot, troopWeight: troops, capacity: 500, available: null }).deficit, null);
  assert.equal(barbarianFleet({ loot, troopWeight: null, capacity: 500, available: 50 }).required, null);
});

test('El preparador sugiere refuerzos por nivel sin retirar unidades aportadas', () => {
  const units = catalogue.land;
  const attacker = { army: { hoplite: 1, swordsman: 2 } };
  const village = barbarianVillage(20);
  const result = simulateBarbarianExpedition({ village, attacker, units });
  assert.equal(result.wins, 0);
  const proposed = suggestBarbarianArmy({ village, attacker, units, profile: 'catapults' });
  assert.ok(proposed);
  assert.equal(proposed.result.wins, 3);
  assert.equal(proposed.result.complete, true);
  assert.equal(proposed.army.swordsman, 60);
  assert.equal(proposed.additions.swordsman, 58);
  assert.equal(proposed.additions.hoplite, proposed.army.hoplite - 1);
  assert.ok(proposed.additions.catapult > 0);
  const easy = suggestBarbarianArmy({ village: barbarianVillage(1), attacker: { army: {} }, units, profile: 'rams' });
  assert.ok(easy);
  assert.ok(easy.army.hoplite < proposed.army.hoplite);
});

test('La expedición conserva el parte de ronda y marca escenarios con unidades omitidas', () => {
  const village = barbarianVillage(1);
  const attacker = { army: { hoplite: 2 } };
  const result = simulateBarbarianExpedition({ village, attacker, units: catalogue.land, includeSlots: true });
  assert.equal(result.wins, 3);
  assert.ok(result.report.rounds[0].slots[0].some(({ unitId }) => unitId === 'hoplite'));
  const incomplete = simulateBarbarianExpedition({ village, attacker, units: catalogue.land.filter((unit) => unit.id !== 'barbarian-scout') });
  assert.equal(incomplete.complete, false);
});
