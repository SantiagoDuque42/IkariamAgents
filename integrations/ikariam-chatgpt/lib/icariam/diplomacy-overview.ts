import type { DashboardState } from './dashboard-types';
import { contentFields, fields, text } from './planning';

const diplomatRecord = 'ops-module-diplomat-v1';
const rosterRecord = 'ops-diplomat-roster-v1';
const culturalRecord = 'ops-diplomat-cultural-v1';

export const contractTypes = {
  garrison: { label: 'Derecho de guarnición', detail: 'Permiso militar referido a una ciudad concreta del otro jugador.' },
  alliance_garrison: { label: 'Guarnición de alianza', detail: 'Permiso de guarnición en una ciudad para los miembros de la alianza.' },
  trade: { label: 'Acuerdo comercial', detail: 'Condiciones del acuerdo entre las partes para comerciar a través de la tienda.' },
  peace: { label: 'Tratado de paz', detail: 'Acuerdo de paz entre alianzas, con sus partes y su vigencia.' },
  non_aggression: { label: 'Pacto de no agresión', detail: 'Compromiso acordado con el alcance y las condiciones que registre DIPLOMAT.' },
  island_coordination: { label: 'Coordinación insular', detail: 'Compromisos sobre una isla, como la coordinación de un templo o una maravilla.' },
  military_support: { label: 'Apoyo militar', detail: 'Compromisos de ayuda con ciudad, vigencia y condiciones acordadas.' },
  other: { label: 'Otros acuerdos', detail: 'Pactos registrados con un alcance específico.' },
} as const;
export type ContractType = keyof typeof contractTypes;
type AgreementType = ContractType | 'cultural';
type AgreementState = 'active' | 'scheduled' | 'review' | 'proposed' | 'expired' | 'revoked';

const aliases: Record<string, AgreementType> = {
  peace_treaty: 'peace',
  alliance_peace: 'peace',
  alliance_peace_treaty: 'peace',
  garrison_right: 'garrison',
  alliance_garrison_right: 'alliance_garrison',
  trade_treaty: 'trade',
  trade_agreement: 'trade',
};
const confirmationSources = new Set(['game', 'accepted_reply', 'user_confirmation']);
const cultureWaiting = new Set(['solicitud enviada', 'respuesta por preparar']);

function diplomacyAlias(value: string) {
  return value.trim().normalize('NFC').toLocaleLowerCase('es');
}

function list(value: unknown) {
  return Array.isArray(value) ? value.map(fields) : [];
}

function date(value: unknown) {
  const raw = text(value);
  return raw && Number.isFinite(Date.parse(raw)) ? raw : null;
}

