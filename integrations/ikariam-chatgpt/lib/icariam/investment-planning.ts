import { z } from 'zod';
import type { Cargo, PlannedMilestone } from '../../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';
import type { Account, City, JournalEntry, LedgerRecord } from './dashboard-types';
import { contentFields, fields, getPlanningRecord } from './planning';

const INPUTS = 'ops-sim-investment-v1';
const SIMULATOR = 'ops-module-simulador-v1';
const HOUR = 3_600_000;
const DAYS = [1, 7, 30, 90, 180] as const;
const KEYS = ['wood', 'marble', 'wine', 'crystal', 'sulfur', 'gold'] as const;
const code = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const text = z.string().min(1).max(300);
const date = z.string().datetime({ offset: true });
const amount = z.number().finite().min(0).max(1e15);
const signed = z.number().finite().min(-1e15).max(1e15);
const vector = z.record(z.enum(KEYS), signed);
const expense = z.record(z.enum(KEYS), amount);
const scope = z.object({
  costs: z.array(z.object({ at: date, cityId: code.optional(), amount: expense })).max(30),
  savings: z.array(z.object({ at: date, amount: expense })).max(60).default([]),
  flows: z.array(z.object({
    from: date, until: date, rampHours: amount.default(0), netPerHour: vector,
  }).refine((flow) => Date.parse(flow.until) > Date.parse(flow.from))).max(30).default([]),
}).strict();

const policySchema = z.object({
  enabled: z.literal(true),
  plan_id: code,
  candidates: z.array(z.object({
    id: code, label: text, family: z.enum(['population', 'reducer', 'donation', 'colony']),
    cityId: code.optional(), island: z.string().regex(/^\d{1,4}:\d{1,4}$/).optional(),
  })).min(1).max(20).refine((rows) => new Set(rows.map(({ id }) => id)).size === rows.length),
});
const handoffSchema = z.object({
  schema_version: z.literal('1.0.0'),
  account_id: code, world: text, snapshot_id: text, observed_at: date, valid_until: date,
  projection_id: code,
  revisions: z.record(z.number().int().positive()),
  prices: z.array(z.object({
    resource: z.enum(KEYS).exclude(['wood']), woodEquivalent: amount.positive(), source: text,
    validUntil: date,
  })).max(5).default([]),
  goldFree: amount.optional(),
  reconciliation: z.object({
    cityId: code, observationId: code, previousProjectionId: code, observedAt: date,
    woodDelta: signed, marbleDelta: signed, queueDeltaSeconds: signed.optional(),
  }).optional(),
  candidates: z.array(z.object({
    id: code, source: text, nextStep: text, verified: z.boolean(),
    milestoneId: text.optional(),
    personal: scope.optional(), alliance: scope.optional(),
    donation: z.object({ pendingWood: amount, committedWood: amount, workersConfirmed: z.boolean() }).optional(),
    colony: z.object({ alternativeAt90: signed, alternativeAt180: signed, sameBudget: z.literal(true) }).optional(),
  })).max(20).default([]).refine((rows) => new Set(rows.map(({ id }) => id)).size === rows.length),
});

type Entry = LedgerRecord<JournalEntry>;
type Scope = z.infer<typeof scope>;
type Vector = z.infer<typeof vector>;
type Inputs = z.infer<typeof handoffSchema>;
type Actual = Inputs['candidates'][number];
type Resource = typeof KEYS[number];
type Family = z.infer<typeof policySchema>['candidates'][number]['family'];
type Status = 'evidence_pending' | 'monitor' | 'comparison' | 'budget_pending' | 'budget_short' | 'eligible';
type BudgetRow = { cityId: string | null; resource: Resource; required: number; free: number | null };
type CityRecord = LedgerRecord<City>;
type Context = {
  account: LedgerRecord<Account>; cities: CityRecord[]; entries: Entry[];
  state: Record<string, unknown>; config: Record<string, unknown>; asOf: string;
  milestones: PlannedMilestone[]; available: Record<string, Cargo>;
};
const NEEDS: Record<Family, string> = {
  population: 'Aforo, satisfacción, corrupción, ciudadanos libres, cupos, rendimiento por trabajador y coste neto de vino y oro.',
  reducer: 'Coste efectivo del siguiente nivel y ahorro por obra local viable, con sus fechas y descuentos.',
  donation: 'Madera pendiente, duración, aportaciones y trabajadores confirmados por colonia. Separar los aportes por ciudad y por alianza.',
  colony: 'Presupuesto de Palacio, residencias, fundación, vino y transportes, crecimiento y comparación al mismo presupuesto.',
};

