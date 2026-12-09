import unitData from '../../data/combat-units.json' with { type: 'json' };
import {
  barbarianCargoWeight, barbarianFleet, barbarianVillage, BARBARIAN_SEEDS, MERCHANT_CAPACITY,
  simulateBarbarianExpedition, suggestBarbarianArmy, swordsmenForFlanks,
} from './barbarian-expedition.mjs';

export const CAMPAIGN_LIMIT = 50;
const STAGE_LENGTH = 10;
const units = unitData.land;
const playerUnits = new Set(units.filter(unit => unit.faction !== 'barbarian').map(unit => unit.id));
const supportUnits = new Set(units.filter(unit => ['healer', 'morale'].includes(unit.role)).map(unit => unit.id));
const siegeUnits = new Set(units.filter(unit => unit.role === 'artillery').map(unit => unit.id));
const barbarianUnits = new Set(units.filter(unit => unit.faction === 'barbarian').map(unit => unit.id));
const total = counts => Object.values(counts).reduce((sum, count) => sum + count, 0);
const subtract = (needs, stock) => Object.fromEntries(Object.entries(needs)
  .filter(([id, count]) => count > (stock[id] ?? 0))
  .map(([id, count]) => [id, count - (stock[id] ?? 0)]));

function combine(left, right, operation) {
  const result = { ...left };
  for (const [id, count] of Object.entries(right)) result[id] = operation(result[id] ?? 0, count);
  return result;
}

export function barbarianStage(firstLevel, level, targetLevel = CAMPAIGN_LIMIT) {
  if (![firstLevel, level, targetLevel].every(n => Number.isInteger(n) && n >= 1 && n <= CAMPAIGN_LIMIT)
    || firstLevel > level || level > targetLevel) throw Error('Nivel de campaña no válido.');
  const from = firstLevel + Math.floor((level - firstLevel) / STAGE_LENGTH) * STAGE_LENGTH;
  return stageFrom(from, targetLevel);
}

function stageFrom(from, target) {
  const to = Math.min(target, from + STAGE_LENGTH - 1);
  return { from, to, reviewAt: to < target ? Math.max(from, to - 1) : null };
}

function simulate(village, army, combat) {
  const result = simulateBarbarianExpedition({ village, attacker: { ...combat, army }, units });
  return {
    won: result.complete && result.wins === BARBARIAN_SEEDS.length,
    rounds: result.rounds[1], losses: result.lossesByUnit, worstLosses: result.losses[1],
  };
}

function deployableArmy(army, village) {
  return village.wallLevel > 0 ? army : Object.fromEntries(
    Object.entries(army).filter(([id]) => !siegeUnits.has(id)),
  );
}

function testStage(army, startAt, to, combat, observedVillage) {
  let survivors = army;
  let losses = {};
  let worstRounds = 0;
  let through = startAt - 1;
  for (let level = startAt; level <= to; level++) {
    const village = level === observedVillage?.level ? observedVillage : barbarianVillage(level);
    const deployed = deployableArmy(survivors, village);
    if (!Object.entries(deployed).some(([id, n]) => n > 0 && !supportUnits.has(id))
        || (swordsmenForFlanks(village, units) > 0 && !deployed.swordsman)) break;
    const trial = simulate(village, deployed, combat);
    if (!trial.won) break;
    losses = combine(losses, trial.losses, (a, b) => a + b);
    survivors = subtract(survivors, trial.losses);
    worstRounds = Math.max(worstRounds, trial.rounds);
    through = level;
  }
  return { army, through, losses: total(losses), lossesByUnit: losses, worstRounds };
}

function scales(army, factor) {
  return Object.fromEntries(Object.entries(army).map(([id, count]) => [
    id, supportUnits.has(id) ? count : Math.ceil(count * factor),
  ]));
}

