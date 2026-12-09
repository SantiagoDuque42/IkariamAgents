import {boundedChange} from '../../operativo-simulador/scripts/stock.mjs';
const HOUR = 3_600_000;
export const HORIZONS = [24, 168, 720];
export const MATERIALS = ['wood', 'wine', 'marble', 'crystal', 'sulfur'];
export const DEFAULT_MAX_STORAGE_BUILDINGS = 4;

export function storageBuildingKey(building) {
  if (typeof building !== 'string') return null;
  const name = building.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();
  const match = /^(?:deposito|warehouse)(?:[\s_#-]+(\d+))?$/u.exec(name);
  if (!match) return null;
  return match[1] ? 'deposito_' + Number(match[1]) : 'deposito';
}

export function storageBuildingKeys(buildings) {
  return new Set(Object.entries(buildings ?? {}).flatMap(([name, level]) => {
    const key = Number.isSafeInteger(level) && level > 0 ? storageBuildingKey(name) : null;
    return key ? [key] : [];
  }));
}

export function storageBuildingLimit(exceptions, cityId) {
  const limit = exceptions && Object.hasOwn(exceptions, cityId) ? exceptions[cityId] : null;
  return Number.isSafeInteger(limit) && limit > DEFAULT_MAX_STORAGE_BUILDINGS ? limit : DEFAULT_MAX_STORAGE_BUILDINGS;
}

const time = (value) => typeof value === 'string' ? Date.parse(value) : NaN;
const iso = (value) => Number.isFinite(value) ? new Date(value).toISOString() : null;
const key = (cityId, material) => cityId + ':' + material;
const positive = (stock) => MATERIALS.filter((material) => stock?.[material] > 0);

function balance(series, events, at, includeAt = true) {
  if (!series || at < series.at || at > series.validUntil) return null;
  let stock = series.stock;
  let previous = series.at;
  let spilled = 0;
  for (const event of events) {
    if (event.at < series.at) continue;
    if (event.at > at || (event.at === at && !includeAt)) break;
    stock = boundedChange(stock, series.rate * (event.at - previous) / HOUR, 0, series.capacity).stock;
    const changed = boundedChange(stock, event.delta, 0, series.capacity);
    spilled += changed.overflow;
    stock = changed.stock;
    previous = event.at;
  }
  stock = boundedChange(stock, series.rate * (at - previous) / HOUR, 0, series.capacity).stock;
  return { stock, spilled };
}

function usableSeries(series, now) {
  return new Map(series.flatMap((line) => {
    const at = time(line.observedAt);
    const validUntil = time(line.validUntil);
    if (!(at <= now && now <= validUntil && line.floor >= 0 && line.capacity >= line.stock
      && line.stock >= 0 && Number.isFinite(line.rate))) return [];
    return [[key(line.cityId, line.material), { ...line, at, validUntil }]];
  }));
}

function datedEffects(events, limit = Infinity) {
  const seen = new Set();
  return events.flatMap((event) => {
    const at = time(event.at);
    if (!Number.isFinite(at) || at > limit || seen.has(event.id)) return [];
    seen.add(event.id);
    return [{ ...event, at }];
  });
}

function spendableAtCut(line, changes, now, reserved = 0) {
  const stock = balance(line, changes, now).stock;
  const committed = changes.filter((event) => event.at > now && event.delta < 0)
    .reduce((total, event) => total - event.delta, 0);
  return stock - line.floor - committed - reserved;
}

export function freeInvestmentResources({ asOf, series, events, tradeReserve = {} }) {
  const now = time(asOf);
  const ledger = withEffects(new Map(), datedEffects(events));
  const resources = {};
  for (const line of usableSeries(series, now).values()) {
    const changes = ledger.get(key(line.cityId, line.material)) ?? [];
    const available = spendableAtCut(line, changes, now, tradeReserve[line.cityId]?.[line.material]);
    (resources[line.cityId] ??= {})[line.material] = Math.max(0, Math.floor(available));
  }
  return resources;
}

export function assessWineAutonomy({ asOf, cityIds, series, events }) {
  const now = time(asOf);
  const model = usableSeries(series.filter(({ material }) => material === 'wine'), now);
  const ledger = withEffects(new Map(), datedEffects(events));
  const cities = cityIds.map((cityId) => {
    const field = key(cityId, 'wine');
    const line = model.get(field);
    if (!line) return { cityId, status: 'unverified', target: null, shortfall: null };
    const shortfall = Math.max(0, Math.ceil(-spendableAtCut(line, ledger.get(field) ?? [], now)));
    const status = line.floor > line.capacity ? 'capacity_limited' : shortfall > 0 ? 'shortfall' : 'covered';
    return { cityId, status, target: Math.ceil(line.floor), shortfall };
  });
  return { covered: cities.length > 0 && cities.every(({ status }) => status === 'covered'), cities };
}

function premiumHeadroom(line, changes, after) {
  const spot = balance(line, changes, after);
  if (!spot) return 0;
  // Do not propose capacity already occupied by a later committed receipt.
  const checkpoints = changes.filter((event) => event.at > after && event.delta > 0);
  if (checkpoints.some((event) => event.at > line.validUntil)) return 0;
  return Math.max(0, Math.floor(Math.min(line.capacity - spot.stock,
    ...checkpoints.map(({ at }) => line.capacity - balance(line, changes, at).stock)) - (line.receivingReserved ?? 0)));
}

export function planPremiumIntake({ cityId, at, targetFraction, capacity, series, events, tradeReserve = {}, routes = [], fleet,
  occupiedRoutes = [], earliestDispatchAt, allowWine = true }) {
  const now = time(at);
  const materials = allowWine ? MATERIALS : MATERIALS.filter((material) => material !== 'wine');
  const model = usableSeries(series.filter(({ material }) => materials.includes(material)).map((line) => ({
    ...line, floor: line.floor + (tradeReserve[line.cityId]?.[line.material] ?? 0),
  })), now);
  const baseEvents = datedEffects(events);
  const existing = new Set(baseEvents.map(({ id }) => id));
  const ledger = withEffects(new Map(), baseEvents);
  const destination = new Map();
  const donors = [];
  for (const line of model.values()) {
    const changes = ledger.get(key(line.cityId, line.material)) ?? [];
    const spendable = spendableAtCut(line, changes, now);
    const free = Math.max(0, Math.floor(spendable));
    if (line.cityId === cityId) {
      // The ledger clamps stock at each dated debit/arrival, including production
      // between events. Only the portion that actually fits is forecast inbound.
      const lastReceipt = changes.findLast((event) => event.at > now && event.at <= line.validUntil && event.delta > 0);
      const accepted = lastReceipt
        ? changes.filter((event) => event.at > now && event.at <= lastReceipt.at && event.delta > 0)
          .reduce((sum, event) => sum + event.delta, 0)
          - (balance(line, changes, lastReceipt.at).spilled - balance(line, changes, now).spilled)
        : 0;
      const inbound = Math.max(0, Math.floor(spendable + Math.max(0, accepted))) - free;
      destination.set(line.material, { free, inbound, room: premiumHeadroom(line, changes, now) });
    } else if (free > 0) {
      donors.push({ cityId: line.cityId, material: line.material, available: free });
    }
  }
  const capacities = MATERIALS.map((material) => capacity?.[material]);
  const target = capacities.every((value) => Number.isSafeInteger(value) && value > 0)
    ? Math.ceil(Math.min(...capacities) * targetFraction) : null;
  const complete = materials.every((material) => destination.has(material));
  const gathered = complete ? [...destination.values()].reduce((sum, row) => sum + row.free, 0) : null;
  const inbound = [...destination.values()].reduce((sum, row) => sum + row.inbound, 0);
  const missing = gathered != null && target != null ? Math.max(0, target - gathered - inbound) : null;
  let remaining = missing ?? 0;
  const room = new Map([...destination].map(([material, row]) => [material, row.room]));
  const candidates = [];
  for (const donor of donors.sort((a, b) => b.available - a.available || a.cityId.localeCompare(b.cityId))) {
    if (!remaining) break;
    const availableRoom = room.get(donor.material) ?? 0;
    const amount = Math.min(donor.available, availableRoom, remaining);
    if (!amount) continue;
    candidates.push({ originId: donor.cityId, material: donor.material, amount });
    room.set(donor.material, availableRoom - amount);
    remaining -= amount;
  }

  // This is a replay of evidenced route alternatives, not authority to change the scheduler.
  // An outbound arrival is never counted as a fleet return.
  let routeLedger = ledger;
  remaining = missing ?? 0;
  const alreadyUsed = routeTimes(occupiedRoutes, -Infinity, Infinity);
  const used = [...alreadyUsed];
  const routeCandidates = [];
  const routeCommitments = [];
  const firstAllowed = Math.max(now, time(earliestDispatchAt) || now);
  for (const route of routeTimes(routes, firstAllowed, Infinity)
    .filter((trip) => trip.destinationId === cityId)
    .sort((a, b) => a.depart - b.depart || a.returns - b.returns || a.id.localeCompare(b.id))) {
    if (!remaining || routeEffects(route).some(({ id }) => existing.has(id))
      || !compatiblePort(route, used) || !hasFleet(fleet, route, used)) continue;
    const amount = positive(route.cargo).reduce((total, material) => total + route.cargo[material], 0);
    if (amount > remaining) continue;
    const effects = routeEffects(route);
    const compatible = usableLedger(model, routeLedger, effects);
    if (!compatible) continue;
    routeLedger = compatible;
    used.push(route);
    routeCommitments.push(...effects.map((event) => ({ ...event, at: iso(event.at) })));
    routeCandidates.push({ id: route.id, originId: route.originId, cargo: route.cargo, departAt: route.departAt,
      arriveAt: route.arriveAt, returnAt: route.returnAt, source: route.source });
    remaining -= amount;
  }
  return { target, gathered, inbound, missing, candidates, routeCandidates, routeCommitments };
}

function withEffects(ledger, effects) {
  const updated = new Map(ledger);
  for (const { cityId, at, delta, id } of effects) {
    for (const material of MATERIALS) {
      if (!Number.isFinite(delta[material]) || delta[material] === 0) continue;
      const field = key(cityId, material);
      updated.set(field, [...(updated.get(field) ?? []), { at, delta: delta[material], id }]
        .sort((a, b) => a.at - b.at || a.delta - b.delta));
    }
  }
  return updated;
}

function usableLedger(series, existing, effects) {
  const updated = withEffects(existing, effects);
  for (const { cityId, at, delta } of effects) {
    for (const material of MATERIALS.filter((name) => delta[name])) {
      const field = key(cityId, material);
      const line = series.get(field);
      const before = existing.get(field) ?? [];
      const after = updated.get(field);
      const check = [at, ...after.filter((event) => event.at > at).map((event) => event.at)];
      const receivingLimit = line ? Math.max(0, line.capacity - (line.receivingReserved ?? 0)) : 0;
      for (const until of check) {
        const base = balance(line, before, until);
        const proposed = balance(line, after, until);
        if (!proposed || !base) return null;
        if (proposed.spilled > base.spilled + 1e-6) return null;
        if (delta[material] > 0 && proposed.stock > Math.max(base.stock, receivingLimit) + 1e-6) return null;
        // Check the dip introduced at the checkpoint even when a simultaneous receipt covers it.
        const beforeAt = balance(line, before, until, false);
        const afterAt = balance(line, after, until, false);
        const dip = (stock, list) => stock + list.filter((event) => event.at === until && event.delta < 0)
          .reduce((total, event) => total + event.delta, 0);
        const priorDip = dip(beforeAt?.stock ?? line.stock, before);
        const nextDip = dip(afterAt?.stock ?? line.stock, after);
        if (Math.min(proposed.stock, nextDip) + 1e-6 < Math.min(line.floor, base.stock, priorDip)) return null;
      }
    }
  }
  return updated;
}

function budgetAt(series, ledger, item, at) {
  const available = {};
  const missing = {};
  const unknown = [];
  for (const material of positive(item.quote.cost)) {
    const field = key(item.cityId, material);
    const line = series.get(field);
    const spot = balance(line, ledger.get(field) ?? [], at);
    if (!spot) {
      unknown.push(material);
      continue;
    }
    available[material] = Math.max(0, Math.floor(spot.stock - line.floor + 1e-6));
    missing[material] = Math.max(0, Math.ceil(item.quote.cost[material] - available[material]));
  }
  return { available, missing, unknown };
}

function constructionCharge(item, at) {
  return { id: 'charge:' + item.id, cityId: item.cityId, at, delta: Object.fromEntries(
    positive(item.quote.cost).map((material) => [material, -item.quote.cost[material]])) };
}

function findStart(series, ledger, item, earliest, lastStart) {
  if (earliest > lastStart) return null;
  const fields = positive(item.quote.cost).map((material) => key(item.cityId, material));
  const times = [...new Set([earliest, ...fields.flatMap((field) => (ledger.get(field) ?? [])
    .map((event) => event.at + 1).filter((at) => at > earliest && at <= lastStart))])].sort((a, b) => a - b);
  for (let i = 0; i < times.length; i++) {
    const checkpoint = times[i];
    const budget = budgetAt(series, ledger, item, checkpoint);
    if (budget.unknown.length) continue;
    const wait = Math.max(0, ...positive(budget.missing).map((material) => {
      const field = key(item.cityId, material);
      const line = series.get(field);
      const stock = balance(line, ledger.get(field) ?? [], checkpoint).stock;
      const deficit = line.floor + item.quote.cost[material] - stock;
      return line.rate > 0 ? Math.ceil(deficit / line.rate * HOUR) : Infinity;
    }));
    const start = checkpoint + wait;
    if (start > lastStart || start >= (times[i + 1] ?? Infinity)) continue;
    const ready = budgetAt(series, ledger, item, start);
    if (!ready.unknown.length && !positive(ready.missing).length
      && usableLedger(series, ledger, [constructionCharge(item, start)])) return start;
  }
  return null;
}

function hasFleet(fleet, trip, trips) {
  if (!fleet || !(trip.depart >= time(fleet.observedAt) && trip.returns <= time(fleet.validUntil))) return false;
  const overlap = trips.filter((other) => other.depart < trip.returns && trip.depart < other.returns);
  return [trip.depart, ...overlap.map((other) => Math.max(trip.depart, other.depart))].every((at) => {
    const occupied = overlap.filter((other) => other.depart <= at && at < other.returns)
      .reduce((total, other) => total + other.ships, 0);
    const returned = (fleet.returns ?? []).filter((row) => time(row.at) > time(fleet.observedAt) && time(row.at) <= at)
      .reduce((total, row) => total + row.ships, 0);
    return occupied + trip.ships <= Math.min(fleet.total, fleet.free + returned);
  });
}

function routeTimes(routes, firstTurn, limit) {
  return routes.flatMap((item) => {
    const depart = time(item.departAt);
    const arrival = time(item.arriveAt);
    const returns = time(item.returnAt);
    const portRelease = time(item.portReleaseAt);
    if (!(depart >= firstTurn && depart <= portRelease && portRelease <= arrival
      && depart < arrival && arrival < returns && arrival < limit && item.originId !== item.destinationId
      && item.source && Number.isInteger(item.ships) && item.ships > 0
      && positive(item.cargo).length && positive(item.cargo).every((material) => Number.isSafeInteger(item.cargo[material])))) return [];
    return [{ ...item, depart, arrival, returns, portRelease }];
  });
}

function compatiblePort(route, used) {
  return !used.some((other) => other.id === route.id || (other.originId === route.originId
    && other.depart < route.portRelease && route.depart < other.portRelease));
}

function routeEffects(route) {
  return [
    { id: route.id + ':out', cityId: route.originId, at: route.depart,
      delta: Object.fromEntries(positive(route.cargo).map((material) => [material, -route.cargo[material]])) },
    { id: route.id + ':in', cityId: route.destinationId, at: route.arrival, delta: route.cargo },
  ];
}

function deadlineForMilestones(milestones) {
  const index = new Map(milestones.map((item) => [item.id, item]));
  const deadlines = new Map();
  function apply(item, due, visited) {
    if (!item || visited.has(item.id) || due >= (deadlines.get(item.id) ?? Infinity)) return;
    deadlines.set(item.id, due);
    const duration = item.quote?.durationSeconds;
    if (!(duration > 0) || item.quote.quality !== 'verified') return;
    const seen = new Set([...visited, item.id]);
    for (const id of item.after ?? []) apply(index.get(id), due - duration * 1000, seen);
  }
  for (const item of milestones) {
    const due = time(item.dueAt);
    if (Number.isFinite(due)) apply(item, due, new Set());
  }
  return deadlines;
}

/** Calculate one rolling plan. Inputs are scoped, dated observations and estimates. */
export function planOperations(input) {
  const now = time(input.asOf);
  if (!Number.isFinite(now)) throw new Error('El plan operativo necesita un corte fechado.');
  const next = time(input.nextTurnAt);
  const firstTurn = next >= now ? next : now;
  const limit = now + HORIZONS.at(-1) * HOUR;
  const series = usableSeries(input.series, now);
  const baseEvents = datedEffects(input.events, limit);
  const existing = new Set(baseEvents.map(({ id }) => id));
  let ledger = withEffects(new Map(), baseEvents);
  const routes = routeTimes(input.routes, firstTurn, limit)
    .filter((route) => !routeEffects(route).some(({ id }) => existing.has(id)))
    .sort((a, b) => a.arrival - b.arrival || a.returns - b.returns || a.id.localeCompare(b.id));
  const usedRoutes = [];
  const commitments = [];
  const results = new Map();
  const following = new Map();
  const actions = [];
  const knownQueues = new Map(Object.entries(input.queueFreeAt).map(([id, value]) => [id, time(value)]));
  const storage = new Map(Object.entries(input.storage?.buildingsByCity ?? {})
    .map(([cityId, buildings]) => [cityId, storageBuildingKeys(buildings)]));
  for (const item of input.milestones) {
    const key = item.level === 1 && storageBuildingKey(item.building);
    if (key && (item.phase === 'active' || item.phase === 'queued')) storage.get(item.cityId)?.add(key);
  }
  const deadlines = deadlineForMilestones(input.milestones);
  const ranked = [...input.milestones].sort((a, b) => a.priority - b.priority
    || (deadlines.get(a.id) ?? Infinity) - (deadlines.get(b.id) ?? Infinity) || a.sequence - b.sequence);
  const pending = new Map(ranked.map((item) => [item.id, item]));
  const rank = new Map(ranked.map((item, index) => [item.id, index]));

  function record(item, fields) {
    const result = {
      ...item, startAt: null, finishAt: null, cost: item.quote?.cost ?? null,
      budget: null, materialDeadline: null, latestLaunchAt: null, latestFinishAt: iso(deadlines.get(item.id)),
      ships: [], ...fields,
    };
    results.set(item.id, result);
    pending.delete(item.id);
    return result;
  }
  function addAction(item, kind, at, latestAt = null, details = {}) {
    const timing = latestAt == null ? 'unbounded' : at <= time(latestAt) ? 'on_time' : 'late';
    actions.push({ id: item.id + ':' + kind + (details.routeId ? ':' + details.routeId : ''), kind,
      milestoneId: item.id, projectId: item.projectId, cityId: item.cityId, at: iso(at), latestAt, timing, ...details });
  }
  function recordShips(item, ships, neededAt) {
    usedRoutes.push(...ships);
    commitments.push(...ships.flatMap((route) => route.effects));
    for (const route of ships) addAction(item, 'ship', route.depart, iso(neededAt - (route.arrival - route.depart)), {
      routeId: route.id, originId: route.originId, cargo: route.cargo,
      arriveAt: route.arriveAt, returnAt: route.returnAt, source: route.source,
    });
    return ships.length ? iso(Math.min(...ships.map((route) => neededAt - (route.arrival - route.depart)))) : null;
  }

  while (pending.size) {
    const item = [...pending.values()].find((candidate) => (candidate.after ?? []).every((id) => !pending.has(id)));
    if (!item) {
      for (const blocked of pending.values()) record(blocked, { status: 'dependency_pending' });
      break;
    }
    const { cityId, quote } = item;
    if (item.phase === 'done') {
      record(item, { status: 'done' });
      continue;
    }
    if (item.phase === 'active') {
      const finish = time(item.queuedFinishAt);
      record(item, { status: 'queued', startAt: item.queuedStartAt, finishAt: finish > now ? iso(finish) : null });
      addAction(item, 'verify', Math.max(firstTurn, finish || firstTurn));
      continue;
    }
    const queued = item.phase === 'queued';
    const due = deadlines.get(item.id);
    if (!queued && Number.isFinite(due) && firstTurn > due) {
      record(item, { status: 'deadline_unreachable', materialDeadline: null });
      addAction(item, 'inspect', firstTurn, iso(due), { reason: 'deadline_unreachable' });
      continue;
    }
    const storageKey = !queued && item.level === 1 && storageBuildingKey(item.building);
    const occupied = storageKey ? storage.get(cityId) : undefined;
    if (storageKey && (!occupied || occupied.has(storageKey))) {
      record(item, { status: 'storage_pending' });
      addAction(item, 'inspect', firstTurn, null, { reason: 'storage_pending' });
      continue;
    }
    if (storageKey && occupied.size >= storageBuildingLimit(input.storage?.manualExceptions, cityId)) {
      record(item, { status: 'storage_limit' });
      continue;
    }
    const queueEnd = queued ? time(item.queuedStartAt) : knownQueues.get(cityId);
    const prior = (item.after ?? []).map((id) => results.get(id));
    const dependencyPending = prior.some((previous) => !previous || (!previous.finishAt && previous.status !== 'done'));
    const duration = quote?.durationSeconds * 1000;
    const costPending = !quote || !Number.isFinite(duration) || duration <= 0 || !positive(quote.cost).length
      || (quote.validUntil && !(time(quote.validUntil) >= now));
    const earliest = queued ? queueEnd : Math.max(firstTurn, queueEnd ?? NaN, following.get(cityId) ?? now,
      ...prior.map((previous) => time(previous?.finishAt) || now));
    if (costPending || !Number.isFinite(earliest) || dependencyPending || (queued && earliest < now) || item.needsLevelCheck) {
      const status = item.needsLevelCheck ? 'level_pending' : dependencyPending ? 'dependency_pending'
        : costPending ? 'quote_pending' : 'queue_pending';
      record(item, { status, budget: quote ? budgetAt(series, ledger, item, now) : null });
      if (!dependencyPending) addAction(item, 'inspect', firstTurn, null, { reason: status });
      continue;
    }
    const chargeId = 'charge:' + item.id;
    const projected = queued ? new Map([...ledger].map(([field, entries]) =>
      [field, entries.filter((event) => event.id !== chargeId)])) : ledger;
    const desired = (deadlines.get(item.id) ?? NaN) - duration;
    const quoteLimit = time(quote.validUntil) || limit;
    const latest = Math.min(limit - duration, quoteLimit);
    const lastStart = queued ? earliest : Math.min(latest, Number.isFinite(desired) ? desired : Infinity);
    const materialDeadline = queued ? earliest : Number.isFinite(desired) ? Math.min(latest, desired) : earliest;
    if (!queued && Number.isFinite(desired) && (earliest > lastStart || materialDeadline < now)) {
      record(item, { status: 'deadline_unreachable', budget: budgetAt(series, projected, item, now),
        materialDeadline: iso(materialDeadline) });
      addAction(item, 'inspect', firstTurn, iso(materialDeadline), { reason: 'deadline_unreachable' });
      continue;
    }
    const initial = budgetAt(series, projected, item, materialDeadline);
    if (quote.quality !== 'verified') {
      record(item, { status: 'estimate', budget: initial, materialDeadline: iso(materialDeadline) });
      addAction(item, 'inspect', firstTurn, null, { reason: 'quote_pending' });
      continue;
    }
    const ships = [];
    let planningLedger = projected;
    let start = findStart(series, planningLedger, item, earliest, lastStart);
    for (const route of routes) {
      if (route.destinationId !== cityId || route.arrival + 1 >= (start ?? Infinity) || route.arrival + 1 > lastStart
        || (queued && route.arrival >= earliest) || !compatiblePort(route, [...usedRoutes, ...ships])) continue;
      const at = Math.max(earliest, route.arrival + 1);
      const need = budgetAt(series, planningLedger, item, at);
      if (need.unknown.length || positive(route.cargo).some((material) => route.cargo[material] > (need.missing[material] ?? 0))
        || !hasFleet(input.fleet, route, [...usedRoutes, ...ships])) continue;
      const transfer = routeEffects(route);
      // Include the commitment for a queued construction when testing the effect of new cargo.
      if (queued && !usableLedger(series, withEffects(ledger, ships.flatMap((row) => row.effects)), transfer)) continue;
      const compatible = usableLedger(series, planningLedger, transfer);
      if (!compatible) continue;
      planningLedger = compatible;
      ships.push({ ...route, effects: transfer });
      start = findStart(series, planningLedger, item, at, lastStart);
    }
    const finish = start == null ? null : queued ? time(item.queuedFinishAt) : start + duration;
    const scheduled = start == null ? null : withEffects(planningLedger, [constructionCharge(item, start)]);
    if (scheduled && finish != null && Number.isFinite(finish)) {
      ledger = scheduled;
      if (storageKey) occupied.add(storageKey);
      if (!queued) {
        following.set(cityId, finish);
        commitments.push(constructionCharge(item, start));
      }
      const latestLaunchAt = recordShips(item, ships, queued ? earliest : Math.max(start, desired || 0));
      if (queued) addAction(item, 'verify', Math.max(firstTurn, start), iso(earliest));
      else addAction(item, 'build', Math.max(firstTurn, start), iso(desired), { afterArrival: ships.map((route) => route.id) });
      record(item, { status: queued ? 'queued' : 'planned', startAt: iso(start), finishAt: iso(finish),
        budget: budgetAt(series, projected, item, start), materialDeadline: iso(queued ? earliest : Number.isFinite(desired) ? materialDeadline : start), latestLaunchAt,
        ships: ships.map((route) => route.id) });
      continue;
    }
    const checkAt = Math.max(materialDeadline, ...ships.map((route) => route.arrival + 1));
    const remaining = budgetAt(series, planningLedger, item, checkAt);
    const status = remaining.unknown.length ? 'stock_pending' : positive(remaining.missing).length ? 'supply_pending' : 'window_pending';
    const partial = status === 'supply_pending' ? ships : [];
    if (partial.length) ledger = withEffects(ledger, partial.flatMap((route) => route.effects));
    const latestLaunchAt = recordShips(item, partial, checkAt);
    record(item, { status, budget: budgetAt(series, projected, item, checkAt), materialDeadline: iso(checkAt), latestLaunchAt,
      ships: partial.map((route) => route.id) });
    addAction(item, status === 'supply_pending' ? 'fund' : 'inspect', firstTurn,
      queued || deadlines.has(item.id) ? iso(queued ? earliest : desired) : null, { reason: status, missing: remaining.missing });
  }

  const milestones = [...results.values()];
  actions.sort((a, b) => time(a.at) - time(b.at) || rank.get(a.milestoneId) - rank.get(b.milestoneId));
  return {
    asOf: input.asOf, nextTurnAt: next >= now ? input.nextTurnAt : null, milestones, actions,
    commitments: commitments.map((event) => ({ ...event, at: iso(event.at) })),
    reservedRoutes: usedRoutes.map(({ depart, arrival, returns, portRelease, effects, ...route }) => route),
    horizons: HORIZONS.map((hours) => {
      const ends = now + hours * HOUR;
      return {
        hours, endsAt: iso(ends),
        actionIds: actions.filter((action) => time(action.at) <= ends).map((action) => action.id),
        finishIds: milestones.filter((item) => item.finishAt && time(item.finishAt) <= ends).map((item) => item.id),
        dueIds: milestones.filter((item) => item.latestFinishAt && time(item.latestFinishAt) <= ends).map((item) => item.id),
      };
    }),
  };
}