function add(target: Vector, input: Vector, multiplier = 1) {
  for (const resource of KEYS) {
    if (input[resource]) target[resource] = (target[resource] ?? 0) + input[resource] * multiplier;
  }
}

function rampHours(hours: number, ramp: number) {
  const growing = Math.min(hours, ramp);
  return (ramp > 0 ? growing * growing / (2 * ramp) : 0) + hours - growing;
}

function horizonValues(model: Scope, now: number, weights: Partial<Record<Resource, number>>) {
  return DAYS.map((days) => {
    const end = now + days * 24 * HOUR;
    const net: Vector = {};
    for (const row of model.costs) if (Date.parse(row.at) <= end) add(net, row.amount, -1);
    for (const row of model.savings) if (Date.parse(row.at) <= end) add(net, row.amount);
    for (const flow of model.flows) {
      const start = Date.parse(flow.from);
      const effectiveHours = Math.max(0, (Math.min(end, Date.parse(flow.until)) - start) / HOUR);
      add(net, flow.netPerHour, rampHours(effectiveHours, flow.rampHours));
    }
    const missingPrices = KEYS.filter((key) => Math.abs(net[key] ?? 0) > 1e-8 && !(key in weights));
    const value = missingPrices.length ? null : KEYS.reduce((total, key) => total + (net[key] ?? 0) * (weights[key] ?? 0), 0);
    return { days, net, woodEquivalent: value, missingPrices };
  });
}

function readHandoff({ account, cities, entries, state, asOf }: Context, plan: Entry) {
  const entry = getPlanningRecord(entries, INPUTS);
  const parsed = handoffSchema.safeParse(contentFields(entry?.data.content));
  if (!parsed.success) return { entry, data: null } as const;
  const data = parsed.data;
  const now = Date.parse(asOf);
  const records = new Map([...entries, ...cities, account].map((row) => [row.kind + ':' + row.record_id, row]));
  const required = ['note:ops-state-v1', 'note:ops-config-v1', 'note:' + SIMULATOR,
    'plan:' + plan.record_id, 'report:' + data.projection_id];
  const projection = contentFields((records.get('report:' + data.projection_id) as Entry | undefined)?.data.content);
  if (data.account_id !== account.record_id || data.world !== account.data.world || data.snapshot_id !== state.snapshot_id
    || projection.account_id !== data.account_id || projection.world !== data.world || projection.snapshot_id !== data.snapshot_id
    || projection.producer !== 'operativo-simulador'
    || Date.parse(data.valid_until) < now || Date.parse(data.observed_at) > now
    || !required.every((key) => key in data.revisions)
    || !Object.entries(data.revisions).every(([key, revision]) => records.get(key)?.revision === revision)) {
    return { entry, data: null } as const;
  }
  return { entry, data } as const;
}