function number(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function href(value: unknown) {
  const url = text(value);
  return url && URL.canParse(url) && new URL(url).protocol === 'https:' ? url : null;
}

function byPoints(a: { name: string; points: number | null }, b: { name: string; points: number | null }) {
  return (b.points ?? -1) - (a.points ?? -1) || a.name.localeCompare(b.name, 'es');
}

function typeOf(value: unknown): AgreementType {
  const kind = text(value);
  if (kind === 'cultural') return kind;
  if (kind && Object.hasOwn(contractTypes, kind)) return kind as ContractType;
  return kind && Object.hasOwn(aliases, kind) ? aliases[kind] : 'other';
}

function scopeLabel(scope: ReturnType<typeof fields>) {
  const value = text(scope.value);
  if (!value) return null;
  const label = scope.kind === 'city_id' ? 'Ciudad' : scope.kind === 'island' ? 'Isla'
    : scope.kind === 'alliance_id' || scope.kind === 'alliance_tag' ? 'Alianza' : 'Jugador';
  return label + ' ' + value;
}

function counterparty(row: ReturnType<typeof fields>) {
  const party = fields(row.counterparty);
  const scope = fields(row.scope);
  const name = text(row.counterparty) ?? text(party.player_alias) ?? text(party.alias)
    ?? text(party.name) ?? text(party.alliance_tag) ?? scopeLabel(scope);
  const alliance = scope.kind === 'alliance_tag' ? text(scope.value) : text(party.alliance_tag);
  const direct = scope.kind === 'alliance_tag' || scope.kind === 'alliance_id' || party.kind === 'alliance';
  const allianceName = direct ? text(party.alliance_name)
    ?? ((!text(party.player_alias) && !text(party.alias)) ? text(party.name) : null) : null;
  return { name, scope, alliance, direct, allianceName, points: number(party.points) };
}

function agreementState(row: ReturnType<typeof fields>, now: number): AgreementState {
  if (row.status === 'revoked' || row.status === 'cancelled') return 'revoked';
  if (row.status === 'expired') return 'expired';
  if (row.status !== 'confirmed') return 'proposed';

  const evidence = fields(row.evidence);
  const observed = date(evidence.observed_at);
  const starts = date(row.starts_at);
  const ends = date(row.ends_at);
  if (!confirmationSources.has(String(evidence.kind)) || !text(evidence.reference) || !observed || !starts
    || (row.ends_at !== null && (!ends || Date.parse(ends) <= Date.parse(starts)))) return 'review';

  if (ends && now >= Date.parse(ends)) return 'expired';
  if (now < Math.max(Date.parse(starts), Date.parse(observed))) return 'scheduled';
  return 'active';
}

export function buildDiplomacyOverview(data: Pick<DashboardState, 'account' | 'cities' | 'entries'>, now = Date.now()) {
  const accountId = data.account?.record_id;
  const world = text(data.account?.data.world);
  const server = text(data.account?.data.server_settings?.server_code);
  function read(recordId: string) {
    const record = data.entries.find((row) => row.kind === 'note' && row.record_id === recordId && row.account_id === accountId);
    const body = contentFields(record?.data.content);
    if ((body.account_id && body.account_id !== accountId)
      || (body.world && body.world !== world && body.world !== server)) return {};
    return body;
  }

  const overview = read(diplomatRecord);
  const roster = read(rosterRecord);
  const cultural = read(culturalRecord);
  const configuration = fields(overview.config);
  const ownAlias = text(data.account?.data.player_name) ?? text(data.account?.data.alias) ?? text(configuration.alias);
  const tag = text(roster.tag) ?? text(configuration.alliance);
  const allies = list(roster.members).flatMap((member) => {
    const name = text(member.alias);
    if (!name || (ownAlias && diplomacyAlias(name) === diplomacyAlias(ownAlias))
      || !tag || diplomacyAlias(text(member.alliance_tag) ?? '') !== diplomacyAlias(tag)) return [];
    return [{ name, points: number(member.points), rank: number(member.rank), observedAt: date(member.observed_at) }];
  }).sort(byPoints);
  const allyNames = new Set(allies.map((ally) => diplomacyAlias(ally.name)));

  const agreements = list(overview.agreements).flatMap((entry) => {
    const id = text(entry.id);
    const { name, scope, alliance, allianceName, direct, points } = counterparty(entry);
    if (!id || !name) return [];
    return [{
      id, name, alliance, allianceName, direct, points, type: typeOf(entry.type),
      state: agreementState(entry, now), scope: scopeLabel(scope),
      start: date(entry.starts_at), end: date(entry.ends_at), terms: text(entry.terms),
      evidence: text(fields(entry.evidence).reference),
    }];
  }).sort((a, b) => Number(b.state === 'active') - Number(a.state === 'active') || a.name.localeCompare(b.name, 'es'));
  const activeCultural = agreements.filter((entry) => entry.type === 'cultural' && entry.state === 'active');
  const activeCulturalNames = new Set(activeCultural.map((entry) => diplomacyAlias(entry.name)));
  const candidates = list(cultural.contacts).flatMap((entry) => {
    const name = text(entry.alias);
    if (!name || activeCulturalNames.has(diplomacyAlias(name))) return [];
    const status = text(entry.status);
    return [{
      name, alliance: text(entry.alliance_tag), points: number(entry.points),
      order: number(entry.order), status: status && diplomacyAlias(status) === 'aceptado' ? 'Aceptación por comprobar' : status ?? 'Estado pendiente',
      contact: date(entry.last_contact_at), review: date(entry.next_review_at),
    }];
  }).sort((a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER));

  const relationships = new Map<string, { name: string; alliance: string | null; points: number | null; player: boolean; labels: Set<string> }>();
  const allianceConnections = new Map<string, AllianceConnection>();
  const candidateByName = new Map(candidates.map((entry) => [diplomacyAlias(entry.name), entry]));
  function addRelationship(entry: { name: string; alliance: string | null; points: number | null; direct?: boolean }, label: string) {
    const key = diplomacyAlias(entry.name);
    if (!entry.direct && (allyNames.has(key) || (ownAlias && key === diplomacyAlias(ownAlias)))) return;
    const identity = entry.direct ? 'alliance:' + key : 'player:' + key;
    const previous = relationships.get(identity);
    if (previous) previous.labels.add(label);
    else {
      const candidate = entry.direct ? null : candidateByName.get(key);
      relationships.set(identity, {
        name: entry.name, alliance: entry.alliance ?? candidate?.alliance ?? null,
        points: entry.points ?? candidate?.points ?? null, player: !entry.direct, labels: new Set([label]),
      });
    }
  }
  function addAllianceConnection(entry: {
    name: string; alliance: string | null; direct?: boolean; allianceName?: string | null;
  }, label: string) {
    const alliance = entry.alliance ?? (!entry.direct ? candidateByName.get(diplomacyAlias(entry.name))?.alliance : null);
    if (!alliance || (tag && diplomacyAlias(alliance) === diplomacyAlias(tag))) return;
    const player = entry.direct ? null : entry.name;
    const key = JSON.stringify([diplomacyAlias(alliance), player && diplomacyAlias(player), label]);
    allianceConnections.set(key, { tag: alliance, allianceName: entry.allianceName ?? null, player, label });
  }
  for (const entry of agreements) {
    if (entry.state !== 'active') continue;
    const label = entry.type === 'cultural' ? 'Tratado cultural' : contractTypes[entry.type].label;
    addRelationship(entry, label);
    addAllianceConnection(entry, label);
  }
  for (const thread of list(overview.threads)) {
    const { name, ...party } = counterparty(thread);
    if (name && (thread.state === 'sent' || thread.state === 'answer_due')
      && (date(thread.last_contact_at) || text(fields(thread.evidence).reference))) {
      addRelationship({ name, ...party }, 'Contacto abierto');
      addAllianceConnection({ name, ...party }, 'Contacto abierto');
    }
  }
  for (const candidate of candidates) {
    if (cultureWaiting.has(diplomacyAlias(candidate.status)) && candidate.contact) {
      addRelationship(candidate, 'Seguimiento cultural');
      addAllianceConnection(candidate, 'Seguimiento cultural');
    }
  }

  const museums = data.cities.flatMap((city) => {
    const level = number(city.data.buildings?.museo);
    return level != null && level > 0 ? [{
      name: city.data.name ?? city.record_id, id: city.record_id, level,
      observedAt: date(city.data._field_observed_at?.['buildings.museo']),
    }] : [];
  });
  return {
    alliance: text(roster.name) ?? tag, tag, rosterAt: date(roster.observed_at), rosterSource: href(roster.source_url), allies,
    culturalSource: href(cultural.source_url) ?? href(fields(configuration.cultural_tracker).spreadsheet_url),
    culturalAt: date(cultural.modified_at), candidates, museums, activeCultural,
    relationships: [...relationships.values()].map(({ labels, ...entry }) => ({ ...entry, labels: [...labels] })).sort(byPoints),
    allianceConnections: [...allianceConnections.values()],
    contracts: agreements.filter((entry) => entry.type !== 'cultural'),
    otherCultural: agreements.filter((entry) => entry.type === 'cultural' && entry.state !== 'active'),
  };
}

export type AllianceConnection = { tag: string; allianceName: string | null; player: string | null; label: string };
export type DiplomacyOverview = ReturnType<typeof buildDiplomacyOverview>;
