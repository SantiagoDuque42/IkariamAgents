import { z } from 'zod';
import { lookupBuildingCost } from './building-costs.mjs';
import inventory from '../../data/atlas-inventory.json';
import { assessWineAutonomy, MATERIALS, freeInvestmentResources, planOperations, planPremiumIntake } from '../../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';
import type {
  Cargo, Milestone, MilestoneStatus, PlannedMilestone, PlanInput, Quote, ResourceEvent, ResourceSeries,
} from '../../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';
import type { Account, City, CityReference, JournalEntry, LedgerRecord } from './dashboard-types';
import { cityBuildingName, cityBuildingProgress, colonyBuildingMaxima } from './city-overview';
import {
  buildPlanning, configRecordId, contentFields, fields, getPlanningRecord, isStockpile, normalizedBuilding, planningBoardId,
  PREMIUM_TRADER_ID, PREMIUM_TRADER_TITLE, wineReserveTarget,
} from './planning';
import type { GrowthPlan, PlanningState } from './planning';
import { buildInvestmentPlan } from './investment-planning';
import { islandImports } from './island-imports';

const EVIDENCE_ID = 'ops-planificacion-evidencia-v1';
const DAY = 24 * 3_600_000;
type Entry = LedgerRecord<JournalEntry>;
type CityRecord = LedgerRecord<City>;
type AccountRecord = LedgerRecord<Account>;
type Context = { account: AccountRecord; cities: CityRecord[]; entries: Entry[]; tradeReserve?: Record<string, Cargo> };
type Queue = { observedAt: string; freeAt: string | null; jobs: GrowthPlan['queue']; chargedKeys: string[]; vacancyAt: string | null };

const date = z.string().datetime({ offset: true });
const quantity = z.number().finite().min(0).max(1e15);
const count = quantity.int();
const id = z.string().min(1).max(200);
const material = z.enum(MATERIALS);
const cargo = z.object({
  wood: count.optional(), wine: count.optional(), marble: count.optional(), crystal: count.optional(), sulfur: count.optional(),
}).strict();
const evidenceSchema = z.object({
  schema_version: z.literal('1.0.0'),
  account_id: id,
  world: id,
  snapshot_id: id,
  observed_at: date,
  revisions: z.record(count),
  quotes: z.array(z.object({
    cityId: id, building: id, level: count.positive(), cost: cargo,
    durationSeconds: count.positive(), source: id, validUntil: date,
  })).max(100).default([]),
  queues: z.array(z.object({
    cityId: id, observedAt: date, freeAt: date.nullable(),
    freeSlots: count.optional(),
    jobs: z.array(z.object({
      building: id, level: count.positive(), rank: count.positive(), phase: z.enum(['active', 'queued']),
      cost: cargo, startsAt: date.nullable(), endsAt: date.nullable(),
    })).max(30).default([]),
    idempotencyKeys: z.array(id).max(30).default([]),
  })).max(30).default([]),
  series: z.array(z.object({
    cityId: id, material, observedAt: date, validUntil: date, stock: quantity,
    capacity: quantity, floor: quantity, rate: z.number().finite(),
  })).max(150).default([]),
  routes: z.array(z.object({
    id, originId: id, destinationId: id, departAt: date, portReleaseAt: date,
    arriveAt: date, returnAt: date, cargo, ships: count.positive(), source: id,
  })).max(80).default([]),
  fleet: z.object({
    observedAt: date, validUntil: date, free: count, total: count,
    returns: z.array(z.object({ at: date, ships: count.positive() })).max(50).optional(),
  }).refine((fleet) => fleet.free <= fleet.total).optional(),
});