function firstPayment(model: Scope, now: number, available: Context['available'], goldFree?: number) {
  const costs = model.costs.filter((cost) => KEYS.some((material) => (cost.amount[material] ?? 0) > 0));
  const firstAt = Math.min(...costs.map((row) => Date.parse(row.at)));
  const payAt = Number.isFinite(firstAt) ? new Date(firstAt).toISOString() : null;
  const total = new Map<string, { cityId: string | null; resource: Resource; required: number }>();
  for (const cost of costs.filter((row) => Date.parse(row.at) === firstAt || Date.parse(row.at) <= now)) {
    for (const resource of KEYS) {
      const amount = cost.amount[resource] ?? 0;
      if (!amount) continue;
      const cityId = resource === 'gold' ? null : cost.cityId ?? null;
      const key = (cityId ?? '') + ':' + resource;
      const item = total.get(key) ?? { cityId, resource, required: 0 };
      total.set(key, { ...item, required: item.required + amount });
    }
  }
  const budget: BudgetRow[] = [...total.values()].map(({ cityId, resource, required }) => ({
    cityId, resource, required,
    free: (resource === 'gold' ? goldFree : cityId ? available[cityId]?.[resource] : null) ?? null,
  }));
  return { payAt, budget };
}

function checkCandidate(family: Family, row: Actual, now: number, milestone: PlannedMilestone | undefined,
  personal: ReturnType<typeof horizonValues>, alliance: ReturnType<typeof horizonValues> | null,
  funding: ReturnType<typeof firstPayment>): Status {
  if (milestone?.phase === 'active' || milestone?.phase === 'queued') return 'monitor';
  if (!row.verified || (family === 'reducer' && milestone?.status !== 'planned')) return 'evidence_pending';
  const value = (days: number, rows = personal) => rows.find((item) => item.days === days)?.woodEquivalent;
  if (family === 'donation' && (!row.donation?.workersConfirmed || row.donation.pendingWood <= 0
    || row.donation.committedWood < row.donation.pendingWood || !alliance)) return 'evidence_pending';
  if (family === 'colony') {
    const day90 = value(90);
    const day180 = value(180);
    if (!row.colony || day90 == null || day180 == null) return 'evidence_pending';
    if (day90 <= row.colony.alternativeAt90 || day180 <= row.colony.alternativeAt180) return 'comparison';
  }
  const horizon = family === 'donation' || family === 'colony' ? 180 : 30;
  const own = value(horizon);
  const team = alliance ? value(horizon, alliance) : null;
  if (own == null || (family === 'donation' && team == null)) return 'evidence_pending';
  if (own <= 0 || (family === 'donation' && (team ?? 0) <= 0)) return 'comparison';
  if (funding.budget.some((line) => line.free == null)) return 'budget_pending';
  if (funding.budget.some((line) => line.free! < line.required)) return 'budget_short';
  if (funding.payAt && Date.parse(funding.payAt) > now) return 'comparison';
  return 'eligible';
}

