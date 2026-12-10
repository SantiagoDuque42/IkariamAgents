import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { battlefield, garrisonLimit, simulateCombat } from '../lib/icariam/combat.mjs';

const { land, naval } = JSON.parse(readFileSync(new URL('../data/combat-units.json', import.meta.url)));

test('field brackets and garrison use town, harbor and wall levels', () => {
  assert.deepEqual([1,5,10,17,25].map((n) => battlefield('land', n).tier), [1,2,3,4,5]);
  assert.deepEqual([0,8,15,22,29].map((n) => battlefield('naval', n).tier), [1,2,3,4,5]);
  assert.deepEqual(battlefield('naval',29).lanes.front, { slots: 7, capacity: 25 });
  assert.equal(garrisonLimit('land', 25, 15), 2250);
  assert.equal(garrisonLimit('naval', 20), 625);
});

test('large garrison moves to the open field while support is excluded', () => {
  const input = { mode:'land', units:land, fieldLevel:1, wallLevel:1, maxRounds:1 };
  const deployed = simulateCombat({ ...input, sides:[
    {army:{hoplite:500}}, {army:{hoplite:300,cook:1000}},
  ]});
  assert.equal(deployed.rounds[0].openField, false);
  assert.equal(deployed.rounds[0].sides[1].formations.wall.muralla, 3);
  const open = simulateCombat({ ...input, sides:[
    {army:{hoplite:500}}, {army:{hoplite:351,cook:1000}},
  ]});
  assert.equal(open.rounds[0].openField, true);
  assert.equal(open.rounds[0].wallRemaining, 0);
  assert.equal(open.rounds[0].fieldTier, 5);
});

test('wall-only defender loses after a single breach, while other sections survive', () => {
  const units = [...land.filter((u) => u.id === 'hoplite'), {
    id:'siege-example', name:'Artillería de prueba', role:'artillery',
    size:5, damage:1000, armor:0, hp:100, accuracy:1, ammo:3,
  }];
  const result = simulateCombat({ mode:'land', units, fieldLevel:1, wallLevel:1,
    wallStats:{hp:501,armor:0,damage:0}, includeSlots:true,
    sides:[{army:{hoplite:1,'siege-example':1}}, {army:{}}] });
  assert.equal(result.winner, 'attack');
  assert.equal(result.rounds.length, 1);
  const [round] = result.rounds;
  assert.ok(round.wallRemaining > 0 && round.wallRemaining < 3);
  const walls = round.slots[1];
  assert.deepEqual(walls.map(({ role, position, unitId, deployed }) => ({ role, position, unitId, deployed })), [
    { role:'wall', position:0, unitId:'muralla', deployed:1 },
    { role:'wall', position:1, unitId:'muralla', deployed:1 },
    { role:'wall', position:2, unitId:'muralla', deployed:1 },
  ]);
  assert.equal(walls.reduce((count, slot) => count + slot.remaining, 0), round.wallRemaining);
  assert.equal(walls.reduce((count, slot) => count + slot.losses, 0), 3 - round.wallRemaining);
  assert.deepEqual(round.sides[1].losses, {});
});

test('identical seed yields reproducible rounds and naval equipment is per type', () => {
  const sides = [
    { army:{steam_ram:120,fire_ship:60,ballista_ship:68,tender:20}, upgrades:{steam_ram:{weapon:35,defense:35}} },
    { army:{steam_ram:120,fire_ship:60,ballista_ship:68,tender:20} },
  ];
  const input = { mode:'naval', units:naval, fieldLevel:29, seed:741, sides, maxRounds:4 };
  const result = simulateCombat(input);
  assert.deepEqual(result, simulateCombat(input));
  const noBoost = simulateCombat({ ...input, sides:[{army:sides[0].army}, sides[1]] });
  assert.notDeepEqual(result.rounds, noBoost.rounds);
  for (const [i,s] of result.sides.entries()) {
    for (const [id,start] of Object.entries(sides[i].army)) {
      assert.equal(s.remaining[id] + (s.losses[id] ?? 0), start);
    }
  }
});