function stamp(value: unknown): string | null {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function number(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

function reportRows(entries: Entry[], prefix: string) {
  return entries.filter((row) => row.kind === 'report' && row.record_id.startsWith(prefix));
}

function recruitTransports(entries: Entry[], owned: Set<string>, accountId: string) {
  return entries.flatMap((entry) => {
    if (entry.kind !== 'plan' || entry.data.status === 'cancelled' || entry.data.status === 'done') return [];
    const data = contentFields(entry.data.content);
    const order = fields(data.orden);
    const stage = data.estado;
    if (data.project_type !== 'military_recruit_transport' || data.id !== entry.record_id
        || order.cuentaId !== accountId || typeof order.origenId !== 'string' || !owned.has(order.origenId)
        || (stage !== 'en_formacion' && stage !== 'pendiente_traslado' && stage !== 'en_traslado')) return [];
    const destination = data.destino ?? order.destinoId;
    const troops = Object.entries(fields(order.unidades)).flatMap(([unit, value]) => {
      const quantity = number(value);
      return quantity != null && Number.isSafeInteger(quantity) && quantity > 0 ? [{ unit, quantity }] : [];
    });
    if (!troops.length) return [];
    return [{ id: entry.record_id, stage, originId: order.origenId, troops, mode: order.modo === 'naval' ? 'naval' : 'land',
      destinationId: typeof destination === 'string' && owned.has(destination) ? destination : null,
      expectedTrainingEnd: stamp(data.finEstimado), priority: entry.data.priority ?? 'high' } as const];
  }).sort((a, b) => (Date.parse(a.expectedTrainingEnd ?? '') || Infinity) - (Date.parse(b.expectedTrainingEnd ?? '') || Infinity)
    || a.id.localeCompare(b.id));
}

type EvidenceIssue = {
  field: string; source: string; observedAt: string | null; validUntil: string | null; reason: string;
};
type EvidenceQuality = { status: 'missing' | 'invalid' | 'partial' | 'usable'; issues: EvidenceIssue[] };

function readEvidence({ account, cities, entries }: Context, state: Record<string, unknown>, now: number) {
  const record = getPlanningRecord(entries, EVIDENCE_ID);
  const observed = record ? contentFields(record.data.content) : {};
  const issues: EvidenceIssue[] = [];
  const issue = (field: string, reason: string, observedAt = stamp(observed.observed_at),
    validUntil: string | null = null, source = EVIDENCE_ID) => {
    issues.push({ field, source, observedAt, validUntil, reason });
  };
  const quality = (status: EvidenceQuality['status']): EvidenceQuality => ({ status, issues });
  const result = (status: EvidenceQuality['status']) => ({ data: null, quality: quality(status) });
  if (!record) {
    issue('snapshot', 'record_missing');
    return result('missing');
  }
  const parsed = evidenceSchema.safeParse(observed);
  if (!parsed.success) {
    for (const error of parsed.error.issues) issue(error.path.join('.') || 'snapshot', 'invalid_schema');
    return result('invalid');
  }
  const data = parsed.data;
  if (data.account_id !== account.record_id || data.world !== account.data.world) {
    issue('snapshot', 'scope_mismatch');
    return result('invalid');
  }
  const revisions = new Map([account, ...cities, ...entries].map((row) => [row.kind + ':' + row.record_id, row.revision]));
  const stampedRevision = data.revisions['note:ops-state-v1'];
  if (data.snapshot_id !== state.snapshot_id || stampedRevision == null
     || stampedRevision !== revisions.get('note:ops-state-v1')) issue('snapshot', 'state_mismatch');
  if (Date.parse(data.observed_at) > now) issue('snapshot', 'future_observation');
  // Non-city dependencies have not declared a narrower consumer in schema v1, so fail closed.
  for (const [field, revision] of Object.entries(data.revisions)) {
    if (!field.startsWith('city:') && field !== 'note:ops-state-v1' && revisions.get(field) !== revision) {
      issue(field, revisions.has(field) ? 'revision_mismatch' : 'dependency_missing');
    }
  }
  if (issues.length) return result('invalid');

  function accept(field: string, cityIds: string[], observedAt: string, validUntil: string, source = EVIDENCE_ID) {
    const badCity = cityIds.find((cityId) => data.revisions['city:' + cityId] == null
      || revisions.get('city:' + cityId) !== data.revisions['city:' + cityId]);
    const reason = badCity ? 'city_revision_unverified:' + badCity
      : Date.parse(observedAt) > now ? 'future_observation'
        : Date.parse(validUntil) < now ? 'expired'
          : Date.parse(validUntil) < Date.parse(observedAt) ? 'invalid_interval' : null;
    if (reason) issue(field, reason, observedAt, validUntil, source);
    return !reason;
  }
  const fleet = data.fleet && accept('fleet', [], data.fleet.observedAt, data.fleet.validUntil) ? data.fleet : undefined;
  const valid = {
    ...data, revision: record.revision, fleet,
    series: data.series.filter((line) => {
      const field = 'series:' + line.cityId + ':' + line.material;
      if (!accept(field, [line.cityId], line.observedAt, line.validUntil)) return false;
      if (line.stock <= line.capacity) return true;
      issue(field, 'stock_above_capacity', line.observedAt, line.validUntil);
      return false;
    }),
    queues: data.queues.filter((queue) => accept('queue:' + queue.cityId, [queue.cityId], queue.observedAt,
      new Date(Date.parse(queue.observedAt) + DAY).toISOString())),
    quotes: data.quotes.filter((quote) => accept('quote:' + constructionId(quote.cityId, quote.building, quote.level),
      [quote.cityId], data.observed_at, quote.validUntil, quote.source)),
    routes: data.routes.filter((route) => {
      if (!accept('route:' + route.id, [route.originId, route.destinationId], data.observed_at, route.departAt, route.source)) return false;
      const chronology = Date.parse(route.departAt) <= Date.parse(route.portReleaseAt) && Date.parse(route.portReleaseAt) <= Date.parse(route.arriveAt)
        && Date.parse(route.departAt) < Date.parse(route.arriveAt) && Date.parse(route.arriveAt) < Date.parse(route.returnAt)
        && route.originId !== route.destinationId;
      if (!chronology) issue('route:' + route.id, 'invalid_chronology', data.observed_at, route.departAt, route.source);
      return chronology;
    }),
  };
  if (!valid.series.length && !valid.queues.length && !valid.quotes.length && !valid.routes.length && !valid.fleet) {
    issue('snapshot', 'no_usable_fields');
    return result('invalid');
  }
  return { data: valid, quality: quality(issues.length ? 'partial' : 'usable') };
}

type VerifiedTransport = {
  id: string; originId: string; destinationId: string; cargo: Cargo; ships: number | null;
  observedAt: string; departureAt: string | null; arrivalAt: string | null; returnAt: string | null;
  deliveredAt: string | null; deliveryEventAt: string | null; returnedAt: string | null; cancelledAt: string | null;
  stage: 'loading' | 'sailing' | 'delivered' | 'returned' | 'cancelled';
  receiptId: string; orderKey: string | null;
};

function transportEvents(entries: Entry[], cityIds: Set<string>, account: AccountRecord, now: number) {
  const events: ResourceEvent[] = [];
  const matched = new Set<string>();
  const overdue: ResourceEvent[] = [];
  const movements = new Map<string, VerifiedTransport>();
  const conflicts = new Set<string>();
  const firstStamp = (...options: unknown[]) => options.map(stamp).find((at) => at != null) ?? null;
  const observed = (at: string | null) => at != null && Date.parse(at) <= now ? at : null;
  const firstId = (...options: unknown[]) => options.find((v): v is string => typeof v === 'string' && v.length > 0) ?? null;
  const stateRank = { loading: 0, sailing: 1, delivered: 2, returned: 3, cancelled: 3 } as const;

  for (const row of entries) {
    const legacy = row.record_id.startsWith('transporte-');
    if (row.kind !== 'report' || (!legacy && !row.record_id.startsWith('ops-receipt-')) || row.account_id !== account.record_id) continue;
    const data = contentFields(row.data.content);
    if ((data.account_id != null && data.account_id !== account.record_id)
        || (data.world != null && data.world !== account.data.world)) continue;
    const action = fields(data.action);
    const proof = fields(data.proof);
    const stages = fields(data.milestones);
    const load = fields(stages.verified_loading ?? stages.loading);
    const sail = fields(stages.verified_sailing ?? stages.sailing);
    const received = fields(stages.delivered ?? stages.delivery ?? stages.arrival);
    const returned = fields(stages.returned ?? stages.fleet_return ?? stages.return);
    const cancelled = fields(stages.cancelled ?? stages.recalled);
    const phase = data.last_verified_milestone ?? stages.latest ?? data.stage;
    const movement = firstId(data.movement_id, load.movement_id, sail.movement_id, proof.movement_id);
    const origin = firstId(action.city_id, data.origin_city_id, data.origin);
    const destination = firstId(action.destination_city_id, data.destination_city_id, data.destination);
    const cargoData = cargo.safeParse(action.cargo ?? data.cargo);
    if (!movement || !/^[0-9]+$/.test(movement) || !origin || !destination || origin === destination
        || !cityIds.has(origin) || !cityIds.has(destination) || !cargoData.success
        || !Object.values(cargoData.data).some((amount) => amount != null && amount > 0)) continue;
    if (legacy && (row.record_id !== 'transporte-' + movement || action.type !== 'transport_goods'
        || !['in_progress', 'done', 'cancelled'].includes(row.data.status ?? ''))) continue;
    if (!legacy && action.type != null && action.type !== 'transport_goods') continue;

    const depart = observed(firstStamp(load.observed_at, sail.observed_at, legacy ? proof.at : null,
      ['verified_loading', 'loading', 'verified_sailing', 'sailing'].includes(String(phase)) ? proof.observed_at ?? data.observed_at : null));
    const closedPhases = ['delivered_and_merchants_released', 'delivered_and_merchant_fleet_released', 'delivered_returned'];
    const latest = fields(data.latest_milestone);
    const close = [
      ...closedPhases.map((key) => fields(stages[key])),
      ...(closedPhases.includes(String(latest.stage)) ? [latest] : []),
    ].find((candidate) => (candidate.movement_id == null || candidate.movement_id === movement)
      && observed(stamp(candidate.observed_at)));
    const reconciled = fields(data.delivery_reconciliation);
    const deliveryProof = reconciled.state === 'confirmed' && reconciled.movement_id === movement ? reconciled : {};
    const delivery = observed(firstStamp(received.observed_at, received.occurred_at, received.occurred_local,
      deliveryProof.confirmed_at, close?.observed_at, phase === 'delivered' ? proof.observed_at : null));
    const deliveryEventAt = delivery && observed(firstStamp(received.occurred_at, received.occurred_local, received.event_at,
      deliveryProof.arrived_local, close?.time, legacy ? received.observed_at : null));
    const back = observed(firstStamp(returned.observed_at, close?.observed_at, phase === 'returned' ? proof.observed_at : null));
    const cancellation = observed(firstStamp(cancelled.observed_at, ['cancelled', 'recalled', 'cancelled_without_effect'].includes(String(phase))
      ? proof.observed_at ?? data.observed_at : null));
    const seen = cancellation ?? back ?? delivery ?? depart;
    if (!seen) continue;
    const stage = cancellation ? 'cancelled' : back ? 'returned' : delivery ? 'delivered'
      : Object.keys(sail).length || phase === 'sailing' || phase === 'verified_sailing' || legacy ? 'sailing' : 'loading';
    const arrivalAt = firstStamp(data.eta_estimated, sail.arrival_estimate, load.arrival_estimate, proof.arrival_estimate, proof.eta);
    const returnAt = firstStamp(data.return_estimated, sail.return_estimate, load.return_estimate, proof.return_estimate);
    const shipCount = number(data.merchant_ships ?? data.ships ?? sail.ships ?? load.ships ?? proof.ships);
    const next: VerifiedTransport = {
      id: movement, originId: origin, destinationId: destination, cargo: cargoData.data,
      ships: shipCount != null && Number.isSafeInteger(shipCount) && shipCount > 0 ? shipCount : null,
      observedAt: seen, departureAt: depart,
      arrivalAt: arrivalAt && (!depart || Date.parse(arrivalAt) >= Date.parse(depart)) ? arrivalAt : null,
      returnAt: returnAt && (!arrivalAt || Date.parse(returnAt) >= Date.parse(arrivalAt)) ? returnAt : null,
      deliveredAt: delivery, deliveryEventAt, returnedAt: back, cancelledAt: cancellation, stage, receiptId: row.record_id,
      orderKey: firstId(data.idempotency_key),
    };
    const previous = movements.get(movement);
    if (previous && (previous.originId !== origin || previous.destinationId !== destination
        || MATERIALS.some((key) => (previous.cargo[key] ?? 0) !== (next.cargo[key] ?? 0))
        || (previous.cancelledAt && next.deliveredAt) || (next.cancelledAt && previous.deliveredAt))) {
      conflicts.add(movement);
      continue;
    }
    const takeNext = !previous || stateRank[next.stage] > stateRank[previous.stage]
      || (stateRank[next.stage] === stateRank[previous.stage] && Date.parse(seen) >= Date.parse(previous.observedAt));
    const primary = takeNext ? next : previous;
    const secondary = takeNext ? previous : next;
    movements.set(movement, {
      ...primary, ships: primary.ships ?? secondary?.ships ?? null, departureAt: primary.departureAt ?? secondary?.departureAt ?? null,
      deliveredAt: primary.deliveredAt ?? secondary?.deliveredAt ?? null,
      deliveryEventAt: primary.deliveryEventAt ?? secondary?.deliveryEventAt ?? null,
      returnedAt: primary.returnedAt ?? secondary?.returnedAt ?? null,
      orderKey: primary.orderKey ?? secondary?.orderKey ?? null,
    });
  }

  for (const item of movements.values()) {
    if (conflicts.has(item.id) || item.cancelledAt) continue;
    if (item.orderKey) matched.add(item.orderKey);
    if (item.departureAt) events.push({ id: item.id + ':out', cityId: item.originId, at: item.departureAt,
      delta: Object.fromEntries(Object.entries(item.cargo).map(([key, amount]) => [key, -amount])) });
    if (item.deliveryEventAt) events.push({ id: item.id + ':in', cityId: item.destinationId, at: item.deliveryEventAt, delta: item.cargo });
    else if (item.deliveredAt || item.returnedAt) {
      // A late verification can confirm the outcome without locating the
      // physical delivery relative to a stock reading. Do not credit it twice.
      overdue.push({ id: item.id + ':in', cityId: item.destinationId,
        at: (item.deliveredAt ?? item.returnedAt)!, delta: item.cargo });
    } else {
      const event = { id: item.id + ':in', cityId: item.destinationId, at: item.arrivalAt ?? item.observedAt, delta: item.cargo };
      if (item.arrivalAt && Date.parse(item.arrivalAt) > now) events.push(event);
      else overdue.push(event);
    }
  }
  const visible = [...movements.values()].filter((item) => !conflicts.has(item.id) && !item.cancelledAt && !item.returnedAt
      && now - Date.parse(item.observedAt) <= DAY)
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
  return { events, matched, overdue, visible, observedIds: new Set(movements.keys()) };
}

function modelQueues(planning: PlanningState, entries: Entry[], evidence: ReturnType<typeof readEvidence>['data'], now: number) {
  const queues = new Map<string, Queue>();
  const receipts = reportRows(entries, 'ops-receipt-').map((entry) => contentFields(entry.data.content));
  for (const project of planning.growthPlans) {
    if (!project.observedAt || !project.queueSlots || Date.parse(project.observedAt) > now
      || now - Date.parse(project.observedAt) > DAY
      || Date.parse(project.observedAt) <= Date.parse(queues.get(project.cityId)?.observedAt ?? '1970-01-01')) continue;
    const last = project.queue.at(-1);
    const freeAt = project.queue.length === project.queueSlots.occupied
      ? last?.endsAt ?? (project.queueSlots.occupied === 0 ? project.observedAt : null) : null;
    const chargedKeys = receipts.flatMap((data) => {
      const action = fields(data.action);
      if (action.type !== 'queue_construction' || action.city_id !== project.cityId || typeof action.building !== 'string'
        || typeof data.idempotency_key !== 'string') return [];
      const building = normalizedBuilding(action.building);
      return project.queue.some((job) => job.phase === 'queued' && job.startsAt && Date.parse(job.startsAt) > now
        && job.level === action.level && normalizedBuilding(job.building) === building && Object.keys(job.cost).length)
        ? [data.idempotency_key] : [];
    });
    const firstFinish = project.queue.find((job) => job.phase === 'active')?.endsAt;
    const vacancyAt = project.queueSlots.occupied < project.queueSlots.total ? project.observedAt
      : firstFinish && Date.parse(firstFinish) > now ? firstFinish : null;
    queues.set(project.cityId, { observedAt: project.observedAt, freeAt, jobs: project.queue, chargedKeys, vacancyAt });
  }
  for (const queue of evidence?.queues ?? []) {
    const previous = queues.get(queue.cityId);
    if (!previous || Date.parse(queue.observedAt) >= Date.parse(previous.observedAt)) {
      queues.set(queue.cityId, { ...queue, chargedKeys: queue.idempotencyKeys,
        vacancyAt: queue.freeSlots !== undefined ? (queue.freeSlots > 0 ? queue.observedAt : null)
          : queue.jobs.length === 0 && queue.freeAt ? queue.freeAt : null });
    }
  }
  return queues;
}

function activeClaims(state: Record<string, unknown>, represented: Set<string>) {
  const claims = new Map<string, number>();
  const reservations = Array.isArray(state.reservations) ? state.reservations : Object.values(fields(state.reservations));
  for (const raw of reservations) {
    const row = fields(raw);
    if (['released', 'cancelled', 'failed', 'confirmed', 'settled', 'expired'].includes(String(row.state))
      || represented.has(String(row.idempotency_key))) continue;
    for (const [field, rawAmount] of Object.entries(fields(row.claims))) {
      const amount = number(rawAmount);
      if (amount != null) claims.set(field, (claims.get(field) ?? 0) + amount);
    }
  }
  return claims;
}

function modelSeries(cities: CityRecord[], planning: PlanningState, claims: Map<string, number>,
  overdue: ResourceEvent[], evidence: ReturnType<typeof readEvidence>['data'], now: number, tradeReserve: Record<string, Cargo>) {
  const series: ResourceSeries[] = [];
  const observed = new Map<string, { stock: number; floor: number; observedAt: string }>();
  const anchored = new Map(evidence?.series.map((line) => [line.cityId + ':' + line.material, line]));
  for (const city of cities) {
    const data = city.data;
    const mark = (key: string) => stamp(data._field_observed_at?.[key] ?? data.observed_at);
    for (const material of MATERIALS) {
      const name = city.record_id + ':' + material;
      const stock = number(data.stocks?.[material]);
      const capacity = number(data.capacity?.[material]);
      const protectedStock = number(data.protected?.[material]);
      const observedAt = mark('stocks.' + material);
      const rateAt = mark('net_per_hour.' + material);
      const rate = data.net_per_hour?.[material];
      const line = anchored.get(name);
      const operatingFloor = (minimumStock: number, net: number | undefined) => material === 'wine'
        ? wineReserveTarget(minimumStock, net ?? 0, planning.wineReserveDays, planning.wineReserveMinimum)
        : minimumStock;
      const strictWine = material === 'wine' && planning.wineReserveAbsolute;
      const reserved = (claims.get('city:' + name) ?? 0) + (tradeReserve[city.record_id]?.[material] ?? 0);
      const reservedInbound = claims.get('city:' + city.record_id + ':receiving_' + material) ?? 0;
      const unresolved = (since: string) => overdue.some((event) => event.cityId === city.record_id
        && event.delta[material] && Date.parse(event.at) > Date.parse(since));
      const hasObserved = protectedStock != null && stock != null && observedAt != null && Date.parse(observedAt) <= now;
      const baseline = operatingFloor(protectedStock ?? 0, rate);
      const floor = (strictWine ? baseline : Math.min(capacity ?? Infinity, baseline)) + reserved;
      if (hasObserved) observed.set(name, { stock, floor, observedAt });
      if (strictWine && protectedStock == null) continue;
      if (line && (!observedAt || Date.parse(line.observedAt) >= Date.parse(observedAt)) && !unresolved(line.observedAt)) {
        const baseline = operatingFloor(protectedStock ?? 0, line.rate);
        series.push({ ...line, floor: Math.max(baseline, line.floor) + reserved, receivingReserved: reservedInbound });
        continue;
      }
      if (!hasObserved) continue;
      if (capacity == null || rate == null || !rateAt || Date.parse(rateAt) > Date.parse(observedAt)
        || unresolved(observedAt)) continue;
      if (strictWine && ['buildings.taberna', 'buildings.prensa_vino'].some((key) =>
        Date.parse(data._field_observed_at?.[key] ?? '') > Date.parse(rateAt))) continue;
      const until = Math.min(Date.parse(rateAt), Date.parse(observedAt)) + DAY;
      if (until < now) continue;
      series.push({ cityId: city.record_id, material, stock, floor, rate, observedAt,
        validUntil: new Date(until).toISOString(), capacity, receivingReserved: reservedInbound });
    }
  }
  return { series, observed };
}

export function constructionId(cityId: string, building: string, level: number) {
  return ['obra', cityId, building, level].join(':');
}

function buildingNormalization(
  cities: CityRecord[], entries: Entry[], construction: ReturnType<typeof fields>,
  work: ReadonlyMap<string, Milestone>, queues: ReadonlyMap<string, Queue>,
  quotes: ReadonlyMap<string, Omit<Quote, 'quality'>>, input: PlanInput,
) {
  const config = fields(construction.normalization);
  if (config.enabled !== true || typeof config.plan_id !== 'string') return null;
  const planId = config.plan_id;
  const record = entries.find((entry) => entry.kind === 'plan' && entry.record_id === planId);
  if (!record || record.data.status === 'cancelled' || record.data.status === 'done') return null;
  const title = record.data.title ?? 'Normalización de edificios';
  const maxima = colonyBuildingMaxima(cities.map((city) => city.data));
  const available = freeInvestmentResources(input);
  const asOf = Date.parse(input.asOf);
  type Step = {
    building: string; level: number; next: number; target: number; status: MilestoneStatus | 'in_project';
    candidate: (Pick<PlannedMilestone, 'id' | 'startAt' | 'finishAt' | 'cost' | 'budget'> & { localReady: boolean }) | null;
  };
  const perCity = cities.map((city) => {
    const cityId = city.record_id;
    const { rows, atTarget, compared } = cityBuildingProgress(city.data, maxima);
    const queue = queues.get(cityId);
    const jobs = queue?.jobs ?? [];
    const vacancy = Date.parse(queue?.vacancyAt ?? '');
    const slotObserved = vacancy <= asOf && asOf - Date.parse(queue?.observedAt ?? '') <= DAY;
    const steps = rows.flatMap(({ id: building, level, target }): Step[] => {
      if (target == null || level >= target) return [];
      const next = level + 1;
      const id = constructionId(cityId, building, next);
      const base = { building, level, next, target };
      const queued = jobs.some((job) => normalizedBuilding(job.building) === building && job.level >= next);
      if (queued || work.has(id)) return [{ ...base, status: queued ? 'queued' : 'in_project', candidate: null }];
      const quote = quotes.get(id);
      if (!quote) return [{ ...base, status: 'quote_pending', candidate: null }];

      // Assess each upgrade as an alternative. Its forecast must not consume
      // resources or a queue window in the baseline or another candidate.
      const item: Milestone = {
        id, cityId, cityName: city.data.name ?? cityId, building, level: next, title,
        projectId: planId, projectTitle: title, priority: 0, sequence: 0, after: [],
        quote: { ...quote, quality: 'verified' },
      };
      const forecast = planOperations({ ...input, milestones: [item] }).milestones[0];
      const localReady = slotObserved && forecast.status === 'planned'
        && Object.entries(quote.cost).every(([material, amount]) => amount === 0 || amount <= (available[cityId]?.[material as keyof Cargo] ?? -1));
      return [{ ...base, status: forecast.status, candidate: {
        id, startAt: forecast.startAt, finishAt: forecast.finishAt, cost: forecast.cost, budget: forecast.budget, localReady,
      } }];
    });
    return { cityId, atTarget, compared, steps };
  });
  return { planId, title, cities: perCity };
}

export function operationalPlan(context: Context, now = Date.now(), turnOpen = false) {
  const { account, cities, entries } = context;
  const planning = buildPlanning(cities, entries);
  const configRecord = getPlanningRecord(entries, configRecordId);
  const boardRecord = getPlanningRecord(entries, planningBoardId);
  const stateRecord = getPlanningRecord(entries, 'ops-state-v1');
  const state = contentFields(stateRecord?.data.content);
  const { data: evidence, quality: evidenceQuality } = readEvidence(context, state, now);
  const config = fields(contentFields(configRecord?.data.content).account_preferences);
  const deadlines = fields(contentFields(boardRecord?.data.content).operational_deadlines);
  const queues = modelQueues(planning, entries, evidence, now);
  const owned = new Set(cities.map((city) => city.record_id));
  const transport = transportEvents(entries, owned, account, now);
  const represented = new Set([...transport.matched, ...[...queues.values()].flatMap((queue) => queue.chargedKeys)]);
  const { series, observed } = modelSeries(cities, planning, activeClaims(state, represented), transport.overdue, evidence, now, context.tradeReserve ?? {});
  const references = account.record_id === inventory.accountId ? inventory.cities as Record<string, CityReference> : {};
  const declaredQuotes = new Map(evidence?.quotes.map((quote) => [constructionId(quote.cityId, quote.building, quote.level), quote]));
  const work = new Map<string, Milestone>();
  const events = [...transport.events];
  const queueFreeAt: PlanInput['queueFreeAt'] = {};

  function addGoal(city: CityRecord, building: string, level: number, project: { id: string; title: string; priority: number }, after?: string) {
    const cityId = city.record_id;
    const id = constructionId(cityId, building, level);
    if (work.has(id)) return id;
    const date = stamp(deadlines[id]);
    const quote = declaredQuotes.get(id);
    const ref = references[cityId]?.buildings[building];
    const catalog = quote ? null : lookupBuildingCost(building, level);
    const fallback: Quote | undefined = ref?.level === level - 1 && ref.nextCost && Object.keys(ref.nextCost).length
      ? { cost: ref.nextCost, durationSeconds: ref.nextHours ? ref.nextHours * 3600 : null, source: inventory.source, quality: 'reference' }
      : catalog ? { cost: catalog.cost, durationSeconds: null, source: catalog.source, quality: 'reference' } : undefined;
    work.set(id, {
      id, cityId, cityName: city.data.name ?? cityId, building, level, title: cityBuildingName(building, references[cityId]) + ' · Nivel ' + level,
      projectId: project.id, projectTitle: project.title, priority: project.priority, sequence: work.size,
      after: after ? [after] : [], dueAt: date ?? undefined, quote: quote ? { ...quote, quality: 'verified' } : fallback,
    });
    return id;
  }

  for (const city of cities) {
    const cityId = city.record_id;
    const queue = queues.get(cityId);
    const project = planning.growthPlans.find((candidate) => candidate.cityId === cityId && candidate.status !== 'done');
    const queueProject = { id: project?.id ?? 'cola-' + cityId, title: project?.title ?? 'Cola de construcción', priority: 0 };
    if (queue?.freeAt && (queue.jobs.length ? Date.parse(queue.freeAt) > now : now - Date.parse(queue.observedAt) <= DAY)) {
      queueFreeAt[cityId] = queue.freeAt;
    }
    for (const job of queue?.jobs ?? []) {
      const building = normalizedBuilding(job.building);
      if ((city.data.buildings?.[building] ?? -1) >= job.level) continue;
      const id = addGoal(city, building, job.level, queueProject);
      const duration = job.startsAt && job.endsAt ? (Date.parse(job.endsAt) - Date.parse(job.startsAt)) / 1000 : null;
      Object.assign(work.get(id)!, { phase: job.phase, queuedStartAt: job.startsAt, queuedFinishAt: job.endsAt,
        quote: { cost: job.cost, durationSeconds: duration, source: project?.id ?? EVIDENCE_ID, quality: 'verified' } });
      if (job.phase === 'queued' && job.startsAt && Date.parse(job.startsAt) > now) {
        events.push({ id: 'charge:' + id, cityId, at: job.startsAt,
          delta: Object.fromEntries(Object.entries(job.cost).map(([material, value]) => [material, -value])) });
      }
    }
  }

  const premium = planning.premiumTrader;
  const collector = premium ? cities.find((city) => city.record_id === premium.cityId) : null;
  let warehouseMilestoneId: string | null = null;
  if (premium?.enabled && collector) {
    const queued = [...work.values()].filter((item) => item.cityId === premium.cityId && item.building && isStockpile(item.building))
      .sort((a, b) => (b.level ?? 0) - (a.level ?? 0))[0];
    const building = queued?.building ?? premium.building;
    const level = Math.max(premium.level ?? 0, queued?.level ?? 0) + 1;
    warehouseMilestoneId = addGoal(collector, building, level, { id: PREMIUM_TRADER_ID, title: PREMIUM_TRADER_TITLE, priority: 2 }, queued?.id);
    if (premium.level == null && !queued) work.get(warehouseMilestoneId)!.needsLevelCheck = true;
  }

  for (const project of planning.growthPlans.filter(({ status }) => status !== 'done' && status !== 'cancelled')) {
    const city = cities.find((item) => item.record_id === project.cityId)!;
    const settings = { id: project.id, title: project.title, priority: project.cityId === planning.focusCityId ? 1 : 3 };
    const buildingOrder = [...new Set([...project.priorityBuildings, ...Object.keys(project.targetLevels)])];
    for (const building of buildingOrder) {
      const observedLevel = project.observedLevels[building];
      const target = project.targetLevels[building];
      if (target == null) continue;
      if (observedLevel == null) {
        const id = addGoal(city, building, target, settings);
        work.get(id)!.needsLevelCheck = true;
        continue;
      }
      let predecessor: string | undefined;
      // Defer unrealized distant levels until the earlier steps have been reconciled.
      for (let level = observedLevel + 1; level <= Math.min(target, observedLevel + 50); level++) {
        predecessor = addGoal(city, building, level, settings, predecessor);
      }
    }
  }
  for (const city of cities) {
    const upgrade = planning.specificUpgrades[city.record_id];
    if (!upgrade) continue;
    const id = addGoal(city, upgrade.building, upgrade.toLevel,
      { id: 'mejora-' + city.record_id, title: 'Mejora específica', priority: 2 });
    if ((city.data.buildings?.[upgrade.building] ?? -1) < upgrade.fromLevel && !work.get(id)?.phase) work.get(id)!.needsLevelCheck = true;
  }
  for (const subplan of planning.subplans) {
    const { cityId, building, toLevel, status } = subplan;
    const city = cities.find((item) => item.record_id === cityId);
    if (!city || !building || toLevel == null || status === 'done' || status === 'cancelled'
      || (city.data.buildings?.[building] ?? -1) >= toLevel) continue;
    const id = addGoal(city, building, toLevel, { id: subplan.id, title: subplan.title, priority: cityId === planning.focusCityId ? 1 : 3 });
    if (!work.get(id)?.phase && (city.data.buildings?.[building] ?? -1) < toLevel - 1
      && work.get(id)!.after.length === 0) work.get(id)!.needsLevelCheck = true;
  }

  const anchor = new Map(series.map((line) => [line.cityId + ':' + line.material, Date.parse(line.observedAt)]));
  const datedEvents = events.map((event) => ({ ...event, delta: Object.fromEntries(Object.entries(event.delta)
    .filter(([material]) => Date.parse(event.at) > (anchor.get(event.cityId + ':' + material) ?? Infinity))) }));
  const schedule = fields(config.turn_schedule);
  const asOf = new Date(now).toISOString();
  const assessAutonomy = (events: ResourceEvent[]) => planning.wineReserveAbsolute
    ? { targetDays: planning.wineReserveDays, ...assessWineAutonomy({ asOf, cityIds: [...owned], series, events }) }
    : null;
  const openingAutonomy = assessAutonomy(datedEvents);
  const budgetSeries = openingAutonomy?.covered === false ? series.filter(({ material }) => material !== 'wine') : series;
  const buildingsByCity = Object.fromEntries(cities.flatMap((city) => city.data.buildings && Object.keys(city.data.buildings).length
    ? [[city.record_id, city.data.buildings] as const] : []));
  const nextTurnAt = turnOpen ? asOf : schedule.schedule_status === 'verified' ? stamp(schedule.next_run_time) : null;
  const routes = (evidence?.routes ?? []).filter((row) => !transport.observedIds.has(row.id)
    && owned.has(row.originId) && owned.has(row.destinationId));
  const input: PlanInput = {
    asOf, nextTurnAt,
    milestones: [...work.values()], queueFreeAt, series: budgetSeries, events: datedEvents,
    routes,
    fleet: evidence?.fleet,
    storage: { buildingsByCity, manualExceptions: planning.storageExceptions },
  };
  const plan = planOperations(input);
  // A verified place in the queue is a fact even when costs or timing
  // are insufficient to forecast when the job will run.
  const unforecastable = new Set(plan.milestones.filter((item) => item.phase === 'queued'
    && ['quote_pending', 'queue_pending', 'dependency_pending', 'level_pending'].includes(item.status)).map((item) => item.id));
  for (const item of plan.milestones) if (unforecastable.has(item.id)) item.status = 'queued';
  for (const action of plan.actions) if (unforecastable.has(action.milestoneId) && action.kind === 'inspect') action.kind = 'verify';
  const verifiedTransports = transport.visible.map(({ orderKey: _orderKey, deliveryEventAt: _deliveryEventAt, ...item }) => ({
    ...item, needsReconciliation: !item.deliveredAt && (!item.arrivalAt || Date.parse(item.arrivalAt) <= now),
  }));
  const budgetEvents = [...datedEvents, ...plan.commitments];
  const wineAutonomy = assessAutonomy(budgetEvents);
  const allowWine = wineAutonomy?.covered !== false;
  const normalization = buildingNormalization(cities, entries, fields(config.construction), work, queues, declaredQuotes, {
    ...input, events: budgetEvents, routes: [],
  });
  const madridHour = (at: number) => Number(new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid', hour: 'numeric', hourCycle: 'h23',
  }).format(at));
  const duringDay = (at: number) => madridHour(at) >= 8 && madridHour(at) < 20;
  // Do not propose a night departure without a verified operating window. Daytime
  // forecast may surface a useful return before the next confirmed construction turn.
  const premiumRoutes = routes.filter((route) => turnOpen || duringDay(Date.parse(route.departAt))
    || (nextTurnAt != null && Date.parse(route.departAt) === Date.parse(nextTurnAt)));
  const intake = premium?.enabled && collector ? planPremiumIntake({
    cityId: premium.cityId, at: asOf, targetFraction: premium.targetFraction, capacity: collector.data.capacity,
    series, events: budgetEvents, routes: premiumRoutes, fleet: evidence?.fleet, occupiedRoutes: plan.reservedRoutes, allowWine,
  }) : null;
  const observedBudget = Object.fromEntries(plan.milestones.flatMap((item) => {
    if (!item.cost) return [];
    const cost = item.cost;
    const rows = MATERIALS.flatMap((material) => {
      const row = observed.get(item.cityId + ':' + material);
      if (!row || !cost[material]) return [];
      const free = Math.max(0, Math.floor(row.stock - row.floor));
      return [{ material, free, missing: Math.max(0, cost[material] - free), observedAt: row.observedAt }];
    });
    return [[item.id, rows]];
  }));
  const investmentPlan = fields(config.investment_planning).enabled === true
    ? buildInvestmentPlan({
      account, cities, entries, state, config, asOf, milestones: plan.milestones,
      available: freeInvestmentResources({
        asOf, series: allowWine ? series : series.filter(({ material }) => material !== 'wine'),
        events: [...budgetEvents, ...(intake?.routeCommitments ?? [])],
      }),
    }) : null;
  return {
    ...plan, observedBudget, evidenceQuality, normalization, verifiedTransports, wineAutonomy,
    islandNeeds: islandImports(plan, new Map(cities.flatMap(({ data, record_id }) =>
      data.coordinates ? [[record_id, data.coordinates] as const] : []))),
    merchantCapacity: account.data.merchant_capacity ?? null,
    queueVacancyAt: Object.fromEntries([...queues].map(([cityId, queue]) => [cityId, queue.vacancyAt])),
    revision: planning.revision, accountId: account.record_id,
    world: account.data.world ?? null, snapshotId: state.snapshot_id ?? null,
    revisions: { config: configRecord?.revision ?? 0, board: boardRecord?.revision ?? 0,
      state: stateRecord?.revision ?? 0, evidence: evidence?.revision ?? null },
    cityNames: Object.fromEntries(cities.map((city) => [city.record_id, city.data.name ?? city.record_id])),
    premiumTrader: premium ? { ...premium, intake, warehouseMilestoneId,
      quoteReady: Boolean(premium.level && intake?.gathered != null && intake.target != null && intake.gathered >= intake.target),
    } : null,
    militaryTransports: { enabled: fields(config.military_recruitment).enabled === true,
      lots: recruitTransports(entries, owned, account.record_id) },
    investmentPlan,
    timeZone: account.data.time_zone ?? 'Europe/Madrid',
  };
}

export type OperationalView = ReturnType<typeof operationalPlan>;
