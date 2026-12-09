import type { JournalEntry, LedgerRecord } from './dashboard-types';
import { checkTurnContinuity } from '../../plugin-src/skills/operativo-orquestador/scripts/check-turn-continuity.mjs';

type Json = Record<string, unknown>;
type Entry = LedgerRecord<JournalEntry>;

const cyclePrefix = 'ops-cycle-';
const receiptPrefix = 'ops-receipt-';
const movementPrefix = 'transporte-';
const noJson: Json = {};

const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : noJson;
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const records = (value: unknown) => array(value).map(object).filter((item) => item !== noJson);
const words = (...values: unknown[]) => values.find((value): value is string => typeof value === 'string' && value.trim().length > 0) ?? '';
const stamp = (...values: unknown[]) => values.find((value): value is string =>
  typeof value === 'string' && /(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value)));

function payload(entry: Entry): Json {
  try {
    const root = object(JSON.parse(entry.data.content ?? 'null'));
    return { ...root, ...object(root.data) };
  } catch {
    return noJson;
  }
}

export type OrderStage = 'queued' | 'building' | 'completed' | 'loading' | 'sailing' | 'delivered'
  | 'returned' | 'issued' | 'approval' | 'reconcile' | 'failed' | 'pending';

export type ExecutionOrder = {
  id: string;
  title: string;
  stage: OrderStage;
  evidenceAt?: string;
  detail: string;
  entryId?: string;
  cost: [string, number][];
};

type TurnStage = 'scheduled' | 'unrecorded' | 'open' | 'access_blocked' | 'executed' | 'closed_without_orders' | 'partial' | 'failed';

export type ExecutionTurn = {
  id: string;
  title: string;
  stage: TurnStage;
  scheduledAt?: string;
  openedAt?: string;
  closedAt?: string;
  recordedAt?: string;
  access: 'verified' | 'blocked' | 'not_checked';
  accessAt?: string;
  detail: string;
  verifiedOrders: number;
  orders: ExecutionOrder[];
  continuity?: ReturnType<typeof checkTurnContinuity>;
  sameOccurrence?: number;
};

const orderType = (order: Json) => {
  if (order.building || ['queue_construction', 'start_construction', 'upgrade_building', 'build', 'construction'].includes(words(order.action_type, order.type))) return 'build';
  if (Object.keys(object(order.cargo)).length || ['transport', 'transport_goods', 'send_resources'].includes(words(order.action_type, order.type))) return 'transport';
  return 'other';
};

const milestoneKeys = [
  ['returned', 'returned'], ['delivered', 'delivered'], ['completed', 'completed'], ['started', 'building'],
  ['sailing', 'sailing'], ['loading', 'loading'], ['queued', 'queued'],
] as const;
const verifiedStages: ReadonlySet<OrderStage> = new Set([
  'queued', 'building', 'completed', 'loading', 'sailing', 'delivered', 'returned', 'issued',
]);
const nextEvidence = {
  queued: 'Inicio y fin pendientes de comprobar.',
  building: 'Fin de obra pendiente de comprobar.',
  loading: 'Entrega pendiente de comprobar.',
  sailing: 'Entrega pendiente de comprobar.',
  delivered: 'Retorno de mercantes pendiente de comprobar.',
};