export function buildInvestmentPlan(context: Context) {
  const policy = policySchema.safeParse(context.config.investment_planning);
  if (!policy.success) return null;
  const plan = context.entries.find((row) => row.kind === 'plan' && row.record_id === policy.data.plan_id);
  if (!plan || !['pending', 'in_progress'].includes(plan.data.status ?? '')) return null;
  const simulator = getPlanningRecord(context.entries, SIMULATOR);
  const simulatorData = contentFields(simulator?.data.content);
  const currentObservation = fields(simulatorData.latest_turn_observations);
  const handoff = readHandoff(context, plan);
  const data = handoff.data;
  const now = Date.parse(context.asOf);
  const weights: Partial<Record<Resource, number>> = { wood: 1 };
  for (const price of data?.prices ?? []) {
    if (Date.parse(price.validUntil) >= now) weights[price.resource] = price.woodEquivalent;
  }
  const owned = new Map(context.cities.map((city) => [city.record_id, city]));
  const current = new Map(data?.candidates.map((row) => [row.id, row]));
  const candidates = policy.data.candidates.flatMap((candidate) => {
    const city = candidate.cityId ? owned.get(candidate.cityId) : undefined;
    if (candidate.cityId && !city) return [];
    const row = current.get(candidate.id);
    const milestone = row?.milestoneId
      ? context.milestones.find((item) => item.id === row.milestoneId && item.cityId === candidate.cityId)
      : undefined;
    const ongoing = candidate.family === 'reducer'
      ? context.milestones.find((item) => item.cityId === candidate.cityId && item.phase === 'active') : undefined;
    const sameCities = row?.personal?.costs.every((cost) => {
      const usesMaterials = KEYS.some((material) => material !== 'gold' && (cost.amount[material] ?? 0) > 0);
      return !usesMaterials || (!!cost.cityId && owned.has(cost.cityId)
        && data?.revisions['city:' + cost.cityId] === owned.get(cost.cityId)?.revision);
    });
    const cityRevisionMatches = !city || data?.revisions['city:' + city.record_id] === city.revision;
    const observed = data ? Date.parse(data.observed_at) : Infinity;
    const fromCut = (model: Scope) => model.costs.every(({ at }) => Date.parse(at) >= observed)
      && model.savings.every(({ at }) => Date.parse(at) >= observed)
      && model.flows.every(({ from }) => Date.parse(from) >= observed);
    const usable = row?.personal && sameCities && cityRevisionMatches && fromCut(row.personal) ? row.personal : undefined;
    const personal = usable ? horizonValues(usable, now, weights) : null;
    const alliance = row?.alliance && personal && fromCut(row.alliance) ? horizonValues(row.alliance, now, weights) : null;
    const funding = usable ? firstPayment(usable, now, context.available, data?.goldFree) : null;
    const status: Status = row && personal && funding
      ? checkCandidate(candidate.family, row, now, milestone, personal, alliance, funding)
      : ongoing ? 'monitor' : 'evidence_pending';
    const progress = milestone ?? ongoing;
    return [{ ...candidate, cityName: city?.data.name ?? null, status,
      needs: NEEDS[candidate.family], nextStep: usable ? row?.nextStep ?? null : null, source: usable ? row?.source ?? null : null,
      milestone: progress ? { id: progress.id, title: progress.title, finishAt: progress.finishAt } : null,
      personal, alliance, funding,
    }];
  });
  const monthly = [...candidates].filter((row) => row.status === 'eligible' && row.family !== 'donation' && row.family !== 'colony')
    .sort((a, b) => b.personal![2].woodEquivalent! - a.personal![2].woodEquivalent! || a.id.localeCompare(b.id));
  const longTerm = [...candidates].filter((row) => row.status === 'eligible' && (row.family === 'donation' || row.family === 'colony'))
    .sort((a, b) => b.personal![4].woodEquivalent! - a.personal![4].woodEquivalent! || a.id.localeCompare(b.id));
  const alliance = longTerm.filter((row) => row.family === 'donation')
    .sort((a, b) => b.alliance![4].woodEquivalent! - a.alliance![4].woodEquivalent! || a.id.localeCompare(b.id));
  return {
    planId: plan.record_id,
    snapshotId: typeof context.state.snapshot_id === 'string' ? context.state.snapshot_id : null,
    simulatorRevision: simulator?.revision ?? null,
    projectionId: data?.projection_id ?? null,
    inputStatus: data ? 'verified' : handoff.entry ? 'refresh' : 'pending',
    lastObservation: typeof currentObservation.observed_at === 'string' ? currentObservation.observed_at : null,
    reconciliation: data?.reconciliation ?? null,
    candidates,
    verificationRequests: candidates.filter(({ status }) => status !== 'eligible' && status !== 'comparison'
      && status !== 'budget_short').map(({ id, needs, family }) => ({ id, needs, family })),
    proposals: { nextMonth: monthly.map(({ id }) => id), longTerm: longTerm.map(({ id }) => id), alliance: alliance.map(({ id }) => id) },
  };
}

export type InvestmentView = NonNullable<ReturnType<typeof buildInvestmentPlan>>;