export function designBarbarianStage(stage, { combat = {}, stock = {}, from = stage.from, currentVillage } = {}) {
  const end = stage.to === currentVillage?.level ? currentVillage : barbarianVillage(stage.to);
  const swordsmen = Math.max(0, ...Array.from({ length: stage.to - from + 1 }, (_, index) => {
    const level = from + index;
    return swordsmenForFlanks(level === currentVillage?.level ? currentVillage : barbarianVillage(level), units);
  }));
  const fillFlanks = army => swordsmen > (army.swordsman ?? 0) ? { ...army, swordsman: swordsmen } : army;
  const candidates = [];
  if (stage.to === 10) candidates.push({ 'steam-giant': 25, mortar: 12, 'sulphur-carabineer': 21, bombardier: 5 });
  if (total(stock)) candidates.push(stock);
  if (stage.to <= 9) candidates.push({ hoplite: Math.max(5, Math.ceil((end.army['barbarian-scout'] ?? 0) * 0.75)) });
  const baseline = suggestBarbarianArmy({ village: end, units, attacker: { ...combat, army: {} }, profile: 'mortars' });
  if (baseline) {
    if (stage.to <= 29) candidates.push(scales(baseline.army, 0.75));
    candidates.push(baseline.army, scales(baseline.army, 1.5));
    if (stage.to >= 30) candidates.push(scales(baseline.army, 2));
  }
  const options = [];
  for (const army of candidates) {
    const trial = testStage(fillFlanks(army), from, stage.to, combat, currentVillage);
    options.push(trial);
    if (trial.through === stage.to && trial.losses === 0) break;
  }
  const best = options.sort((a, b) => b.through - a.through || a.losses - b.losses
    || total(subtract(a.army, stock)) - total(subtract(b.army, stock)) || total(a.army) - total(b.army))[0];
  return { ...stage, ...(best ?? { army: {}, through: from - 1, losses: null, lossesByUnit: {}, worstRounds: null }) };
}

export function draftBarbarianCampaign(id, level, targetLevel) {
  if (level == null) return { firstLevel: null, level: null, stage: null, upcoming: null, order: null, raid: null, incoming: {} };
  const stage = designBarbarianStage(barbarianStage(level, level, targetLevel));
  const order = stage.through >= stage.from ? {
    id: `${id}-refuerzo-${stage.to}`, through: stage.to, units: stage.army, transfers: [], remaining: stage.army,
  } : null;
  return { firstLevel: level, level, stage, upcoming: null, order, raid: null, incoming: {} };
}

function validateArmy(army, known) {
  if (Object.keys(army ?? {}).some(id => !known.has(id))) throw Error('El inventario o la defensa contiene unidades fuera del catálogo.');
}

function observedVillage(observation) {
  if (!observation.defenders || observation.wall_level == null) return undefined;
  validateArmy(observation.defenders, barbarianUnits);
  const fallback = barbarianVillage(observation.level);
  return {
    ...fallback, army: observation.defenders, wallLevel: observation.wall_level,
    fieldLevel: observation.field_level ?? fallback.fieldLevel, loot: observation.loot ?? fallback.loot,
  };
}

function reinforce(required, base, donors, capacity) {
  let remaining = required;
  const transfers = [];
  for (const donor of [...donors].sort((a, b) => (a.travel_seconds ?? Infinity) - (b.travel_seconds ?? Infinity))) {
    const troops = Object.fromEntries(Object.entries(remaining).map(([id, count]) => [
      id, Math.min(count, donor.army[id] ?? 0),
    ]).filter(([, count]) => count > 0));
    if (!total(troops)) continue;
    const weight = donor.sameIsland ? 0 : barbarianCargoWeight(troops);
    transfers.push({ originCityId: donor.city_id, baseCityId: base, troops, weight,
      estimatedShips: weight == null ? null : Math.ceil(weight / capacity), travelSeconds: donor.travel_seconds ?? null });
    remaining = subtract(remaining, troops);
  }
  return { remaining, transfers };
}