test('opt-in naval slots reconcile the deployed formations and casualties without changing results', () => {
  const input = { mode:'naval', units:naval, fieldLevel:29, seed:741, maxRounds:4, sides:[
    { army:{steam_ram:120,ram_ship:50,ballista_ship:68,tender:20} },
    { army:{fire_ship:150,ram_ship:50,ballista_ship:68,tender:20} },
  ] };
  const detailed = simulateCombat({ ...input, includeSlots:true });
  const compact = simulateCombat(input);
  assert.deepEqual({ ...detailed, rounds:detailed.rounds.map(({ slots, ...round }) => round) }, compact);
  for (const round of detailed.rounds) {
    for (const [i, slots] of round.slots.entries()) {
      const front = slots.filter(slot => slot.role === 'front');
      assert.deepEqual(front.map(slot => slot.position), [0,1,2,3,4,5,6]);
      assert.ok(slots.some(slot => slot.role === 'flank'));
      assert.equal(new Set(slots.map(slot => slot.role + ' ' + slot.position)).size, slots.length);
      const deployedByRole = {}, lossesByUnit = {};
      for (const slot of slots) {
        assert.equal(slot.deployed, slot.remaining + slot.losses);
        const line = deployedByRole[slot.role] ??= {};
        line[slot.unitId] = (line[slot.unitId] ?? 0) + slot.deployed;
        if (slot.losses) lossesByUnit[slot.unitId] = (lossesByUnit[slot.unitId] ?? 0) + slot.losses;
      }
      const { reserve, healer, morale, ...lines } = round.sides[i].formations;
      assert.deepEqual(deployedByRole, lines);
      assert.deepEqual(lossesByUnit, round.sides[i].losses);
    }
  }
});

test('a barbarian army does not flee by morale and unsupported troops are marked', () => {
  const units = [...land, {id:'sin-datos',name:'Sin datos',role:'front',damage:null}];
  const result = simulateCombat({ mode:'land', units, fieldLevel:2, seed:71, sides:[
    {army:{hoplite:500,cook:10}}, {army:{'barbarian-axe-swinger':100,'sin-datos':5}},
  ], maxRounds:2 });
  assert.equal(result.excluded[1]['sin-datos'],5);
  assert.equal(result.sides[1].morale,100);
  assert.ok(result.warnings.some((s) => s.includes('Sin datos')));
  assert.ok(result.warnings.some((s) => s.includes('estimadas')));
});

test('ammunition covers reserve units and is preserved if there is no valid target', () => {
  const units = land.map((unit) => unit.id === 'catapult'
    ? { ...unit, damage:1, weapons:[{ damage:1,accuracy:1,ammo:5 }] } : unit.id === 'hoplite'
    ? { ...unit, hp:1000000, armor:0, damage:0 } : unit);
  const result = simulateCombat({ mode:'land', units, fieldLevel:25, maxRounds:11, sides:[
    {army:{hoplite:350,catapult:60,gyrocopter:60,cook:20}}, {army:{hoplite:350,cook:20}},
  ]});
  assert.equal(result.rounds[0].sides[0].formations.artillery.catapult,30);
  assert.equal(result.rounds[0].sides[0].formations.reserve.catapult,30);
  assert.equal(result.rounds[0].sides[0].ammo.catapult,270);
  assert.equal(result.rounds[9].sides[0].ammo.catapult,0);
  assert.equal(result.sides[0].ammo.gyrocopter,240);
});

test('reinforcements enter in their round and add ammunition without resetting the battle', () => {
  const units = land.map((unit) => unit.id === 'hoplite'
    ? { ...unit, hp: 1000000, armor: 0, damage: 0 }
    : unit.id === 'catapult' ? { ...unit, weapons: [{ damage: 1, accuracy: 1, ammo: 5 }] } : unit);
  const scenario = { mode: 'land', units, fieldLevel: 5, maxRounds: 3, sides: [
    { army: { hoplite: 150, catapult: 2, cook: 20 } },
    { army: { hoplite: 150, cook: 20 } },
  ] };
  const result = simulateCombat({ ...scenario, reinforcements: [
    { round: 2, side: 'attack', army: { catapult: 3, swordsman: 10 } },
    { round: 2, side: 'defense', army: { swordsman: 4 } },
    { round: 5, side: 'attack', army: { catapult: 100 } },
  ] });
  assert.deepEqual(result.rounds[0], simulateCombat(scenario).rounds[0]);
  assert.deepEqual(result.rounds[1].reinforcements, [{ catapult: 3, swordsman: 10 }, { swordsman: 4 }]);
  assert.equal(result.rounds[1].sides[0].ammo.catapult, 18);
  assert.equal(result.sides[0].remaining.catapult, 5);
  assert.equal(result.sides[0].losses.catapult, undefined);
});

test('an arrival after the battle ends cannot change its outcome or counts', () => {
  const result = simulateCombat({ mode: 'land', units: land, fieldLevel: 1, wallLevel: 1,
    sides: [{ army: { hoplite: 90, mortar: 6 } }, { army: {} }],
    reinforcements: [{ round: 10, side: 'defense', army: { hoplite: 90 } }],
  });
  assert.equal(result.winner, 'attack');
  assert.equal(result.rounds.length, 1);
  assert.deepEqual(result.sides[1].remaining, {});
});
