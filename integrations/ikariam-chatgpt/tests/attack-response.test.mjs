import test from 'node:test';
import assert from 'node:assert/strict';
import catalogue from '../data/combat-units.json' with { type: 'json' };
import {
  ATTACK_MISSIONS, attackHypothesis, compareDefenses, hostileAlert, identifyAttackMission, protectionPlan, reliefSchedule,
} from '../lib/icariam/attack-response.mjs';

const minute = 60_000;
const time = Date.parse('2026-11-27T11:45:00+01:00');
const deadline = time + 20 * minute;

test('El General en rojo activa el protocolo solo para amenazas identificadas', () => {
  assert.equal(identifyAttackMission('Ataque de piratas'), 'piracy');
  assert.equal(identifyAttackMission('Saqueo de puntos de rapiña'), 'piracy');
  assert.equal(identifyAttackMission('Rapiña / Saquear Premium'), 'unknown');
  assert.equal(identifyAttackMission('Rapiña\nSaquear Premium'), 'unknown');
  assert.equal(identifyAttackMission('Bloquear el puerto'), 'blockade');
  assert.equal(identifyAttackMission('Ocupar la ciudad'), 'occupation');
  assert.equal(identifyAttackMission('Ocupar el puerto'), 'blockade');
  assert.equal(identifyAttackMission('Saquear Premium'), 'pillage');
  assert.equal(ATTACK_MISSIONS.blockade.mode, 'naval');
  assert.equal(hostileAlert({ red: false, mission: 'pillage', now: time, attackAt: deadline }), 'unconfirmed');
  assert.equal(hostileAlert({ red: true, mission: 'piracy', now: time, attackAt: deadline }), 'ignored');
  assert.equal(hostileAlert({ red: true, mission: 'unknown', now: time, attackAt: deadline }), 'identify');
  assert.equal(hostileAlert({ red: true, mission: 'pillage', now: time, attackAt: deadline }), 'active');
  assert.equal(hostileAlert({ red: true, mission: 'pillage', now: deadline, attackAt: deadline }), 'expired');
});

test('Los refuerzos por enviar se recalculan y una ETA cumplida requiere confirmación', () => {
  const army = { hoplite: 150 };
  const move = { id: 'a', origin: 'Ciudad de prueba', status: 'available', minutes: 15, observedAt: time, army };
  const get = (movements, now = time) => reliefSchedule({ movements, now, attackAt: deadline }).map(({ timing }) => timing);
  assert.deepEqual(get([move]), ['timely']);
  assert.deepEqual(get([move], time + 5 * minute), ['late']);
  assert.deepEqual(get([{ ...move, status: 'inTransit' }], time + 5 * minute), ['timely']);
  assert.deepEqual(get([{ ...move, status: 'inTransit' }], time + 15 * minute), ['verifyArrival']);
  assert.deepEqual(get([{ ...move, status: 'blocked' }, { ...move, minutes: null }]), ['blocked', 'pending']);
});

test('La hipótesis conserva el total informado y utiliza el catálogo de cada modo', () => {
  for (const mode of ['land', 'naval']) {
    const units = catalogue[mode];
    const army = attackHypothesis({ mode, units, fieldLevel: 20, quantity: 83 });
    assert.equal(Object.values(army).reduce((sum, count) => sum + count, 0), 83);
    assert.ok(Object.keys(army).every((id) => units.some((unit) => unit.id === id)));
  }
});

test('Compara la guarnición actual con los refuerzos a tiempo y conserva el parte', () => {
  const input = { mode: 'land', units: catalogue.land, fieldLevel: 7, wallLevel: 0, attacker: { army: { hoplite: 90 } },
    defender: { army: { hoplite: 5 } } };
  const movements = [{ id: 'a', origin: 'Origen', minutes: 10, observedAt: time, status: 'available', army: { hoplite: 190, cook: 16 } }];
  const timely = reliefSchedule({ movements, attackAt: deadline, now: time }).filter((move) => move.timing === 'timely');
  const result = compareDefenses({ ...input, timely });
  assert.equal(result.local.wins, 0);
  assert.equal(result.reinforced.wins, 3);
  assert.equal(result.reinforced.complete, true);
  assert.ok(result.reinforced.report.rounds[0].slots[1].length > 0);
});

test('Un saqueo descuenta protección, gastos completos y la carga que sale antes del enemigo', () => {
  const inventory = { wood: { stock: 5000, protectedAmount: 1000 }, wine: { stock: 600, protectedAmount: 1000 } };
  const actions = [
    { id: 'a', available: true, waitMinutes: 0, cost: { wood: 1000, wine: 500 } },
    { id: 'b', available: true, waitMinutes: 1, cost: { wood: 9000 } },
    { id: 'c', available: true, waitMinutes: 20, cost: { wood: 100 } },
  ];
  const transport = { destination: 'Ciudad segura', available: true, waitMinutes: 5, ships: 6, capacity: 500, loadingRate: 200 };
  const plan = protectionPlan({ now: time, attackAt: deadline, inventory, actions, transport });
  assert.deepEqual(plan.actions.map(({ status }) => status), ['ready', 'insufficient', 'late']);
  assert.equal(plan.shippingBudget, 2999);
  assert.equal(plan.shipsNeeded, 6);
  assert.equal(plan.exposed, 4000);
  assert.equal(plan.remaining, 1);
  assert.equal(plan.complete, false);
  assert.equal(plan.rows.find(({ resource }) => resource === 'wine').shipped, 0);
  const noEta = protectionPlan({ now: time, attackAt: null, inventory, actions, transport });
  assert.equal(noEta.shippingBudget, null);
  assert.equal(noEta.remaining, 4000);
  const unavailable = protectionPlan({ now: time, attackAt: deadline, inventory, actions, transport: { ...transport, available: false } });
  assert.equal(unavailable.shippingBudget, null);
  assert.equal(unavailable.remaining, 3000);
});