export function evaluateBarbarianCampaign(campaign, observation) {
  if (campaign.status !== 'active') throw Error('Activa el plan de farmeo antes de evaluarlo.');
  const level = observation.level;
  const { targetLevel } = campaign;
  const firstLevel = campaign.observedAt
    ? Math.min(campaign.firstLevel ?? level, level, targetLevel) : Math.min(level, targetLevel);
  const baseArmy = observation.base_army ?? {};
  const incoming = observation.incoming_army ?? {};
  const donors = observation.donors ?? [];
  const combat = observation.combat ?? {};
  for (const army of [baseArmy, incoming, ...donors.map(donor => donor.army)]) validateArmy(army, playerUnits);

  const common = { firstLevel, level, observedAt: observation.observed_at, observationRef: observation.evidence ?? null, incoming };
  if (level > targetLevel || (observation.defeated_level ?? 0) >= targetLevel) {
    return { ...campaign, ...common, status: 'done', order: null, upcoming: null, raid: null };
  }
  const window = barbarianStage(firstLevel, level, targetLevel);
  const currentVillage = observedVillage(observation);
  const stock = combine(baseArmy, incoming, (a, b) => a + b);
  const stage = designBarbarianStage(window, { combat, stock, from: level, currentVillage });
  const projectedStock = subtract(stock, stage.lossesByUnit);
  const upcoming = window.reviewAt != null && level >= window.reviewAt
    ? designBarbarianStage(stageFrom(window.to + 1, targetLevel), { combat, stock: projectedStock }) : null;
  const currentFormation = stage.through >= stage.from ? stage.army : {};
  const nextFormation = upcoming && upcoming.through >= upcoming.from
    ? Object.fromEntries(Object.entries(upcoming.army).map(([id, count]) => [id, count + (stage.lossesByUnit[id] ?? 0)])) : {};
  const desired = combine(currentFormation, nextFormation, Math.max);
  const required = subtract(desired, stock);
  const capacity = observation.merchant_capacity ?? MERCHANT_CAPACITY;
  const { remaining, transfers } = reinforce(required, campaign.baseCityId, donors, capacity);
  const referenceLevel = upcoming && upcoming.through >= upcoming.from ? upcoming.to : stage.to;
  const order = total(required) ? {
    id: `${campaign.id}-refuerzo-${referenceLevel}`,
    through: referenceLevel, units: required, transfers, remaining,
  } : null;

  const knownLoot = observation.loot && Object.keys(barbarianVillage(level).loot).every(material => Number.isFinite(observation.loot[material]));
  const loot = knownLoot ? total(observation.loot) : total(barbarianVillage(level).loot);
  const fleet = barbarianFleet({ loot, troopWeight: 0, capacity, available: observation.available_ships ?? null });
  const warehouseFits = limit => observation.warehouse_space && knownLoot
    && Object.entries(observation.loot).every(([material, quantity]) =>
      Math.min(quantity, limit) <= (observation.warehouse_space[material] ?? 0));
  const missingAtBase = subtract(stage.army, baseArmy);
  const stageComplete = stage.through === stage.to;
  const plannedArmyPresent = stageComplete && !total(missingAtBase);
  const alternativePresent = stageComplete && !plannedArmyPresent && total(baseArmy) > 0
    && testStage(baseArmy, level, stage.to, combat, currentVillage).through === stage.to;
  const armyForRaid = plannedArmyPresent ? stage.army : alternativePresent ? baseArmy : null;
  const deployed = currentVillage && armyForRaid ? deployableArmy(armyForRaid, currentVillage) : null;
  const tryBattle = deployed && total(deployed) && observation.attackable === true;
  const trial = tryBattle ? simulate(currentVillage, deployed, combat) : null;
  const partialPossible = campaign.allowPartial && Number.isInteger(observation.fleet_total)
    && fleet.required > observation.fleet_total && (fleet.lootInOneTrip ?? 0) > 0;
  const ready = Boolean(trial?.won && knownLoot && loot > 0 && warehouseFits(loot) && fleet.deficit === 0);
  const raid = {
    status: observation.attackable === false ? 'waiting_village' :
      observation.base_army && !armyForRaid ? 'waiting_reinforcements' : ready ? 'candidate' :
      trial?.won && partialPossible && warehouseFits(fleet.lootInOneTrip) ? 'partial_candidate' : 'needs_checks',
    army: trial?.won ? deployed : null, readyThrough: armyForRaid ? stage.to : null,
    loot, fleet, losses: trial?.worstLosses ?? null, rounds: trial?.rounds ?? null,
  };
  return { ...campaign, ...common, stage, upcoming, order, raid };
}