function orderStatus(order: Json, proof: Json): { stage: OrderStage; evidenceAt?: string; detail: string } {
  const status = words(order.status, order.state);
  const completion = object(order.completion);
  const followUp = object(order.follow_up);
  const type = orderType(order);
  const evidence = words(proof.observed, proof.evidence, order.evidence);
  const reason = words(order.cause, order.reason, order.error);
  const evidenceAt = stamp(proof.at, order.observed_at, order.verified_at);

  if (['blocked_authorization', 'awaiting_authorization', 'awaiting_specific_authorization'].includes(status)) {
    return { stage: 'approval', evidenceAt, detail: reason || 'Pendiente del visto bueno para esta orden.' };
  }
  if (status === 'failed') return { stage: 'failed', evidenceAt, detail: reason };
  if (status === 'reconcile' || status === 'unknown') return { stage: 'reconcile', evidenceAt, detail: reason || 'Falta verificar el efecto de la orden.' };

  const milestones = object(order.milestones);
  for (const [key, stage] of milestoneKeys) {
    const event = object(milestones[key]);
    const at = stamp(event.observed_at);
    if (!at || !words(event.evidence_ref)) continue;
    if (key === 'returned' && !milestones.delivered) {
      return { stage: 'returned', evidenceAt: at, detail: 'Entrega pendiente de comprobar.' };
    }
    const observedStage = key === 'started' && type !== 'build' ? 'issued' : stage;
    const detail = Object.hasOwn(nextEvidence, observedStage) ? nextEvidence[observedStage as keyof typeof nextEvidence] : '';
    return { stage: observedStage, evidenceAt: at, detail };
  }

  // Historic receipts kept the issue status while completion evidence was appended.
  const finalEvidence = words(completion.source, completion.description, followUp.observed, order.evidence_ref, evidence);
  const completed = Boolean(finalEvidence && (completion.status === 'confirmed' || status === 'confirmed'));
  const finalAt = stamp(completion.verified_at, completion.reconciled_at, followUp.reconciled_at, evidenceAt);
  if (completed) {
    const returned = type === 'transport' && typeof followUp.ships_returned === 'number' && followUp.ships_returned > 0;
    return {
      stage: type !== 'transport' ? 'completed' : returned ? 'returned' : 'delivered',
      evidenceAt: finalAt,
      detail: type === 'transport' && !returned ? nextEvidence.delivered : words(followUp.observed, completion.description),
    };
  }

  const phase = words(proof.phase, order.phase);
  const hasProof = Boolean(evidenceAt && (evidence || words(proof.movement_id, order.movement_id)
    || array(order.evidence_refs).some((ref) => words(ref))));
  if (!hasProof || order.executed_this_turn === false) return { stage: 'pending', detail: reason };
  if (type === 'build') {
    if (['active', 'started'].includes(phase)) return { stage: 'building', evidenceAt, detail: nextEvidence.building };
    if (phase === 'queued' || typeof proof.rank === 'number' || typeof order.queue_position === 'number') {
      return { stage: 'queued', evidenceAt, detail: nextEvidence.queued };
    }
    if (/en construcción/i.test(evidence)) return { stage: 'building', evidenceAt, detail: nextEvidence.building };
  }
  if (type === 'transport') {
    if (phase === 'sailing' || /navegando|en navegación/i.test(evidence)) return { stage: 'sailing', evidenceAt, detail: nextEvidence.sailing };
    if (phase === 'loading' || /(?:en|de) carga/i.test(evidence)) return { stage: 'loading', evidenceAt, detail: nextEvidence.loading };
  }
  return { stage: 'issued', evidenceAt, detail: evidence };
}

const receiptRef = (item: Json) => words(item.receipt_id, item.entry_id, item.receipt, item.entry);
const actionId = (item: Json) => words(item.action_id, object(item.action).id, item.id);
const movementId = (item: Json) => words(item.movement_id, object(item.proof).movement_id);

