import type { Account, City, JournalEntry, LedgerRecord, Stock } from './dashboard-types';
import { contentFields, text } from './planning';
import { createTradeDirectory, sameAlliance, tradePlayerKey } from './trade-directory';
import type {
  TradeAction, TradeChannel, TradeCity, TradeLedger, TradeLedgerItem, TradePartner, TradePlan, TradePlanFacts,
  TradeProfileRequest, TradeQuery, TradeReceipt, TradeReceiptFacts, UnclassifiedTrade,
} from './trade-types';
import { ToolError } from './tool-error';

type Entry = LedgerRecord<JournalEntry>;
export type TradeContext = {
  account: LedgerRecord<Account>;
  cities: LedgerRecord<City>[];
  entries: Entry[];
};
type SaveEntry = (id: string, revision: number, patch: JournalEntry) => Promise<Entry>;
const planPrefix = 'comercio-plan-';
const receiptPrefix = 'comercio-rec-';
const requestPrefix = 'comercio-ficha-';
const resources = ['wood', 'wine', 'marble', 'crystal', 'sulfur'] as const;

function sum(target: Stock, values: Stock) {
  for (const resource of resources) {
    if (values[resource]) target[resource] = (target[resource] ?? 0) + values[resource]!;
  }
}

function left(target: Stock, delivered: Stock) {
  const remaining: Stock = {};
  for (const resource of resources) {
    const quantity = (target[resource] ?? 0) - (delivered[resource] ?? 0);
    if (quantity > 0) remaining[resource] = quantity;
  }
  return remaining;
}

function hasCargo(value: Stock) {
  return resources.some((resource) => (value[resource] ?? 0) > 0);
}

function stamp(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function isChannel(value: unknown): value is TradeChannel {
  return value === 'shop' || value === 'barter';
}

function canonical(input: unknown): string {
  if (Array.isArray(input)) return '[' + input.map(canonical).join(',') + ']';
  if (input && typeof input === 'object') {
    return '{' + Object.entries(input).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => JSON.stringify(key) + ':' + canonical(value)).join(',') + '}';
  }
  return JSON.stringify(input) ?? 'null';
}

function sameFacts(a: unknown, b: unknown) {
  return canonical(a) === canonical(b);
}

