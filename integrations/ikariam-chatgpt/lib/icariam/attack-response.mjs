import { battlefield, simulateCombat } from './combat.mjs';

const MINUTE = 60_000;
export const DEFENSE_SEEDS = [1, 17, 42];
export const ATTACK_MISSIONS = {
  pillage: { label: 'Saqueo', mode: 'land' },
  occupation: { label: 'Ocupación de ciudad', mode: 'land' },
  blockade: { label: 'Bloqueo u ocupación de puerto', mode: 'naval' },
  piracy: { label: 'Rapiña pirata' },
};
export const DEFENSE_RESOURCES = ['wood', 'wine', 'marble', 'crystal', 'sulfur'];
const total = (map) => Object.values(map).reduce((sum, value) => sum + value, 0);
const count = (value) => Number.isSafeInteger(value) && value >= 0;

export function identifyAttackMission(text) {
  const label = text.trim().normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  // Parse one mission label. A pasted movement list needs individual review.
  if (!label || /[\r\n;|/]|\by\s+(?:saque[oa]|ocup|bloque|rapina)/.test(label)) return 'unknown';
  if (/^(?:rapina|razzia|pirate raid|(?:incursion|ataque|mision) (?:de )?piratas?|(?:robo|saqueo|captura) de puntos de rapina)\b/.test(label)) {
    return 'piracy';
  }
  if (/^(?:bloqueo|bloquear|ocupacion|ocupar|blockade|occupy)\b.*\b(?:puerto|port|harbou?r)\b/.test(label)) return 'blockade';
  if (/^(?:ocupar|ocupacion|occupy|occupation)\b.*\b(?:ciudad|pueblo|town|city)\b/.test(label)) return 'occupation';
  if (/^(?:saqueo|saquear|pillage|pillaging|plunder)\b/.test(label)) return 'pillage';
  return 'unknown';
}

export function hostileAlert({ red, mission, now, attackAt }) {
  if (!red) return 'unconfirmed';
  if (mission === 'piracy') return 'ignored';
  if (!Object.hasOwn(ATTACK_MISSIONS, mission)) return 'identify';
  return attackAt !== null && attackAt <= now ? 'expired' : 'active';
}

export function attackHypothesis({ mode, units, fieldLevel, quantity }) {
  const ids = mode === 'land'
    ? ['hoplite', 'swordsman', 'sulphur-carabineer', 'mortar', 'gyrocopter', 'bombardier']
    : ['steam_ram', 'ram_ship', 'mortar_ship', 'rocket_ship', 'paddle_speedboat', 'balloon_carrier'];
  const lanes = battlefield(mode, fieldLevel).lanes;
  const deployment = ids.flatMap((id) => {
    const unit = units.find((candidate) => candidate.id === id);
    const lane = unit && lanes[unit.role];
    return lane && unit.size > 0 ? [[id, lane.slots * Math.floor(lane.capacity / unit.size)]] : [];
  });
  const capacity = deployment.reduce((sum, [, spaces]) => sum + spaces, 0);
  if (!capacity) return {};
  const army = Object.fromEntries(deployment.map(([id, spaces]) => [id, Math.floor(quantity * spaces / capacity)]));
  army[deployment[0][0]] += quantity - total(army);
  return Object.fromEntries(Object.entries(army).filter(([, amount]) => amount > 0));
}

export function reliefSchedule({ movements, attackAt, now }) {
  return movements.map((movement) => {
    const { army, origin, status, minutes, observedAt } = movement;
    const arrivesAt = minutes === null ? null : (status === 'inTransit' ? observedAt : now) + minutes * MINUTE;
    let timing = 'pending';
    if (status === 'blocked') timing = 'blocked';
    else if (status !== 'pending' && origin.trim() && total(army) > 0 && arrivesAt !== null && attackAt !== null && attackAt > now) {
      if (status === 'inTransit' && arrivesAt <= now) timing = 'verifyArrival';
      else timing = arrivesAt >= attackAt ? 'late' : 'timely';
    }
    return { ...movement, arrivesAt: status === 'pending' || status === 'blocked' ? null : arrivesAt, timing };
  });
}

