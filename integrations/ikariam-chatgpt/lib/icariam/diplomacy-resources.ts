import { controlId, readGameResourceMovements, reportPrefix, resources } from '../../plugin-src/skills/operativo-diplomat-drive/scripts/recursos-por-jugador.mjs';
import type { ResourceLogEvent } from '../../plugin-src/skills/operativo-diplomat-drive/scripts/recursos-por-jugador.mjs';
import type { Stock } from './dashboard-types';
import { contentFields, fields, text } from './planning';
import { createTradeDirectory, tradePlayerKey } from './trade-directory';
import { readConfirmedTradeMovement, tradeReferenceKey } from './trade-store';
import type { TradeContext } from './trade-store';
import type { TradeDirection, TradePartner, TradeQuery } from './trade-types';

type Source = 'log' | 'sheet' | 'commerce' | 'census';
const censusId = reportPrefix + 'censo-v1';
type Town = { id: string | null; name: string };
type CensusOwner = { partner: TradePartner; eventKeys: Set<string> | null };
type Movement = {
  id: string;
  date: string;
  direction: TradeDirection;
  cargo: Stock;
  ownCity: Town | null;
  otherCity: Town | null;
  partner: TradePartner | null;
  conflict: boolean;
  occupiedCity: boolean;
  sources: Source[];
  eventKey?: string;
  reference?: string;
  priority: number;
  seenAt: string;
};
type PlayerMovement = Pick<Movement, 'id' | 'date' | 'direction' | 'cargo' | 'ownCity' | 'otherCity' | 'sources'>;
type Coverage = {
  logAt: string | null;
  sheetAt: string | null;
  sheetFrom: string | null;
  sheetThrough: string | null;
  sheetUrl: string | null;
  pending: number;
};
export type ResourcePartners = { partners: TradePartner[]; coverage: Coverage };
export type PlayerResources = {
  given: Stock; received: Stock; count: number; records: PlayerMovement[];
  outgoingCount: number; incomingCount: number; coverage: Coverage;
};

function stamp(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}

function cargoOf(raw: unknown) {
  const cargo: Stock = {};
  const data = fields(raw);
  for (const resource of resources) {
    const count = data[resource];
    if (typeof count === 'number' && Number.isSafeInteger(count) && count > 0) cargo[resource] = count;
  }
  return cargo;
}

function playerNameKey(value: string) {
  return value.trim().normalize('NFC').toLocaleLowerCase('es');
}

function cityNameKey(value: string | undefined) {
  return value?.trim().normalize('NFC') ?? '';
}

function referenceId(reference: string, direction: TradeDirection, shop = false) {
  const namespace = /^[a-f0-9]{20}$/.test(reference) ? 'event' : shop ? 'shop' : 'transport';
  return namespace + ':' + direction + ':' + reference;
}

function join(a: Movement, b: Movement): Movement {
  const preferA = a.priority > b.priority || (a.priority === b.priority && Date.parse(a.seenAt) >= Date.parse(b.seenAt));
  const [base, extra] = preferA ? [a, b] : [b, a];
  const conflict = a.conflict || b.conflict || Boolean(a.partner && b.partner
    && playerNameKey(a.partner.key) !== playerNameKey(b.partner.key));
  // An identified link must survive a partial row from the other source.
  return { ...base, eventKey: base.eventKey ?? extra.eventKey, reference: base.reference ?? extra.reference,
    ownCity: base.ownCity?.id ? base.ownCity : extra.ownCity ?? base.ownCity,
    otherCity: base.otherCity?.id ? base.otherCity : extra.otherCity ?? base.otherCity,
    partner: conflict ? null : base.partner ?? extra.partner,
    conflict, occupiedCity: a.occupiedCity || b.occupiedCity, sources: [...new Set([...a.sources, ...b.sources])],
  };
}

function signature(row: Movement) {
  if (!row.ownCity?.id || !row.otherCity) return null;
  return JSON.stringify([row.direction, Math.floor(Date.parse(row.date) / 60000), row.ownCity.id,
    resources.map(resource => row.cargo[resource] ?? 0)]);
}

