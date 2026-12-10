import villageData from '../../data/barbarian-villages.json' with { type: 'json' };
import { battlefield, simulateCombat } from './combat.mjs';

export const barbarianVillages = villageData.levels;
export const barbarianSources = villageData.sources;
export const MERCHANT_CAPACITY = 500;
export const BARBARIAN_SEEDS = [1, 17, 42];

// Cargo weight is independent of the space a unit takes on the battlefield.
const cargoWeights = {
  spearman: 3, swordsman: 3, hoplite: 5, spartan: 5,
  'steam-giant': 15, slinger: 3, archer: 5, 'sulphur-carabineer': 5,
  'battering-ram': 30, catapult: 30, mortar: 30, gyrocopter: 15,
  bombardier: 30, doctor: 10, cook: 20,
};
const profiles = {
  rams: { front: 'hoplite', siege: 'battering-ram', ranged: 'archer', aircraft: false },
  catapults: { front: 'hoplite', siege: 'catapult', ranged: 'sulphur-carabineer', aircraft: false },
  mortars: { front: 'steam-giant', siege: 'mortar', ranged: 'sulphur-carabineer', aircraft: true },
};
const total = (counts) => Object.values(counts).reduce((sum, count) => sum + count, 0);

export function barbarianVillage(level, winsAt50 = 0) {
  const base = barbarianVillages[level - 1];
  if (level !== 50 || !winsAt50) return base;
  const army = Object.fromEntries(Object.entries(base.army).map(([id, count]) =>
    [id, Math.round(count * (5 + winsAt50) / 5)]));
  return { ...base, army };
}

export function barbarianSourceFor(level) {
  return barbarianSources.levels[level === 50 ? 5 : Math.floor(level / 10)];
}

export function rebuildingEnds({ observedEnd, victoryAt, defeatedLevel, now }) {
  if (Number.isFinite(observedEnd)) return { at: observedEnd, observed: true };
  const minutes = barbarianVillages[defeatedLevel - 1]?.rebuildMinutes;
  if (!Number.isFinite(victoryAt) || victoryAt > now || !minutes) return null;
  return { at: victoryAt + minutes * 60_000, observed: false };
}

export function barbarianCargoWeight(army) {
  let weight = 0;
  for (const [id, count] of Object.entries(army)) {
    if (!count) continue;
    if (!Object.hasOwn(cargoWeights, id)) return null;
    weight += count * cargoWeights[id];
  }
  return weight;
}

export function barbarianFleet({ loot, troopWeight, capacity, available }) {
  const lootShips = Math.ceil(loot / capacity);
  const required = troopWeight === null ? null : Math.ceil((loot + troopWeight) / capacity);
  const deficit = required === null || available === null ? null : Math.max(0, required - available);
  const lootInOneTrip = troopWeight === null || available === null
    ? null : Math.max(0, Math.min(loot, available * capacity - troopWeight));
  return { lootShips, required, deficit, lootInOneTrip };
}

export function simulateBarbarianExpedition({ village, attacker, units, includeSlots = false }) {
  const scenarios = BARBARIAN_SEEDS.map((seed, index) => simulateCombat({
    mode: 'land', units, sides: [attacker, { army: village.army }],
    fieldLevel: village.fieldLevel, wallLevel: village.wallLevel, maxRounds: 70, seed,
    includeSlots: includeSlots && index === 0,
  }));
  const wins = scenarios.filter((result) => result.winner === 'attack').length;
  const rounds = scenarios.map((result) => result.rounds.length);
  const losses = scenarios.map((result) => total(result.sides[0].losses));
  const lossesByUnit = {};
  for (const scenario of scenarios) {
    for (const [id, count] of Object.entries(scenario.sides[0].losses)) {
      lossesByUnit[id] = Math.max(lossesByUnit[id] ?? 0, count);
    }
  }
  const complete = scenarios.every((result) => result.excluded.every((army) => !Object.keys(army).length));
  return {
    wins, complete, lossesByUnit, report: scenarios[0], rounds: [Math.min(...rounds), Math.max(...rounds)],
    losses: [Math.min(...losses), Math.max(...losses)],
  };
}

export function swordsmenForFlanks(village, units) {
  const swordsman = units.find(unit => unit.id === 'swordsman');
  if (!swordsman?.size) return 0;
  const { slots, capacity } = battlefield('land', village.level >= 44 ? 100 : village.fieldLevel).lanes.flank;
  return slots * Math.floor(capacity / swordsman.size);
}

export function suggestBarbarianArmy({ village, attacker, units, profile }) {
  const swordsmen = swordsmenForFlanks(village, units);
  if (total(attacker.army) > 0 && (attacker.army.swordsman ?? 0) >= swordsmen) {
    const result = simulateBarbarianExpedition({ village, units, attacker });
    if (result.complete && result.wins === BARBARIAN_SEEDS.length) return { army: attacker.army, additions: {}, result };
  }

  const choice = profiles[profile];
  const index = new Map(units.map((unit) => [unit.id, unit]));
  const field = battlefield('land', village.fieldLevel);
  const openField = battlefield('land', 100);
  const lanes = village.level >= 44 ? openField.lanes : field.lanes;
  const fill = (id, role) => lanes[role].slots * Math.floor(lanes[role].capacity / index.get(id).size);
  const defenders = village.army;
  const infantry = (defenders['barbarian-scout'] ?? 0) + (defenders['barbarian-axe-swinger'] ?? 0)
    + (defenders['barbarian-war-walker'] ?? 0) * 3;
  let baseline;
  if (village.level < 10) {
    baseline = { hoplite: Math.max(1, Math.ceil(infantry / 2)) };
  } else {
    baseline = {
      [choice.front]: Math.max(fill(choice.front, 'front'), Math.ceil(infantry / (index.get(choice.front).size * 3))),
      [choice.ranged]: fill(choice.ranged, 'ranged'),
      cook: village.level < 20 ? 10 : 20,
    };
    if (choice.aircraft && village.level >= 20) {
      baseline.bombardier = fill('bombardier', 'air');
      if (defenders['barbarian-dirigible'] || defenders['barbarian-fighter']) baseline.gyrocopter = fill('gyrocopter', 'antiAir');
    }
  }
  if (village.wallLevel > 0) baseline[choice.siege] = fill(choice.siege, 'artillery');
  if (swordsmen > 0) baseline.swordsman = Math.max(swordsmen, Math.ceil((defenders['barbarian-knifeman'] ?? 0) / 2));
  // Keep the user's selection and try increasing reserves instead of subtracting units.
  const ammunition = new Set(['ranged', 'artillery', 'air', 'antiAir']);
  for (const scale of [1, 1.5, 2.25, 3.5, 5]) {
    const army = { ...attacker.army };
    for (const [id, count] of Object.entries(baseline)) {
      const longFight = village.level >= 44 && ammunition.has(index.get(id).role);
      const amount = id === 'cook' ? count : Math.ceil(count * scale * (longFight ? 2 : 1));
      army[id] = Math.max(army[id] ?? 0, amount);
    }
    const result = simulateBarbarianExpedition({ village, units, attacker: { ...attacker, army } });
    if (result.complete && result.wins === BARBARIAN_SEEDS.length) {
      return { army, result, additions: Object.fromEntries(Object.entries(army)
        .map(([id, count]) => [id, count - (attacker.army[id] ?? 0)]).filter(([, count]) => count > 0)) };
    }
  }
  return null;
}