export function compareDefenses({ mode, units, attacker, defender, fieldLevel, wallLevel, timely }) {
  const settings = { mode, units, fieldLevel, wallLevel, maxRounds: 70 };
  function sample(team) {
    const runs = DEFENSE_SEEDS.map((seed, index) => simulateCombat({
      ...settings, sides: [attacker, team], seed, includeSlots: index === 0,
    }));
    const losses = runs.map((run) => total(run.sides[1].losses));
    return {
      wins: runs.filter((run) => run.winner === 'defense').length,
      complete: runs.every((run) => run.excluded.every((army) => Object.keys(army).length === 0)),
      losses: [Math.min(...losses), Math.max(...losses)],
      report: runs[0],
    };
  }
  const local = sample(defender);
  if (!timely.length) return { local, reinforced: null };
  const army = { ...defender.army };
  for (const movement of timely) {
    for (const [id, amount] of Object.entries(movement.army)) army[id] = (army[id] ?? 0) + amount;
  }
  const reinforced = sample({ ...defender, army });
  // The shared engine limits counts per type. Do not certify partial calculations.
  if (Object.values(army).some((value) => value > 100000)) reinforced.complete = false;
  return { local, reinforced };
}

export function protectionPlan({ now, attackAt, inventory, actions, transport }) {
  const timeLeft = attackAt === null ? null : Math.max(0, (attackAt - now) / MINUTE);
  const rows = DEFENSE_RESOURCES.map((resource) => {
    const { stock, protectedAmount } = inventory[resource] ?? {};
    const known = count(stock) && count(protectedAmount);
    return { resource, stock: known ? stock : null, protectedAmount: known ? protectedAmount : null,
      exposed: known ? Math.max(0, stock - protectedAmount) : null, spent: 0, shipped: 0, remaining: null };
  });
  const byResource = new Map(rows.map((row) => [row.resource, row]));

  const examined = actions.map((action) => {
    const costs = Object.entries(action.cost).filter(([, quantity]) => quantity > 0);
    if (!action.available || !costs.length || timeLeft === null || action.waitMinutes === null) {
      return { id: action.id, status: 'pending' };
    }
    if (action.waitMinutes >= timeLeft) return { id: action.id, status: 'late' };
    if (costs.some(([resource, amount]) => {
      const row = byResource.get(resource);
      return !row || row.stock === null || amount > row.stock - row.spent;
    })) return { id: action.id, status: 'insufficient' };
    for (const [resource, amount] of costs) byResource.get(resource).spent += amount;
    return { id: action.id, status: 'ready' };
  });

  const { available, destination, ships, capacity, loadingRate, waitMinutes } = transport;
  let budget = null;
  if (available && destination.trim() && timeLeft !== null && count(ships) && capacity > 0
    && loadingRate > 0 && waitMinutes !== null) {
    const timeForLoading = Math.max(0, timeLeft - waitMinutes);
    // A batch that finishes at the exact impact time is not known to leave first.
    budget = Math.min(ships * capacity, Math.max(0, Math.ceil(timeForLoading * loadingRate) - 1));
  }
  let free = budget ?? 0;
  for (const row of rows) {
    if (row.stock === null) continue;
    const afterLocal = Math.max(0, row.stock - row.spent - row.protectedAmount);
    row.shipped = Math.min(afterLocal, free);
    free -= row.shipped;
    row.remaining = afterLocal - row.shipped;
  }
  return {
    rows,
    actions: examined,
    shippingBudget: budget,
    shipsNeeded: capacity > 0 ? Math.ceil(rows.reduce((sum, row) => sum + row.shipped, 0) / capacity) : 0,
    exposed: rows.reduce((sum, row) => sum + (row.exposed ?? 0), 0),
    remaining: rows.reduce((sum, row) => sum + (row.remaining ?? 0), 0),
    complete: rows.every((row) => row.stock !== null),
  };
}