function sameDelivery(a: Movement, b: Movement) {
  if (a.eventKey && b.eventKey && a.eventKey !== b.eventKey) return false;
  if (a.reference && b.reference && a.reference !== b.reference) return false;
  if (a.otherCity?.id && b.otherCity?.id) return a.otherCity.id === b.otherCity.id;
  const name = cityNameKey(a.otherCity?.name);
  return Boolean(name && name === cityNameKey(b.otherCity?.name));
}

function reconcile(movements: Movement[]) {
  const exact = new Map<string, Movement>();
  for (const row of movements) {
    const previous = exact.get(row.id);
    exact.set(row.id, previous ? join(previous, row) : row);
  }
  const direct = new Map<string, Movement[]>();
  const notices = new Map<string, Movement[]>();
  for (const row of exact.values()) {
    const key = signature(row);
    if (!key) continue;
    const target = row.priority >= 2 ? direct : notices;
    const rows = target.get(key) ?? [];
    rows.push(row);
    target.set(key, rows);
  }
  let ambiguous = 0;
  for (const [key, rows] of notices) {
    const candidates = direct.get(key);
    if (!candidates) continue;
    for (const notice of rows) {
      const matches = candidates.filter(row => sameDelivery(notice, row));
      if (!matches.length) continue;
      const [match] = matches;
      if (matches.length === 1 && rows.filter(row => sameDelivery(row, match)).length === 1) {
        exact.set(match.id, { ...join(match, notice), id: match.id });
      } else {
        // Keep the identified deliveries while the extra notices await a link.
        ambiguous++;
      }
      exact.delete(notice.id);
    }
  }
  return { rows: [...exact.values()].filter(row => !row.occupiedCity), ambiguous };
}

function archiveEvent(raw: unknown): ResourceLogEvent | null {
  const event = fields(raw);
  const key = text(event.key);
  const at = stamp(event.at);
  const ownId = text(event.ownId);
  const ownName = text(event.ownName);
  const otherName = text(event.otherName);
  const cargo = cargoOf(event.cargo);
  if (!key || !/^[a-f0-9]{20}$/.test(key) || !at || !ownId || !ownName || !otherName
    || !Object.keys(cargo).length || (event.direction !== 'incoming' && event.direction !== 'outgoing')) return null;
  return { key, at, direction: event.direction, ownId, ownName, otherName, otherId: text(event.otherId), cargo };
}

function readCensusOwners(context: TradeContext, server: string | null, ownAlias: string) {
  const { account, entries } = context;
  const catalogue = contentFields(entries.find(entry => entry.kind === 'note' && entry.record_id === 'ops-alliance-drive-catalog-v1')?.data.content);
  const census = contentFields(entries.find(entry => entry.kind === 'report' && entry.record_id === censusId
    && entry.data.status === 'done')?.data.content);
  const owners = new Map<string, CensusOwner | null>();
  const known = Array.isArray(catalogue.files) && catalogue.files.some(file => {
    const source = fields(file);
    return source.id === census.sheetId && source.kind === 'censo de Atlas';
  });
  if (!known || !server || census.type !== 'diplomacy_resource_city_index' || census.server !== server
    || census.accountId !== account.record_id || !Array.isArray(census.cities)) return owners;
  for (const raw of census.cities) {
    const row = fields(raw);
    const city = text(row.city);
    const name = text(row.player);
    if (!city || !name || playerNameKey(name) === ownAlias || row.unique !== true
      || typeof row.row !== 'number' || !Number.isSafeInteger(row.row) || row.row <= 1 || !stamp(row.observedAt)) continue;
    if (row.eventKeys !== undefined && !Array.isArray(row.eventKeys)) continue;
    const eventKeys = Array.isArray(row.eventKeys) ? new Set(row.eventKeys.filter((key): key is string =>
      typeof key === 'string' && /^[a-f0-9]{20}$/.test(key))) : null;
    const key = cityNameKey(city);
    if (owners.has(key)) owners.set(key, null);
    else owners.set(key, { partner: { key: tradePlayerKey(name), name, alliance: text(row.alliance) }, eventKeys });
  }
  return owners;
}

