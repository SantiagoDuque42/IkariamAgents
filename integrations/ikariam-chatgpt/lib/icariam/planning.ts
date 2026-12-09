import type { BarbarianCampaign } from './barbarian-campaign.mjs';
import type { City, Coordinate, JournalEntry, LedgerRecord, PlanStatus, Stock } from './dashboard-types';
import { storageBuildingKey, storageBuildingKeys, storageBuildingLimit } from '../../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';

export const configRecordId = 'ops-config-v1';
export const planningBoardId = 'planning-board-v1';
export const defaultWineReserve = { days: 7, minimum: 5000 };
export const wineReserveDayRange = { min: 1, max: 30 };
export const PREMIUM_TRADER_ID = 'premium-mercader';
export const PREMIUM_TRADER_TITLE = 'Premium - Mercader';

export function wineReserveTarget(protectedStock: number, netPerHour: number, days: number, minimum: number) {
  return Math.max(protectedStock + minimum, Math.ceil(Math.max(0, -netPerHour) * days * 24));
}

export type PlanningQueueItem = {
  building: string; level: number; rank: number; phase: 'active' | 'queued';
  cost: Stock; startsAt: string | null; endsAt: string | null;
};
export type GrowthPlan = {
  id: string; cityId: string; title: string; status: PlanStatus;
  targetLevels: Record<string, number>; observedLevels: Record<string, number>;
  queue: PlanningQueueItem[]; queueSlots: { occupied: number; total: number } | null;
  nextBuilding: string | null; nextLevel: number | null; priorityBuildings: string[]; observedAt: string | null;
  shipments: { id: string; originCityId: string; cargo: Stock; arrivalAt: string | null }[];
};
type BarbarianOperation = {
  observedAt: string; originCityId: string; status: 'issued' | 'returned'; cargo: Stock | null;
};
export type BarbarianVillage = {
  key: string; coordinates: Coordinate; islandName: string | null; cityIds: string[];
  name: string | null; level: number | null; observedAt: string | null;
  enabled: boolean; originCityId: string | null; islandId: string | null;
  lastOperation: BarbarianOperation | null;
  campaign: BarbarianCampaign | null; campaignRevision: number;
};
export type PvpPlan = {
  id: string; title: string; targetPlayer: string; targetCity: string; coordinates: Coordinate | null;
  originCityId: string | null; objective: string; status: 'draft' | 'planned' | 'paused' | 'done';
};
export type PlanningSubplan = {
  id: string; cityId: string; title: string;
  status: 'pending' | 'in_progress' | 'done' | 'cancelled';
  building: string | null; fromLevel: number | null; toLevel: number | null; notes?: string;
};
export type SpecificBuildingUpgrade = { building: string; fromLevel: number; toLevel: number };
export type PremiumTraderPlan = {
  cityId: string; enabled: boolean; targetFraction: number; building: string; level: number | null;
};
export type RecurringPlanId = 'piracy' | 'projection_theater';
export type RecurringPlan = {
  enabled: boolean; cityName: string | null; observedAt: string | null;
  status: string | null; outcome: string | null; nextAvailableAt: string | null;
};
export type PlanningState = {
  revision: string; focusCityId: string | null; growthPlans: GrowthPlan[];
  specificUpgrades: Record<string, SpecificBuildingUpgrade>;
  storageExceptions: Record<string, unknown>;
  premiumTrader: PremiumTraderPlan | null;
  recurringPlans: Record<RecurringPlanId, RecurringPlan | null>;
  wineReserveDays: number; wineReserveMinimum: number; wineReserveAbsolute: boolean;
  villages: BarbarianVillage[]; pvpPlans: PvpPlan[]; subplans: PlanningSubplan[];
};
export type PlanningAction =
  | { type: 'set_focus'; cityId: string | null }
  | { type: 'set_premium_trader'; enabled: boolean }
  | { type: 'set_building_upgrade'; cityId: string; upgrade: { building: string; expectedLevel: number } | null }
  | { type: 'set_operational_deadline'; milestoneId: string; dueAt: string | null }
  | { type: 'set_wine_target'; days: number; minimum: number }
  | { type: 'set_pve_target'; islandKey: string; enabled: boolean; originCityId: string | null }
  | { type: 'start_barbarian_campaign'; islandKey: string; baseCityId: string; expectedCampaignRevision: number }
  | { type: 'pause_barbarian_campaign'; islandKey: string; expectedCampaignRevision: number }
  | { type: 'save_pvp'; plan: Omit<PvpPlan, 'id'> & { id?: string } }
  | { type: 'delete_pvp'; id: string }
  | { type: 'save_subplan'; subplan: Omit<PlanningSubplan, 'id'> & { id?: string } }
  | { type: 'delete_subplan'; id: string };

