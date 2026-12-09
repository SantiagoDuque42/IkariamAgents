import type { Coordinate, DashboardState } from './dashboard-types';
import { contentFields, fields, text } from './planning';

const spyRecordId = 'ops-module-spy-v1';
const archivedStatuses = new Set(['discarded', 'cancelled', 'archived']);
const openSpyMissions = new Set(['manual_pending', 'dispatch_pending', 'issued', 'in_progress', 'outcome_unknown']);

type SpyTarget = {
  id: string;
  player: string;
  city: string;
  cityId: string | null;
  coordinates: Coordinate | null;
  priority: number | null;
  alliance: string | null;
  censusStatus: string | null;
  censusAt: string | null;
  identityAt: string | null;
  verifiedIdentity: boolean;
  diplomacyReview: boolean;
  nextCheck: string | null;
  archived: boolean;
  reason: string | null;
};

function list(value: unknown) {
  return Array.isArray(value) ? value.map(fields) : [];
}

function date(value: unknown) {
  const stamp = text(value);
  return stamp && Number.isFinite(Date.parse(stamp)) ? stamp : null;
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function coordinates(value: unknown): Coordinate | null {
  const pair = /^\[?(\d{1,3}):(\d{1,3})\]?$/.exec(text(value) ?? '');
  return pair ? { x: Number(pair[1]), y: Number(pair[2]) } : null;
}

function link(value: unknown) {
  const href = text(value);
  if (!href || !URL.canParse(href)) return null;
  return new URL(href).protocol === 'https:' ? href : null;
}

function targetsFor(values: unknown): SpyTarget[] {
  return list(values).flatMap((target): SpyTarget[] => {
    const id = text(target.id);
    const player = text(target.player_alias);
    const city = text(target.city_name);
    if (!id || !player || !city) return [];
    const source = fields(target.source);
    const cityId = text(target.city_id);
    const identityAt = date(target.target_observed_at);
    const status = text(target.status);
    return [{
      id, player, city, cityId, identityAt, coordinates: coordinates(target.island),
      priority: count(target.priority), alliance: text(target.alliance_label),
      censusStatus: text(target.census_status), censusAt: date(source.census_at),
      verifiedIdentity: Boolean(cityId && identityAt && text(target.target_source_ref) && status !== 'resolve_identity'),
      diplomacyReview: status === 'diplomacy_review'
        || (typeof target.diplomacy_review_pending === 'boolean' ? target.diplomacy_review_pending : target.diplomacy_review === true),
      nextCheck: text(target.next_check),
      archived: target.source_present === false || (status != null && archivedStatuses.has(status)),
      reason: text(target.reason),
    }];
  }).sort((a, b) => Number(a.archived) - Number(b.archived)
    || (a.priority ?? Number.MAX_SAFE_INTEGER) - (b.priority ?? Number.MAX_SAFE_INTEGER));
}

export function buildSpyOverview(data: Pick<DashboardState, 'account' | 'cities' | 'entries'>) {
  const record = data.entries.find((item) => item.kind === 'note' && item.record_id === spyRecordId
    && item.account_id === data.account?.record_id);
  const saved = contentFields(record?.data.content);
  const state = fields(saved.state);
  const targets = targetsFor(state.targets);
  const source = fields(saved.candidate_source);
  const originById = new Map(data.cities.map((city) => [city.record_id, city.data.name ?? city.record_id]));

  function destination(row: Record<string, unknown>) {
    const cityId = text(row.city_id);
    const alias = text(row.player_alias);
    const match = cityId && alias ? targets.find((target) => target.cityId === cityId && target.player === alias) : null;
    return { city: text(row.city_name) ?? match?.city ?? null, cityId, alias };
  }

  const missions = list(state.missions).flatMap((mission) => {
    const id = text(mission.id);
    if (!id) return [];
    const originId = text(mission.origin_city_id);
    const status = text(mission.status);
    const risk = mission.displayed_risk;
    return [{
      id, ...destination(mission), name: text(mission.mission) ?? text(mission.fact) ?? 'Misión de espionaje',
      status, inProgress: status != null && openSpyMissions.has(status),
      origin: originId ? originById.get(originId) ?? null : null,
      startedAt: date(mission.started_at), finishedAt: date(mission.finished_at), eta: date(mission.report_eta),
      risk: typeof risk === 'number' && risk >= 0 && risk <= 100 ? risk : null,
      outcome: text(mission.outcome), evidence: text(mission.result_source_ref),
    }];
  }).sort((a, b) => Number(b.inProgress) - Number(a.inProgress)
    || (Date.parse(b.finishedAt ?? b.startedAt ?? '') || 0) - (Date.parse(a.finishedAt ?? a.startedAt ?? '') || 0));

  const reports = list(state.reports).flatMap((report) => {
    const id = text(report.id);
    if (!id) return [];
    return [{
      id, ...destination(report), observedAt: date(report.observed_at), source: text(report.source_ref),
      name: text(report.mission) ?? 'Informe de espionaje',
      facts: Object.entries(fields(report.facts)).filter(([, value]) => value != null),
    }];
  }).sort((a, b) => (Date.parse(b.observedAt ?? '') || 0) - (Date.parse(a.observedAt ?? '') || 0));

  const hideoutsByCity = new Map(list(state.hideouts).flatMap((item) => {
    const id = text(item.city_id);
    return id ? [[id, item] as const] : [];
  }));
  const hideouts = data.cities.map((city) => {
    const observed = hideoutsByCity.get(city.record_id) ?? {};
    const spyLevel = count(observed.level);
    const spyDate = date(observed.level_observed_at);
    const cityLevel = count(city.data.buildings?.escondite);
    const cityDate = date(city.data._field_observed_at?.['buildings.escondite']);
    const useCity = cityLevel != null && (spyLevel == null || (cityDate != null && (!spyDate || Date.parse(cityDate) >= Date.parse(spyDate))));
    return {
      id: city.record_id, city: city.data.name ?? city.record_id, coordinates: city.data.coordinates,
      level: useCity ? cityLevel : spyLevel,
      levelAt: useCity ? cityDate : spyDate,
      countAt: date(observed.spies_observed_at),
      atHome: count(observed.spies_at_home),
      inDefense: count(observed.assigned_defense),
      deployed: count(observed.spies_deployed ?? observed.spies_on_mission),
      capacity: count(observed.capacity),
    };
  });

  return {
    updatedAt: date(record?.data.observed_at) ?? date(record?.updated_at),
    source: { name: text(source.sheet_name), url: link(source.url), importedAt: date(source.last_imported_at) },
    targets, missions, reports, hideouts,
  };
}

export type SpyOverview = ReturnType<typeof buildSpyOverview>;