function orderTitle(order: Json, cityNames: ReadonlyMap<string, string>) {
  const city = cityNames.get(words(order.city_id, order.origin_city_id)) ?? words(order.origin);
  const destination = cityNames.get(words(order.destination_city_id)) ?? words(order.destination);
  const level = order.target_level ?? order.level;
  if (words(order.building)) return [city, [order.building, level].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  if (words(order.title)) return words(order.title);
  if (city && destination) return city + ' → ' + destination;
  return words(order.instructions, order.action_id, order.id) || 'Orden registrada';
}

export function executionDashboard(entries: Entry[], cityNames: ReadonlyMap<string, string>, now: number) {
  const indexed = new Map(entries.filter((entry) => /^(?:ops-cycle-|ops-receipt-|transporte-|ops-(?:config|state)-v1$)/.test(entry.record_id))
    .map((entry) => [entry.record_id, { entry, data: payload(entry) }]));
  const receipts = [...indexed.values()].filter(({ entry }) => entry.record_id.startsWith(receiptPrefix) || entry.record_id.startsWith(movementPrefix));

  function toOrder(line: Json, ref: string, id: string): ExecutionOrder {
    const found = indexed.get(ref);
    const persisted = found?.data ?? noJson;
    const order = { ...line, ...object(line.action), ...persisted, ...object(persisted.action) };
    const proof = { ...object(line.proof), ...object(persisted.proof) };
    const state = orderStatus(order, proof);
    const claims = object(order.cost ?? order.claims);
    const cost = Object.entries(claims).filter((item): item is [string, number] =>
      typeof item[1] === 'number' && Number.isFinite(item[1]) && item[1] > 0);
    return { id, ...state, title: found?.entry.data.title || orderTitle(order, cityNames), entryId: found?.entry.record_id, cost };
  }

  function turnOrders(id: string, data: Json, execution: Json): ExecutionOrder[] {
    const linked = new Set([
      ...array(object(data.output_ids).receipts).map((value) => words(value)).filter((ref) => {
        const receipt = indexed.get(ref)?.data;
        if (!receipt || receipt.executed_this_turn === false) return false;
        const origin = words(receipt.cycle_id);
        return origin ? origin === id : execution !== noJson || ref.startsWith(receiptPrefix + id + '-');
      }),
      ...receipts.filter(({ data: receipt }) => receipt.cycle_id === id).map(({ entry }) => entry.record_id),
    ]);
    const formats = [...records(data.orders), ...records(data.receipts), ...records(data.blocked), ...records(execution.order_reviews)];
    for (const ref of linked) {
      if (!formats.some((line) => receiptRef(line) === ref)) formats.push({ receipt_id: ref });
    }
    const orders = new Map<string, ExecutionOrder>();
    for (const [index, line] of formats.entries()) {
      const lineMovement = movementId(line);
      const lineAction = actionId(line);
      const ref = receiptRef(line)
        || (lineMovement && indexed.has(movementPrefix + lineMovement) ? movementPrefix + lineMovement : '')
        || (lineAction ? [...linked].find((candidate) => actionId(indexed.get(candidate)?.data ?? noJson) === lineAction) ?? '' : '')
        || (lineAction && indexed.has(receiptPrefix + id + '-' + lineAction) ? receiptPrefix + id + '-' + lineAction : '');
      const saved = indexed.get(ref)?.data ?? noJson;
      if (saved.executed_this_turn === false || line.executed_this_turn === false) continue;
      const movement = movementId(saved) || lineMovement;
      const key = movement ? 'movement:' + movement : words(saved.idempotency_key, line.idempotency_key, ref, lineAction) || String(index);
      const order = toOrder(line, ref, key);
      const existing = orders.get(key);
      if (!existing || order.entryId || (!existing.entryId && order.stage !== 'pending')) orders.set(key, order);
    }
    return [...orders.values()];
  }

  const turns = [...indexed.values()].filter(({ entry }) => entry.record_id.startsWith(cyclePrefix)).map(({ entry, data }): ExecutionTurn => {
    const id = words(data.cycle_id, data.id) || entry.record_id.slice(cyclePrefix.length);
    const execution = object(data.execution);
    const accessLog = object(execution.access);
    const details = array(data.errors).map((error) => words(error)).filter(Boolean);
    const scheduledAt = stamp(execution.scheduled_at, data.scheduled_occurrence, data.scheduled_at);
    const openedAt = stamp(execution.opened_at, data.opening_at, data.opened_at, data.start_at, data.started_at);
    const closedAt = stamp(execution.closed_at, data.observed_live_close, data.closed_at);
    const recordedAt = stamp(data.created_at, entry.updated_at);
    const accessAt = stamp(accessLog.checked_at);
    const orders = turnOrders(id, data, execution);
    const verifiedOrders = orders.filter((order) => verifiedStages.has(order.stage)).length;
    const accessFailure = details.find((detail) => /lobby|acceso (?:al (?:navegador|juego)|sin comprobar)|sesión (?:no|inaccesible)|navegador no/i.test(detail));
    let access: ExecutionTurn['access'] = 'not_checked';
    if (accessLog.status === 'blocked') access = 'blocked';
    else if (accessLog.status === 'verified' || verifiedOrders > 0 || stamp(data.observed_live_close)) access = 'verified';
    else if (accessFailure) access = 'blocked';
    const status = words(data.status);
    let stage: TurnStage = 'partial';
    if (access === 'blocked' && verifiedOrders === 0) stage = 'access_blocked';
    else if (status === 'failed') stage = 'failed';
    else if (!closedAt && openedAt) stage = 'open';
    else if (verifiedOrders) stage = 'executed';
    else if (closedAt) stage = 'closed_without_orders';
    const journal = object(execution.journal_publication ?? data.journal_publication);
    const continuity = checkTurnContinuity({ occurrenceAt: scheduledAt, openedAt, closedAt, access,
      closeEvidence: words(data.observed_live_close, execution.close_evidence_ref),
      policyRevision: execution.policy_revision ?? data.policy_revision,
      journal, orders: orders.filter((order) => order.stage === 'reconcile').map(({ id }) => ({ id, state: 'reconcile' })),
    });
    return { id, title: entry.data.title ?? id, stage, scheduledAt, openedAt, closedAt, recordedAt, access, accessAt, continuity,
      detail: words(accessLog.detail, accessFailure, details[0]), verifiedOrders, orders };
  }).sort((a, b) => Date.parse(b.openedAt ?? b.scheduledAt ?? b.closedAt ?? b.recordedAt ?? '')
    - Date.parse(a.openedAt ?? a.scheduledAt ?? a.closedAt ?? a.recordedAt ?? ''));

  const occurrences = new Map<string, number>();
  for (const turn of turns) {
    const occurrence = turn.continuity?.occurrenceAt;
    if (occurrence) occurrences.set(occurrence, (occurrences.get(occurrence) ?? 0) + 1);
  }
  for (const turn of turns) {
    const occurrence = turn.continuity?.occurrenceAt;
    if (occurrence) turn.sameOccurrence = occurrences.get(occurrence);
  }
  const config = object(indexed.get('ops-config-v1')?.data.account_preferences);
  const schedule = object(config.turn_schedule);
  const scheduledAt = schedule.schedule_status === 'verified' ? stamp(schedule.next_run_time) : undefined;
  let scheduled: ExecutionTurn | undefined;
  if (scheduledAt && !turns.some((turn) => turn.scheduledAt && Date.parse(turn.scheduledAt) === Date.parse(scheduledAt))) {
    const stage = Date.parse(scheduledAt) > now ? 'scheduled' : 'unrecorded';
    scheduled = { id: 'scheduled:' + scheduledAt, title: 'Turno programado', stage, scheduledAt,
      access: 'not_checked', detail: '', verifiedOrders: 0, orders: [] };
  }

  const intents = Object.values(object(indexed.get('ops-state-v1')?.data.dispatch_intents)).map(object);
  const approvalQueue = new Map<string, ExecutionOrder>();
  for (const order of turns[0]?.orders ?? []) {
    if (order.stage === 'approval') approvalQueue.set(order.entryId ?? order.id, order);
  }
  for (const intent of intents) {
    const ref = words(intent.receipt_entry_id);
    if (intent.state === 'blocked_authorization' && ref && indexed.has(ref)) {
      const order = toOrder({ state: 'awaiting_specific_authorization', action_id: intent.action_id }, ref, ref);
      if (order.stage === 'approval') approvalQueue.set(ref, order);
    }
  }
  return { scheduled, turns, approvals: [...approvalQueue.values()] };
}