export function readDiplomacyResources(context: TradeContext, input: TradeQuery) {
  const { account, cities } = context;
  const server = text(account.data.server_settings?.server_code);
  const world = account.data.world;
  const ownAlias = playerNameKey(account.data.player_name ?? account.data.alias ?? '');
  const ownTowns = new Map(cities.map(city => [city.record_id, city.data.name ?? city.record_id]));
  const entries = context.entries.filter(entry => entry.account_id === account.record_id);
  const config = contentFields(entries.find(entry => entry.kind === 'note' && entry.record_id === 'ops-module-mayor-v1')?.data.content);
  const sheetId = text(fields(fields(config.city_news).drive).spreadsheet_id);
  const control = entries.find(entry => entry.kind === 'report' && entry.record_id === controlId && entry.data.status === 'done');
  const archive = contentFields(control?.data.content);
  const isWorkbook = (body: ReturnType<typeof fields>) => Boolean(sheetId && body.sheetId === sheetId
    && body.accountId === account.record_id && (body.world === world || body.world === server));
  const sheet = isWorkbook(archive) && archive.type === 'diplomacy_resource_coverage' ? archive : {};
  const links = new Map<string, string | null>();
  for (const entry of entries) {
    if (entry.kind !== 'report' || !entry.record_id.startsWith('ops-estado-intendente-') || entry.data.status !== 'done') continue;
    const body = contentFields(entry.data.content);
    if (body.account_id !== account.record_id || (body.world !== world && body.server_code !== server)
      || !Array.isArray(body.movimientos_vinculados)) continue;
    for (const pair of body.movimientos_vinculados) {
      if (!Array.isArray(pair) || !/^[a-f0-9]{20}$/.test(pair[0]) || !/^\d{1,20}$/.test(pair[1])) continue;
      const reference = tradeReferenceKey(String(pair[1]));
      if (!links.has(pair[0])) links.set(pair[0], reference);
      else if (links.get(pair[0]) !== reference) links.set(pair[0], null);
    }
  }

  const movements: Movement[] = [];
  const confirmedOwners = new Map<string, TradePartner | null>();
  function rememberOwner(id: string | null | undefined, partner: TradePartner) {
    if (!id) return;
    if (!confirmedOwners.has(id)) confirmedOwners.set(id, partner);
    else if (playerNameKey(confirmedOwners.get(id)?.key ?? '') !== playerNameKey(partner.key)) confirmedOwners.set(id, null);
  }
  for (const entry of entries) {
    if (entry.kind !== 'trade' && !(entry.kind === 'report' && entry.record_id.startsWith('transporte-'))) continue;
    const movement = readConfirmedTradeMovement(entry, context);
    if (!movement || playerNameKey(movement.partner.name) === ownAlias) continue;
    const cargo = cargoOf(movement.cargo);
    if (!Object.keys(cargo).length) continue;
    const partnerCity = movement.partnerCity;
    const body = movement.type === 'unclassified' ? contentFields(entry.data.content) : {};
    const remote = fields(movement.direction === 'outgoing' ? body.destination : body.origin);
    const otherId = partnerCity?.gameCityId ?? text(remote.city_id);
    const otherName = partnerCity?.name ?? text(remote.name);
    if (otherId && ownTowns.has(otherId)) continue;
    const reference = tradeReferenceKey(movement.reference);
    const fromCommerce = movement.type === 'trade_receipt';
    const eventKey = /^[a-f0-9]{20}$/.test(reference) ? reference : undefined;
    rememberOwner(otherId, movement.partner);
    movements.push({
      id: referenceId((eventKey ? links.get(eventKey) : null) ?? reference, movement.direction, fromCommerce && movement.channel === 'shop' && !eventKey),
      date: movement.date, direction: movement.direction, ownCity: movement.ownCity,
      otherCity: otherName ? { id: otherId, name: otherName } : null,
      cargo, partner: movement.partner, conflict: false, occupiedCity: remote.relationship === 'occupied',
      sources: [fromCommerce ? 'commerce' : 'log'],
      priority: fromCommerce ? 2 : 3, eventKey, reference: eventKey ? undefined : reference, seenAt: entry.updated_at,
    });
  }

  const directory = createTradeDirectory(account, entries);
  const censusOwners = readCensusOwners({ ...context, entries }, server, ownAlias);
  function append(event: ResourceLogEvent, source: 'log' | 'sheet', seenAt: string) {
    if (!ownTowns.has(event.ownId) || (event.otherId && ownTowns.has(event.otherId))) return;
    const otherId = event.otherId;
    const match = otherId ? directory.findByCityId(otherId) : null;
    const censusOwner = censusOwners.get(cityNameKey(event.otherName));
    const census = censusOwner && (!censusOwner.eventKeys || censusOwner.eventKeys.has(event.key))
      && !(otherId && confirmedOwners.has(otherId)) ? censusOwner.partner : null;
    const partner = otherId && confirmedOwners.has(otherId) ? confirmedOwners.get(otherId) ?? null : match ?? census;
    const reference = links.get(event.key) ?? undefined;
    movements.push({
      id: referenceId(reference ?? event.key, event.direction), date: event.at, direction: event.direction,
      cargo: event.cargo, ownCity: { id: event.ownId, name: event.ownName },
      otherCity: { id: event.otherId, name: event.otherName }, partner,
      conflict: false, occupiedCity: false, sources: census && !match ? [source, 'census'] : [source],
      eventKey: event.key, reference, priority: source === 'log' ? 1 : 0, seenAt,
    });
  }
  const ownCities = [...ownTowns].map(([id, name]) => ({ id, name }));
  const timeZone = account.data.time_zone ?? 'Europe/Madrid';
  let logAt: string | null = null;
  for (const entry of entries) {
    if (entry.kind !== 'report' || entry.data.status !== 'done') continue;
    const body = contentFields(entry.data.content);
    if (entry.record_id.startsWith(reportPrefix) && body.type === 'diplomacy_resource_events' && isWorkbook(body)) {
      for (const row of Array.isArray(body.events) ? body.events : []) {
        const event = archiveEvent(row);
        if (event) append(event, 'sheet', entry.data.observed_at ?? entry.updated_at);
      }
    } else if (entry.record_id.startsWith('ops-mayor-noticias-')) {
      if ((body.account_id ?? body.cuenta) !== account.record_id || ((body.world ?? body.mundo) !== world
        && (body.server_code ?? body.servidor) !== server)) continue;
      const date = stamp(entry.data.observed_at);
      if (date && (!logAt || Date.parse(date) > Date.parse(logAt))) logAt = date;
      if (!Array.isArray(body.filas)) continue;
      for (const event of readGameResourceMovements(body.filas, ownCities, timeZone)) append(event, 'log', date ?? entry.updated_at);
    }
  }

  const { rows, ambiguous } = reconcile(movements);
  const coverage: Coverage = {
    logAt, sheetAt: sheet.type ? stamp(control?.data.observed_at) : null,
    sheetFrom: stamp(sheet.first), sheetThrough: stamp(sheet.last),
    sheetUrl: sheet.type && sheetId && /^[\w-]{12,128}$/.test(sheetId)
      ? 'https://docs.google.com/spreadsheets/d/' + sheetId + '/edit' : null,
    pending: ambiguous + rows.filter(row => !row.partner).length,
  };
  if (!input.player_key) {
    const partners = new Map<string, TradePartner>();
    for (const { partner } of rows) if (partner) partners.set(playerNameKey(partner.key), partner);
    return { partners: [...partners.values()].sort((a, b) => a.name.localeCompare(b.name, 'es')), coverage } satisfies ResourcePartners;
  }

  const given: Stock = {};
  const received: Stock = {};
  let outgoingCount = 0;
  let incomingCount = 0;
  const key = playerNameKey(input.player_key);
  const selected = rows.filter(row => row.partner && playerNameKey(row.partner.key) === key)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || a.id.localeCompare(b.id));
  for (const row of selected) {
    const totals = row.direction === 'outgoing' ? given : received;
    for (const resource of resources) {
      if (row.cargo[resource]) totals[resource] = (totals[resource] ?? 0) + row.cargo[resource]!;
    }
    if (row.direction === 'outgoing') outgoingCount++;
    else incomingCount++;
  }
  const offset = input.offset ?? 0;
  const records = selected.slice(offset, offset + (input.limit ?? 24))
    .map(({ id, date, direction, cargo, ownCity, otherCity, sources }) => ({ id, date, direction, cargo, ownCity, otherCity, sources }));
  return { given, received, count: selected.length, records, outgoingCount, incomingCount, coverage } satisfies PlayerResources;
}