type Fields = Record<string, unknown>;
type Entry = LedgerRecord<JournalEntry>;
type CityRecord = LedgerRecord<City>;
const materials = ['wood', 'wine', 'marble', 'crystal', 'sulfur'] as const;

export function fields(value: unknown): Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Fields : {};
}
export function contentFields(value: unknown): Fields {
  try {
    return fields(typeof value === 'string' ? JSON.parse(value) : value);
  } catch {
    return {};
  }
}
function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
export function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length ? value.trim() : null;
}
function integer(value: unknown, min = 0, max = 10000): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;
}
function date(value: unknown): string | null {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
}
function stock(value: unknown): Stock {
  const values = fields(value);
  return Object.fromEntries(materials.flatMap((material) => {
    const quantity = integer(values[material], 0, Number.MAX_SAFE_INTEGER);
    return quantity == null ? [] : [[material, quantity]];
  }));
}
function buildingLevels(value: unknown): Record<string, number> {
  const levels: [string, number][] = [];
  for (const [key, raw] of Object.entries(fields(value))) {
    const level = integer(raw);
    if (level != null) levels.push([key, level]);
  }
  return Object.fromEntries(levels);
}
function coordinate(value: unknown): Coordinate | null {
  const record = fields(value);
  const x = integer(record.x, 0, 1000);
  const y = integer(record.y, 0, 1000);
  return x != null && y != null ? { x, y } : null;
}
function coordinateKey(value: unknown): string | null {
  if (typeof value === 'string') {
    const match = /^(\d{1,4}):(\d{1,4})$/.exec(value.trim());
    return match && Number(match[1]) <= 1000 && Number(match[2]) <= 1000 ? `${Number(match[1])}:${Number(match[2])}` : null;
  }
  const coords = coordinate(value);
  return coords ? `${coords.x}:${coords.y}` : null;
}
function newer(next: string | null, previous: string | null) {
  return next != null && (previous == null || Date.parse(next) >= Date.parse(previous));
}
export function getPlanningRecord(entries: Entry[], recordId: string) {
  return entries.find((entry) => entry.kind === 'note' && entry.record_id === recordId);
}