export function tradeReferenceKey(value: string) {
  const normalized = value.trim().normalize('NFC').toLocaleLowerCase('es').replace(/\s+/g, ' ');
  const gameId = /^(?:(?:id|tienda|transporte|movimiento|transaccion|transacción)[\s:\-#]+)?#?(\d{1,20})$/.exec(normalized);
  return gameId ? gameId[1].replace(/^0+(?=\d)/, '') : normalized;
}

async function stableId(prefix: string, value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  return prefix + Array.from(digest.subarray(0, 20), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function planRecordId(intent: string) { return planPrefix + intent.toLowerCase(); }
export function receiptRecordId(channel: TradeChannel, reference: string) {
  return stableId(receiptPrefix, channel + ':' + tradeReferenceKey(reference));
}
export function requestRecordId(name: string) {
  return stableId(requestPrefix, name.normalize('NFC').toLowerCase());
}

function rowMeta(entry: Entry, occurred?: string) {
  return { id: entry.record_id, revision: entry.revision, date: occurred ?? entry.updated_at };
}

function readReceipt(entry: Entry): TradeReceipt | null {
  if (!entry.record_id.startsWith(receiptPrefix)) return null;
  const facts = contentFields(entry.data.content);
  if (facts.type !== 'trade_receipt' || !isChannel(facts.channel) || !stamp(facts.occurredAt)
    || (entry.data.status !== 'done' && entry.data.status !== 'in_progress')) return null;
  const receipt = facts as unknown as TradeReceiptFacts;
  return { ...receipt, ...rowMeta(entry, receipt.occurredAt), state: entry.data.status === 'done' ? 'confirmed' : 'in_transit' };
}

function readPlan(entry: Entry) {
  if (!entry.record_id.startsWith(planPrefix)) return null;
  const facts = contentFields(entry.data.content);
  return facts.type === 'trade_plan' && isChannel(facts.channel) ? facts as unknown as TradePlanFacts : null;
}

function readUnclassified(entry: Entry, context: TradeContext): UnclassifiedTrade | null {
  if (entry.data.status !== 'done' || entry.record_id.startsWith('comercio-')) return null;
  const facts = contentFields(entry.data.content);
  const origin = contentFields(facts.origin);
  const destination = contentFields(facts.destination);
  const originId = text(origin.city_id);
  const targetId = text(destination.city_id);
  const from = context.cities.find((city) => city.record_id === originId);
  const to = context.cities.find((city) => city.record_id === targetId);
  if ((!from && !to) || (from && to)) return null;
  const other = from ? destination : origin;
  const name = text(other.owner);
  const occurred = stamp(facts.arrival_observed_at) ?? stamp(facts.arrival_at_observed);
  const evidence = text(facts.arrival_evidence) ?? text(facts.delivery_evidence);
  const reference = text(facts.game_transport_id ?? facts.movement_id);
  const ownName = context.account.data.player_name ?? context.account.data.alias;
  if (!name || name === ownName || !occurred || !evidence || !reference) return null;
  const match = /^(\d+):(\d+)$/.exec(text(other.coordinates) ?? '');
  const city = text(other.name);
  const known = from ?? to;
  const cargo: Stock = {};
  const saved = contentFields(facts.cargo);
  for (const key of resources) {
    const quantity = saved[key];
    if (typeof quantity === 'number' && Number.isSafeInteger(quantity) && quantity > 0) cargo[key] = quantity;
  }
  if (!hasCargo(cargo)) return null;
  return {
    type: 'unclassified', ...rowMeta(entry, occurred),
    partner: { key: tradePlayerKey(name), name, alliance: text(other.alliance) },
    partnerCity: match && city ? {
      key: 'id:' + String(other.city_id), gameCityId: text(other.city_id), name: city, x: Number(match[1]),
      y: Number(match[2]), observedAt: occurred, needsReview: false,
    } : null,
    ownCity: known ? { id: known.record_id, name: known.data.name ?? known.record_id } : null,
    evidence, reference, direction: from ? 'outgoing' : 'incoming', cargo,
  };
}

export function readConfirmedTradeMovement(entry: Entry, context: TradeContext) {
  const receipt = readReceipt(entry);
  return receipt?.state === 'confirmed' ? receipt : readUnclassified(entry, context);
}

function summarizePlan(entry: Entry, facts: TradePlanFacts, receipts: TradeReceipt[]): TradePlan {
  const outgoing: Stock = {};
  const incoming: Stock = {};
  let inTransit = false;
  for (const receipt of receipts) {
    if (receipt.state === 'in_transit') inTransit = true;
    else sum(receipt.direction === 'outgoing' ? outgoing : incoming, receipt.cargo);
  }
  const remainingOutgoing = left(facts.outgoing, outgoing);
  const remainingIncoming = left(facts.incoming, incoming);
  const completed = !hasCargo(remainingOutgoing) && !hasCargo(remainingIncoming);
  const partial = hasCargo(outgoing) || hasCargo(incoming);
  const state = completed ? 'completed' : entry.data.status === 'cancelled' ? 'cancelled'
    : inTransit ? 'in_transit' : partial ? 'partial' : 'pending';
  return { ...facts, ...rowMeta(entry), state, remainingOutgoing, remainingIncoming };
}

export function readTrade(context: TradeContext, input: TradeQuery) {
  if (input.view === 'directory') return createTradeDirectory(context.account, context.entries).query(input);
  const entries = context.entries.filter((entry) => entry.kind === 'trade');
  if (input.view === 'requests') {
    const directory = createTradeDirectory(context.account, context.entries);
    const requests = entries.flatMap((entry): TradeProfileRequest[] => {
      if (!entry.record_id.startsWith(requestPrefix)) return [];
      const request = contentFields(entry.data.content);
      const name = text(request.name);
      if (request.type !== 'worldlord_request' || !name) return [];
      const profile = directory.findByName(name);
      const ready = profile?.cities.some((city) => !city.needsReview);
      return [{ ...rowMeta(entry), name, state: ready || entry.data.status === 'done' ? 'done' : 'pending' }];
    }).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    const offset = input.offset ?? 0;
    const limit = input.limit ?? 24;
    return { requests: requests.slice(offset, offset + limit), count: requests.length };
  }

  const receipts: TradeReceipt[] = [];
  const plans: { entry: Entry; facts: TradePlanFacts }[] = [];
  const unclassified: UnclassifiedTrade[] = [];
  const receiptsByPlan = new Map<string, TradeReceipt[]>();
  const knownReferences = new Set<string>();
  for (const entry of entries) {
    const receipt = readReceipt(entry);
    if (receipt) {
      receipts.push(receipt);
      if (receipt.channel === 'barter') knownReferences.add(tradeReferenceKey(receipt.reference));
      if (receipt.planId) {
        const group = receiptsByPlan.get(receipt.planId) ?? [];
        group.push(receipt);
        receiptsByPlan.set(receipt.planId, group);
      }
      continue;
    }
    const facts = readPlan(entry);
    if (facts) plans.push({ entry, facts });
    else {
      const movement = readUnclassified(entry, context);
      if (movement) unclassified.push(movement);
    }
  }
  const given: Stock = {};
  const received: Stock = {};
  const records: TradeLedgerItem[] = [];
  let confirmed = 0;
  let openPlans = 0;
  for (const item of [
    ...receipts,
    ...plans.map(({ entry, facts }) => summarizePlan(entry, facts, receiptsByPlan.get(entry.record_id) ?? [])),
    ...unclassified.filter((movement) => !knownReferences.has(tradeReferenceKey(movement.reference))),
  ]) {
    if (input.player_key && item.partner.key !== input.player_key) continue;
    if (input.channel && (item.type === 'unclassified' || item.channel !== input.channel)) continue;
    records.push(item);
    if (item.type === 'trade_receipt' && item.state === 'confirmed') {
      sum(item.direction === 'outgoing' ? given : received, item.cargo);
      confirmed++;
    }
    if (item.type === 'trade_plan' && item.state !== 'completed' && item.state !== 'cancelled') openPlans++;
  }
  records.sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id));
  const offset = input.offset ?? 0;
  const limit = input.limit ?? 24;
  return {
    records: records.slice(offset, offset + limit), count: records.length,
    nextOffset: offset + limit < records.length ? offset + limit : null, given, received, confirmed, openPlans,
  } satisfies TradeLedger;
}

export function outstandingTradeOutgoing(context: TradeContext) {
  const { records } = readTrade(context, { account_id: context.account.record_id, view: 'ledger', limit: context.entries.length }) as TradeLedger;
  const committed = new Map<string, Stock>();
  const sailing = new Map<string, Stock>();
  for (const row of records) {
    if (row.type !== 'trade_receipt' || row.state !== 'in_transit' || row.direction !== 'outgoing' || !row.planId) continue;
    const cargo = sailing.get(row.planId) ?? {};
    sum(cargo, row.cargo);
    sailing.set(row.planId, cargo);
  }
  for (const row of records) {
    if (row.type !== 'trade_plan' || row.state === 'completed' || row.state === 'cancelled') continue;
    const cargo = committed.get(row.ownCity.id) ?? {};
    sum(cargo, left(row.remainingOutgoing, sailing.get(row.id) ?? {}));
    committed.set(row.ownCity.id, cargo);
  }
  return Object.fromEntries(committed);
}

function getOwnCity(context: TradeContext, id: string | null | undefined) {
  if (!id) return null;
  const city = context.cities.find((row) => row.record_id === id);
  if (!city) throw new ToolError('invalid_input', 'La ciudad propia debe pertenecer a la cuenta.');
  return { id, name: city.data.name ?? city.record_id };
}

function getPartnerCity(cities: TradeCity[], key: string | null | undefined) {
  if (!key) return null;
  const city = cities.find((row) => row.key === key);
  if (!city) throw new ToolError('invalid_input', 'Selecciona una ciudad que WORLDLORD haya asociado al jugador.');
  if (city.needsReview) throw new ToolError('invalid_input', 'Hay varias ciudades con ese nombre en la isla. Pide la ficha con su ID para confirmarla.');
  return city;
}

function result(entry: Entry) {
  return { record_id: entry.record_id, revision: entry.revision, updated_at: entry.updated_at, game_action_executed: false };
}

export async function saveTrade(context: TradeContext, action: TradeAction, write: SaveEntry) {
  const find = (id: string) => context.entries.find((row) => row.kind === 'trade' && row.record_id === id);
  if (action.type === 'cancel') {
    const entry = find(action.plan_id);
    if (!entry || !readPlan(entry)) throw new ToolError('not_found', 'No se ha encontrado ese plan de comercio.');
    if (entry.data.status === 'cancelled') return result(entry);
    return result(await write(entry.record_id, action.expected_revision, { status: 'cancelled' }));
  }

  if (action.type === 'request_player') {
    if (tradePlayerKey(action.name) === tradePlayerKey(context.account.data.player_name ?? context.account.data.alias ?? '')) {
      throw new ToolError('invalid_input', 'Usa el listado de ciudades propias para gestionar tu cuenta.');
    }
    const id = await requestRecordId(action.name);
    const existing = find(id);
    if (existing?.data.status === 'pending') return result(existing);
    const facts = { type: 'worldlord_request', name: action.name, server: context.account.data.server_settings?.server_code ?? null };
    return result(await write(id, existing?.revision ?? 0, {
      title: 'WORLDLORD · ' + action.name, content: JSON.stringify(facts), status: 'pending', source: 'Planificación · Comercio',
    }));
  }

  const directory = createTradeDirectory(context.account, context.entries);
  const receiptId = action.type === 'receipt'
    ? await receiptRecordId(action.channel, action.reference)
    : null;
  const existingReceipt = receiptId ? find(receiptId) : undefined;
  const prior = existingReceipt ? readReceipt(existingReceipt) : null;
  const player = directory.find(action.player_key);
  const planEntry = action.type === 'receipt' && action.plan_id ? find(action.plan_id) : undefined;
  const linked = planEntry ? readPlan(planEntry) : null;
  if (action.type === 'receipt' && action.plan_id && (
    !linked || linked.channel !== action.channel || linked.partner.key !== action.player_key
  )) throw new ToolError('invalid_input', 'El plan debe corresponder al jugador y al canal del movimiento.');

  const historic = prior?.partner.key === action.player_key ? prior : null;
  const partner: TradePartner | null = historic?.partner ?? linked?.partner
    ?? (player ? { key: player.key, name: player.name, alliance: player.alliance } : null);
  if (!partner) throw new ToolError('not_found', 'WORLDLORD aún no tiene una ficha para ese jugador.');
  const ownCity = getOwnCity(context, action.own_city_id) ?? linked?.ownCity ?? null;
  const historicCity = historic?.partnerCity ?? linked?.partnerCity;
  const matchingCity = action.partner_city_key && action.partner_city_key === historicCity?.key ? historicCity : null;
  const partnerCity = matchingCity ?? getPartnerCity(player?.cities ?? [], action.partner_city_key) ?? linked?.partnerCity ?? null;
  if (action.channel === 'barter' && action.gold != null) {
    throw new ToolError('invalid_input', 'Registra la contraprestación de un trueque como recursos.');
  }

  if (action.type === 'plan') {
    if (!ownCity || !partnerCity) throw new ToolError('invalid_input', 'Indica ambas ciudades para preparar el intercambio.');
    if (action.channel === 'barter' && partner.alliance && directory.accountAlliance
      && !sameAlliance(partner.alliance, directory.accountAlliance)) {
      throw new ToolError('invalid_input', 'El trueque de alianza requiere que el jugador pertenezca a tu alianza.');
    }
    const outbound = hasCargo(action.outgoing);
    const inbound = hasCargo(action.incoming);
    if ((!outbound && !inbound) || (action.channel === 'shop' && outbound && inbound)) {
      throw new ToolError('invalid_input', 'Indica los recursos de la compra, la venta o el envío que quieres preparar.');
    }
    const id = planRecordId(action.intent_id);
    const facts: TradePlanFacts = {
      type: 'trade_plan', channel: action.channel, partner, partnerCity, ownCity,
      outgoing: action.outgoing, incoming: action.incoming, gold: action.gold ?? null, notes: action.notes ?? '',
    };
    const existing = find(id);
    if (existing) {
      if (sameFacts(contentFields(existing.data.content), facts)) return result(existing);
      throw new ToolError('revision_conflict', 'Ese intento ya contiene un plan. Revisa el historial antes de guardarlo de nuevo.');
    }
    return result(await write(id, 0, {
      title: (action.channel === 'shop' ? inbound ? 'Compra' : 'Venta' : 'Trueque') + ' · ' + partner.name,
      content: JSON.stringify(facts), status: 'pending', source: 'Planificación · Comercio',
    }));
  }

  if (!ownCity && !partnerCity && !linked && action.state === 'in_transit') {
    throw new ToolError('invalid_input', 'Indica la ciudad de un movimiento en tránsito.');
  }
  if (!receiptId) throw new ToolError('invalid_input', 'El movimiento necesita una referencia.');
  if (linked && ((ownCity && ownCity.id !== linked.ownCity.id) ||
    (partnerCity && partnerCity.key !== linked.partnerCity.key))) {
    throw new ToolError('invalid_input', 'Las ciudades del movimiento deben coincidir con las del plan asociado.');
  }
  const facts: TradeReceiptFacts = {
    type: 'trade_receipt', channel: action.channel, partner, partnerCity, ownCity,
    planId: action.plan_id ?? null, direction: action.direction, cargo: action.cargo, gold: action.gold ?? null,
    occurredAt: new Date(action.occurred_at).toISOString(), reference: prior?.reference ?? action.reference, evidence: action.evidence,
  };
  if (existingReceipt && prior?.state === action.state && sameFacts(contentFields(existingReceipt.data.content), facts)) return result(existingReceipt);
  if (existingReceipt && (!prior || existingReceipt.revision !== action.expected_revision)) {
    throw new ToolError('revision_conflict', 'La referencia ya está registrada. Abre el movimiento para conciliarlo.');
  }
  if (prior && (prior.partner.key !== partner.key || prior.direction !== action.direction || prior.channel !== action.channel
    || (prior.planId != null && prior.planId !== facts.planId)
    || (prior.state === 'confirmed' && action.state !== 'confirmed'))) {
    throw new ToolError('invalid_input', 'La referencia debe conservar su contraparte, sentido, plan y confirmación.');
  }
  if (prior?.state === 'in_transit' && action.state === 'confirmed' && action.evidence === prior.evidence) {
    throw new ToolError('invalid_input', 'Adjunta una evidencia de llegada o de transacción al conciliar.');
  }
  return result(await write(receiptId, existingReceipt?.revision ?? 0, {
    title: (action.direction === 'outgoing' ? 'Entrega a ' : 'Recepción de ') + partner.name,
    content: JSON.stringify(facts), status: action.state === 'confirmed' ? 'done' : 'in_progress',
    source: 'Planificación · Comercio · comprobante',
  }));
}