export function normalizedBuilding(building: string) {
  return building.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\b(?:del|de|la)\b/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export function isStockpile(building: string) {
  return /^(?:almacen|dump|stockpile)(?:_\d+)?$/.test(normalizedBuilding(building));
}

function premiumTraderPlan(cities: CityRecord[], preference: Fields): PremiumTraderPlan | null {
  const city = cities.find((item) => item.record_id === preference.city_id);
  if (!city || preference.building !== 'almacen') return null;
  const buildings = city.data.buildings;
  const stockpiles = Object.entries(buildings ?? {}).filter(([key, level]) => isStockpile(key) && level > 0);
  const existing = stockpiles.find(([key]) => key === 'almacen') ?? (stockpiles.length === 1 ? stockpiles[0] : null);
  const target = preference.target_fraction;
  return {
    cityId: city.record_id, enabled: preference.enabled === true,
    targetFraction: typeof target === 'number' && target > 0 && target <= 1 ? target : 0.8,
    building: existing?.[0] ?? 'almacen',
    level: existing?.[1] ?? (buildings && Object.keys(buildings).length && !stockpiles.length ? 0 : null),
  };
}

export function currentBuildingLevel(city: City, building: string) {
  const levels = city.buildings ?? {};
  return Object.hasOwn(levels, building) ? integer(levels[building], 1) : null;
}

function activeBuildingUpgrades(cities: CityRecord[], config: Fields, focusCityId: string | null) {
  const upgrades = fields(config.specific_building_upgrades);
  return Object.fromEntries(cities.flatMap((city): [string, SpecificBuildingUpgrade][] => {
    if (city.record_id === focusCityId) return [];
    const target = fields(upgrades[city.record_id]);
    const building = text(target.building);
    const fromLevel = integer(target.from_level, 1);
    const toLevel = integer(target.to_level, 2);
    const current = building ? currentBuildingLevel(city.data, building) : null;
    return building && fromLevel != null && toLevel === fromLevel + 1 && current != null && current < toLevel
      ? [[city.record_id, { building, fromLevel, toLevel }]] : [];
  }));
}

function growthPlans(cities: CityRecord[], entries: Entry[], construction: Fields, focusCityId: string | null, subplans: PlanningSubplan[]) {
  const projects = new Map<string, GrowthPlan>();
  const priorityProject = fields(construction.priority_project);
  const candidates = entries.filter((entry) => entry.kind === 'plan' && entry.data.status !== 'cancelled').map((entry) => ({
    id: entry.record_id, title: text(entry.data.title), status: entry.data.status ?? 'proposed',
    observedAt: date(entry.data.observed_at), data: contentFields(entry.data.content),
  }));
  const preferredId = text(priorityProject.id);
  if (preferredId && !candidates.some((entry) => entry.id === preferredId)) {
    candidates.push({ id: preferredId, title: null, status: 'pending', observedAt: null, data: { ...priorityProject, project_id: preferredId } });
  }
  const implicitCityIds = new Set(subplans.map((subplan) => subplan.cityId));
  if (focusCityId) implicitCityIds.add(focusCityId);
  for (const cityId of implicitCityIds) {
    if (!candidates.some((entry) => entry.data.project_id === entry.id && entry.data.city_id === cityId && entry.status !== 'done')) {
      const id = `planning-city-${cityId}`;
      candidates.push({ id, title: null, status: 'pending', observedAt: null, data: { project_id: id, city_id: cityId } });
    }
  }

  for (const candidate of candidates) {
    const { data } = candidate;
    const projectCityId = text(data.city_id);
    const city = cities.find((item) => item.record_id === projectCityId);
    if (!city || data.project_id !== candidate.id) continue;

    const targetLevels = buildingLevels(data.target_levels);
    const observedLevels = buildingLevels(data.observed_levels);
    const observationAt = date(data.latest_verified_at) ?? candidate.observedAt;
    for (const [key, level] of Object.entries(city.data.buildings ?? {})) {
      const fieldAt = date(city.data._field_observed_at?.[`buildings.${key}`]);
      if (!(key in observedLevels) || !observationAt || newer(fieldAt, observationAt)) observedLevels[key] = level;
    }
    const rawQueue = array(data.latest_verified_queue);
    const queue = rawQueue.flatMap((raw, index): PlanningQueueItem[] => {
      const item = fields(raw);
      const building = text(item.building) ?? text(item.building_key);
      // EXECUTOR's verified snapshot is ordered from the active job onward.
      // position identifies the building's site, not its rank in the queue.
      const rank = integer(item.rank, 1) ?? index + 1;
      const level = integer(item.level, 1);
      const phase = item.phase;
      if (!building || level == null || (phase !== 'active' && phase !== 'queued')) return [];
      const key = normalizedBuilding(building);
      if (observedLevels[key] >= level) return [];
      return [{ building, rank, level, phase, cost: stock(item.cost), startsAt: date(item.starts_estimated), endsAt: date(item.ends_estimated) }];
    }).sort((a, b) => a.rank - b.rank);
    const slots = fields(data.queue_slots);
    const occupied = integer(slots.occupied);
    const total = integer(slots.total, 1);
    const priorities = array(fields(data.queue).building_priority ?? data.building_priority).flatMap((value) => {
      const id = text(value);
      return id ? [id] : [];
    });
    const priorityBuildings = priorities.length ? priorities : Object.keys(targetLevels);
    const occupiedStorage = storageBuildingKeys(observedLevels);
    for (const item of queue) {
      const key = item.level === 1 && storageBuildingKey(item.building);
      if (key) occupiedStorage.add(key);
    }
    const storageLimit = storageBuildingLimit(fields(fields(construction.storage_buildings).manual_exceptions), city.record_id);
    const nextImprovement = priorityBuildings.map((building) => {
      const queued = queue.filter((item) => normalizedBuilding(item.building) === building).map((item) => item.level);
      return { building, level: Math.max(observedLevels[building] ?? 0, ...queued) + 1, target: targetLevels[building] };
    }).find(({ building, level, target }) => level <= target
      && (level !== 1 || !storageBuildingKey(building) || occupiedStorage.size < storageLimit));
    const shipments = array(data.latest_logistics).flatMap((raw) => {
      const shipment = fields(raw);
      const id = text(shipment.movement_id) ?? text(shipment.receipt);
      const originCityId = text(shipment.origin);
      return id && originCityId && shipment.destination === city.record_id
        ? [{ id, originCityId, cargo: stock(shipment.cargo), arrivalAt: date(shipment.arrival_estimated) }]
        : [];
    });
    projects.set(candidate.id, {
      id: candidate.id, cityId: city.record_id, title: candidate.title ?? `Mejorar ${city.data.name ?? city.record_id}`,
      status: candidate.status, targetLevels, observedLevels, queue, priorityBuildings,
      nextBuilding: nextImprovement?.building ?? null, nextLevel: nextImprovement?.level ?? null,
      queueSlots: occupied != null && total != null && occupied <= total ? { occupied, total } : null,
      observedAt: observationAt, shipments,
    });
  }
  return [...projects.values()].sort((a, b) => Number(b.id === preferredId) - Number(a.id === preferredId)
    || Number(b.cityId === focusCityId) - Number(a.cityId === focusCityId));
}

function findVillageObservations(villages: Map<string, BarbarianVillage>, entries: Entry[]) {
  const byIslandId = new Map<string, string>();
  const applyObservation = (raw: unknown, metadata: { key?: string | null; observedAt?: string | null } = {}) => {
    const row = fields(raw);
    const entityId = text(row.entity_id);
    const islandId = text(row.island_id) ?? /^island:(\d+)$/.exec(entityId ?? '')?.[1] ?? null;
    const key = coordinateKey(row.coord) ?? metadata.key ?? (islandId ? byIslandId.get(islandId) : null);
    const village = key ? villages.get(key) : undefined;
    if (!village) return;
    if (islandId) {
      village.islandId = islandId;
      byIslandId.set(islandId, village.key);
    }
    village.islandName ??= text(row.label);
    const level = integer(row.level ?? row.nivel, 1, 50);
    const observedAt = date(row.observed_at) ?? metadata.observedAt ?? null;
    if (level != null && newer(observedAt, village.observedAt)) {
      village.name = text(row.name ?? row.nombre) ?? (village.level === level ? village.name : null);
      village.level = level;
      village.observedAt = observedAt;
    }
  };

  const simulator = contentFields(getPlanningRecord(entries, 'ops-module-simulador-v1')?.data.content);
  const coverage = fields(fields(simulator.parallel_state).coverage);
  for (const raw of array(coverage.villages_with_registered_level)) applyObservation(raw);

  const observedEntries = entries.filter((entry) => entry.kind === 'report' &&
    /^(?:ops-observation-|general-barbaros-isla-|ops-receipt-|isla-)/.test(entry.record_id));
  for (const entry of observedEntries) {
    if (entry.record_id.startsWith('isla-')) {
      const key = entry.record_id.slice(5).replace('-', ':');
      const village = villages.get(key);
      if (village) village.islandName ??= entry.data.title?.match(/^Isla (.+?) \[/)?.[1] ?? null;
      continue;
    }
    const report = contentFields(entry.data.content);
    if (entry.record_id.startsWith('general-barbaros-isla-')) {
      const island = fields(report.isla);
      const villageData = fields(report.aldea);
      const lastObservation = fields(report.ultima_observacion_pueblo);
      applyObservation({
        coord: island.coord, island_id: island.id, label: island.nombre,
        ...villageData, ...lastObservation,
      }, { observedAt: date(entry.data.observed_at) });
    } else if (entry.record_id.startsWith('ops-observation-')) {
      for (const raw of array(report.barbarian_observations)) applyObservation(raw);
      applyObservation(report.target_village);
    } else if (report.type === 'npc_plunder' && report.phase === 'issued') {
      const key = text(report.destination)?.match(/\[(\d{1,4}:\d{1,4})\]/)?.[1];
      const village = key ? villages.get(key) : undefined;
      const originCityId = text(report.city_id);
      const returned = fields(report.return_verified);
      const observedAt = date(returned.observed_at) ?? date(fields(report.proof).at);
      if (village && observedAt && originCityId && newer(observedAt, village.lastOperation?.observedAt ?? null)) {
        village.lastOperation = {
          originCityId, observedAt,
          status: date(returned.observed_at) ? 'returned' : 'issued',
          cargo: returned.cargo ? stock(returned.cargo) : null,
        };
      }
    }
  }
}

export function barbarianCampaignId(islandKey: string) {
  return `farmeo-barbaros-${islandKey.replace(':', '-')}`;
}

export function findBarbarianCampaignRecord(entries: Entry[], islandKey: string) {
  const plans = entries.filter(entry => entry.kind === 'plan');
  return plans.find(entry => entry.record_id === barbarianCampaignId(islandKey))
    ?? plans.find(entry => {
      const content = contentFields(entry.data.content);
      return content.project_type === 'military_plan' && fields(content.target).target_type === 'npc_barbarian_village'
        && coordinateKey(fields(content.target).coordinates) === islandKey && entry.data.status !== 'cancelled';
    });
}

export function readBarbarianCampaign(record: Entry | undefined, islandKey: string): BarbarianCampaign | null {
  const campaign = fields(contentFields(record?.data.content).barbarian_campaign);
  return campaign.id === record?.record_id && campaign.islandKey === islandKey && text(campaign.baseCityId)
    && integer(campaign.targetLevel, 1, 50) != null && typeof campaign.allowPartial === 'boolean'
    && ['active', 'paused', 'done'].includes(String(campaign.status))
    ? campaign as BarbarianCampaign : null;
}

function barbarianVillages(cities: CityRecord[], entries: Entry[], farming: Fields) {
  const byKey = new Map<string, BarbarianVillage>();
  const knownCities = new Set(cities.map((city) => city.record_id));
  for (const city of cities) {
    const coordinates = coordinate(city.data.coordinates);
    const key = coordinateKey(coordinates);
    if (!coordinates || !key) continue;
    const existing = byKey.get(key);
    if (existing) existing.cityIds.push(city.record_id);
    else byKey.set(key, {
      key, coordinates, islandName: null, cityIds: [city.record_id], name: null, level: null,
      observedAt: null, enabled: false, originCityId: null, islandId: null, lastOperation: null,
      campaign: null, campaignRevision: 0,
    });
  }
  findVillageObservations(byKey, entries);
  const preferred = fields(farming.preferred_origin);
  const preferredTarget = fields(farming.preferred_target);
  const originCity = cities.find((city) => city.record_id === preferred.id);
  const legacyKey = coordinateKey(preferredTarget.coords) ?? coordinateKey(preferred.coords) ?? coordinateKey(originCity?.data.coordinates);
  const explicitTargets = fields(farming.island_targets);
  const useLegacy = !Object.hasOwn(farming, 'island_targets') && farming.enabled === true;
  for (const village of byKey.values()) {
    const setting = fields(explicitTargets[village.key]);
    const fromLegacy = useLegacy && village.key === legacyKey;
    village.islandId ??= text(setting.island_id) ?? (fromLegacy ? text(preferredTarget.island_id ?? preferred.island_id) : null);
    const originCityId = (fromLegacy ? text(preferred.id) : text(setting.origin_city_id)) ?? '';
    village.originCityId = knownCities.has(originCityId) ? originCityId : null;
    village.enabled = fromLegacy || setting.enabled === true;
    const record = findBarbarianCampaignRecord(entries, village.key);
    const campaign = readBarbarianCampaign(record, village.key);
    village.campaignRevision = record?.revision ?? 0;
    if (campaign && village.cityIds.includes(campaign.baseCityId)) {
      village.campaign = campaign;
      village.originCityId = campaign.baseCityId;
      village.enabled = campaign.status === 'active';
    }
  }
  return [...byKey.values()].sort((a, b) => Number(b.enabled) - Number(a.enabled)
    || a.coordinates.x - b.coordinates.x || a.coordinates.y - b.coordinates.y);
}

function boardPlans(board: Fields, ownIds: Set<string>) {
  const pvpPlans = array(board.pvp_plans).flatMap((raw): PvpPlan[] => {
    const item = fields(raw);
    const id = text(item.id);
    const title = text(item.title);
    const status = item.status;
    if (!id || !title || (status !== 'draft' && status !== 'planned' && status !== 'paused' && status !== 'done')) return [];
    const originCityId = text(item.originCityId);
    return [{
      id, title, status, targetPlayer: text(item.targetPlayer) ?? '', targetCity: text(item.targetCity) ?? '',
      coordinates: coordinate(item.coordinates), originCityId: originCityId && ownIds.has(originCityId) ? originCityId : null,
      objective: text(item.objective) ?? '',
    }];
  });
  const subplans = array(board.subplans).flatMap((raw): PlanningSubplan[] => {
    const item = fields(raw);
    const id = text(item.id);
    const cityId = text(item.cityId);
    const title = text(item.title);
    const status = item.status;
    if (!id || !cityId || !ownIds.has(cityId) || !title ||
      (status !== 'pending' && status !== 'in_progress' && status !== 'done' && status !== 'cancelled')) return [];
    return [{
      id, cityId, title, status, building: text(item.building),
      fromLevel: integer(item.fromLevel), toLevel: integer(item.toLevel, 1), notes: text(item.notes) ?? undefined,
    }];
  });
  return { pvpPlans, subplans };
}

function recurringPlans(cities: CityRecord[], entries: Entry[], preferences: Fields, focusCityId: string | null) {
  const recordId = text(fields(preferences.turn_closing).forecast_record_id) ?? 'ops-sim-recurring-actions-v1';
  const forecast = fields(contentFields(getPlanningRecord(entries, recordId)?.data.content).checks);

  function read(id: RecurringPlanId): RecurringPlan | null {
    const config = fields(preferences[id]);
    const planId = text(config.turn_plan_id);
    const plan = entries.find(entry => entry.kind === 'plan' && entry.record_id === planId);
    if (!plan) return null;

    const check = fields(forecast[id]);
    const cityId = text(check.city_id) ?? (id === 'projection_theater' ? focusCityId : null) ?? text(config.preferred_city_id);
    const city = cities.find(item => item.record_id === cityId);
    return {
      enabled: config.enabled === true && !['done', 'cancelled'].includes(plan.data.status ?? ''),
      cityName: city?.data.name ?? null,
      observedAt: date(check.observed_at),
      status: text(check.status),
      outcome: text(check.outcome),
      nextAvailableAt: date(check.next_available_at),
    };
  }

  return { piracy: read('piracy'), projection_theater: read('projection_theater') };
}

export function buildPlanning(cities: CityRecord[], entries: Entry[]): PlanningState {
  const configRecord = getPlanningRecord(entries, configRecordId);
  const boardRecord = getPlanningRecord(entries, planningBoardId);
  const config = contentFields(configRecord?.data.content);
  const board = contentFields(boardRecord?.data.content);
  const preferences = fields(config.account_preferences);
  const construction = fields(preferences.construction);
  const logistics = fields(preferences.logistics);
  const wineReserve = fields(logistics.wine_reserve);
  const ownIds = new Set(cities.map((city) => city.record_id));
  const { pvpPlans, subplans } = boardPlans(board, ownIds);
  const selected = text(construction.priority_city_id);
  const focusCityId = selected && ownIds.has(selected) ? selected : null;
  return {
    revision: `${configRecord?.revision ?? 0}:${boardRecord?.revision ?? 0}`, focusCityId,
    specificUpgrades: activeBuildingUpgrades(cities, construction, focusCityId),
    storageExceptions: fields(fields(construction.storage_buildings).manual_exceptions),
    premiumTrader: premiumTraderPlan(cities, fields(preferences.premium_trader)),
    recurringPlans: recurringPlans(cities, entries, preferences, focusCityId),
    growthPlans: growthPlans(cities, entries, construction, focusCityId, subplans),
    wineReserveDays: integer(wineReserve.target_days, 1, 365) ?? defaultWineReserve.days,
    wineReserveMinimum: integer(wineReserve.minimum_extra, 1, 1000000) ?? defaultWineReserve.minimum,
    wineReserveAbsolute: wineReserve.priority === 'absolute',
    villages: barbarianVillages(cities, entries, fields(preferences.barbarian_farming)),
    pvpPlans, subplans,
  };
}
