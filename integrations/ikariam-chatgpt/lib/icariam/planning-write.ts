import { z } from 'zod';
import { storageBuildingKey, storageBuildingKeys, storageBuildingLimit } from '../../plugin-src/skills/operativo-planificacion/scripts/plan-operativo.mjs';
import { CAMPAIGN_LIMIT, draftBarbarianCampaign } from './barbarian-campaign.mjs';
import type { BarbarianCampaign } from './barbarian-campaign.mjs';
import type { Account, City, JournalEntry, LedgerRecord } from './dashboard-types';
import { ENTRY_CONTENT_LIMIT, OPERATIONAL_CONFIG_CONTENT_LIMIT } from './engine.mjs';
import {
  barbarianCampaignId, buildPlanning, configRecordId, contentFields, currentBuildingLevel, fields, findBarbarianCampaignRecord,
  getPlanningRecord, normalizedBuilding, planningBoardId, wineReserveDayRange,
} from './planning';
import type { PlanningAction, PlanningState } from './planning';
import { operationalPlan } from './operational-planning';
import { readDashboardLedger, runTool, ToolError } from './service';

const recordId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const islandKey = z.string().regex(/^\d{1,4}:\d{1,4}$/);
const campaignRevision = z.number().int().min(0).max(1e9);
const coordinates = z.object({ x: z.number().int().min(1).max(100), y: z.number().int().min(1).max(100) }).strict();
const pvpInput = z.object({
  id: recordId.optional(),
  title: z.string().trim().min(1).max(100),
  targetPlayer: z.string().trim().max(100),
  targetCity: z.string().trim().max(100),
  coordinates: coordinates.nullable(),
  originCityId: recordId.nullable(),
  objective: z.string().trim().max(300),
  status: z.enum(['draft', 'planned', 'paused', 'done']),
}).strict();
const subplanInput = z.object({
  id: recordId.optional(),
  cityId: recordId,
  title: z.string().trim().min(1).max(120),
  status: z.enum(['pending', 'in_progress', 'done', 'cancelled']),
  building: z.string().trim().min(1).max(80).nullable(),
  fromLevel: z.number().int().min(0).max(10000).nullable(),
  toLevel: z.number().int().min(1).max(10000).nullable(),
  notes: z.string().trim().max(240).optional(),
}).strict();
export const planningInput = z.object({
  accountId: recordId,
  expectedRevision: z.string().regex(/^\d{1,10}:\d{1,10}$/),
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('set_focus'), cityId: recordId.nullable() }).strict(),
    z.object({ type: z.literal('set_premium_trader'), enabled: z.boolean() }).strict(),
    z.object({
      type: z.literal('set_building_upgrade'), cityId: recordId,
      upgrade: z.object({ building: z.string().trim().min(1).max(80), expectedLevel: z.number().int().min(1).max(9999) }).strict().nullable(),
    }).strict(),
    z.object({
      type: z.literal('set_operational_deadline'),
      milestoneId: z.string().max(170).regex(/^obra:[a-z0-9][a-z0-9_-]*:[^:]+:[1-9]\d*$/),
      dueAt: z.string().datetime({ offset: true }).nullable(),
    }).strict(),
    z.object({ type: z.literal('set_wine_target'),
      days: z.number().int().min(wineReserveDayRange.min).max(wineReserveDayRange.max),
      minimum: z.number().int().min(1).max(1000000) }).strict(),
    z.object({ type: z.literal('set_pve_target'), islandKey, enabled: z.boolean(), originCityId: recordId.nullable() }).strict(),
    z.object({ type: z.literal('start_barbarian_campaign'), islandKey, baseCityId: recordId, expectedCampaignRevision: campaignRevision }).strict(),
    z.object({ type: z.literal('pause_barbarian_campaign'), islandKey, expectedCampaignRevision: campaignRevision }).strict(),
    z.object({ type: z.literal('save_pvp'), plan: pvpInput }).strict(),
    z.object({ type: z.literal('delete_pvp'), id: recordId }).strict(),
    z.object({ type: z.literal('save_subplan'), subplan: subplanInput }).strict(),
    z.object({ type: z.literal('delete_subplan'), id: recordId }).strict(),
  ]),
}).strict();

type Entry = LedgerRecord<JournalEntry>;
type CityRecord = LedgerRecord<City>;
type AccountRecord = LedgerRecord<Account>;
type ConfigAction = Extract<PlanningAction, { type: 'set_focus' | 'set_building_upgrade' | 'set_wine_target' | 'set_pve_target' | 'set_premium_trader' }>;
type CampaignAction = Extract<PlanningAction, { type: 'start_barbarian_campaign' | 'pause_barbarian_campaign' }>;
type BoardAction = Exclude<PlanningAction, ConfigAction | CampaignAction>;

export async function readPlanningLedger(accountId: string, userId: string, db?: D1Database) {
  const { records } = await readDashboardLedger(accountId, userId, db);
  const account = records.find((record) => record.kind === 'account') as AccountRecord;
  const cities = records.filter((record) => record.kind === 'city') as CityRecord[];
  const entries = records.filter((record) => record.kind !== 'city' && record.kind !== 'account') as Entry[];
  return { account, cities, entries };
}

function requireCity(cities: CityRecord[], id: string | null) {
  if (id == null) return null;
  const city = cities.find((item) => item.record_id === id);
  if (!city) throw new ToolError('invalid_input', 'La ciudad debe pertenecer a la cuenta seleccionada.');
  return city;
}

function applyConfig(
  config: ReturnType<typeof contentFields>,
  action: ConfigAction,
  planning: PlanningState,
  cities: CityRecord[],
  entries: Entry[],
  account: AccountRecord,
  now: string,
) {
  const preferences = fields(config.account_preferences);
  if (action.type === 'set_premium_trader') {
    if (!planning.premiumTrader) throw new ToolError('not_found', 'El plan del Mercader Premium no tiene una ciudad asignada en esta cuenta.');
    return { ...config, updated_at: now, account_preferences: { ...preferences,
      premium_trader: { ...fields(preferences.premium_trader), enabled: action.enabled },
    } };
  }
  let construction = fields(preferences.construction);
  let logistics = fields(preferences.logistics);
  if (action.type === 'set_wine_target') {
    return {
      ...config,
      schema_version: config.schema_version ?? '1.0.0',
      account_id: account.record_id,
      world: account.data.world,
      server_code: account.data.server_settings?.server_code,
      updated_at: now,
      account_preferences: { ...preferences, logistics: {
        ...logistics, wine_reserve: {
          ...fields(logistics.wine_reserve), target_days: action.days, minimum_extra: action.minimum,
          basis: 'net_consumption_and_protected_stock',
        },
      } },
    };
  }
  let objective = fields(preferences.turn_objective);
  let farming = fields(preferences.barbarian_farming);
  const oldWineReserve = fields(logistics.wine_reserve);
  logistics = {
    ...logistics,
    protected_target_fraction: 1,
    wine_reserve: {
      ...oldWineReserve,
      target_days: planning.wineReserveDays,
      minimum_extra: planning.wineReserveMinimum,
      basis: 'net_consumption_and_protected_stock',
    },
  };

  const onlyBuilding = action.type === 'set_building_upgrade' ? action.upgrade : null;
  const replaceGeneral = action.type === 'set_building_upgrade' && action.upgrade != null && action.cityId === planning.focusCityId;
  if (action.type === 'set_focus' || replaceGeneral) {
    const city = requireCity(cities, action.type === 'set_focus' ? action.cityId : null);
    const plan = city ? planning.growthPlans.find((candidate) =>
      candidate.cityId === city.record_id && candidate.status !== 'done' && candidate.status !== 'cancelled') : undefined;
    const projectEntry = entries.find((entry) => entry.kind === 'plan' && entry.record_id === plan?.id);
    const project = contentFields(projectEntry?.data.content);
    const priority = fields(construction.priority_project);
    const projectId = city ? plan?.id ?? `planning-city-${city.record_id}` : null;
    const policy = project.priority_rule ?? fields(project.queue).refill ?? (priority.id === projectId ? priority.queue_policy : undefined);
    const nextPriority = city ? {
      ...(priority.id === projectId ? priority : {}),
      id: projectId,
      city_id: city.record_id,
      priority: 1,
      target_levels: plan?.targetLevels ?? {},
      building_priority: plan?.priorityBuildings ?? [],
      queue_policy: typeof policy === 'string' ? policy : 'Usar el próximo subplan de mayor prioridad con costes y requisitos verificados.',
    } : null;
    construction = {
      ...construction,
      priority_city_id: city?.record_id ?? null,
      priority_project: nextPriority,
      funding_policy: city ? {
        destination_city_id: city.record_id,
        other_owned_islands_preferred: true,
        use: 'verified_next_construction',
        reserve_source_protected_stock_and_wine: true,
        arrival_capacity_source: 'operativo-simulador',
      } : null,
    };
    objective = {
      ...objective,
      mode: 'active_projects',
      priority_project_id: projectId,
      rule: 'Abrir los turnos operativos con una lectura vigente del juego. Incorporar el próximo hito verificable de la ciudad prioritaria y los objetivos de construction.specific_building_upgrades. Aplicar el orden de edificios y los subplanes pendientes de planning-board-v1 al plan general. Ponderar impacto, plazo y dependencias de los demás proyectos activos.',
      logistics_conflict: 'Comparar las secuencias de farmeo y de envío con sus llegadas y retornos estimados. Proteger el abastecimiento de la próxima obra de la ciudad prioritaria antes de comprometer mercantes para usos secundarios. Dar preferencia al farmeo apto sobre la reposición ordinaria solo cuando encaje con el próximo hito, los compromisos y las reservas de origen. Revalidar flota, saldos y capacidad prevista antes de emitir cada envío.',
    };
  }

  if (action.type === 'set_building_upgrade' || (action.type === 'set_focus' && action.cityId)) {
    const city = requireCity(cities, action.cityId)!;
    const upgrades = { ...fields(construction.specific_building_upgrades) };
    if (onlyBuilding) {
      const { building, expectedLevel } = onlyBuilding;
      const level = currentBuildingLevel(city.data, building);
      if (level == null) throw new ToolError('invalid_input', 'El edificio debe figurar en el inventario de esta ciudad.');
      if (level !== expectedLevel) throw new ToolError('revision_conflict', 'Cambió el nivel registrado del edificio. Recarga la ciudad y vuelve a elegirlo.');
      upgrades[city.record_id] = { building, from_level: level, to_level: level + 1 };
    } else {
      delete upgrades[city.record_id];
    }
    construction = { ...construction, specific_building_upgrades: upgrades };
  }

  if (action.type === 'set_pve_target') {
    const target = planning.villages.find((village) => village.key === action.islandKey);
    if (!target) throw new ToolError('invalid_input', 'La isla debe pertenecer a la cuenta seleccionada.');
    const origin = requireCity(cities, action.originCityId);
    if (action.enabled && !origin) throw new ToolError('invalid_input', 'Elige una ciudad de origen para activar el pueblo bárbaro.');
    const savedTargets = fields(farming.island_targets);
    const targets = Object.fromEntries(planning.villages.flatMap((village) => {
      if (village.key === target.key) {
        return [[village.key, { enabled: action.enabled, origin_city_id: origin?.record_id ?? null, island_id: village.islandId }]];
      }
      if (!village.enabled && !Object.prototype.hasOwnProperty.call(savedTargets, village.key)) return [];
      return [[village.key, { enabled: village.enabled, origin_city_id: village.originCityId, island_id: village.islandId }]];
    }));
    const previousOrigin = fields(farming.preferred_origin);
    const active = Object.entries(targets).filter(([, setting]) => setting.enabled);
    const previousTarget = fields(farming.preferred_target);
    const [preferredKey, preferred] = active.find(([key]) => key === previousTarget.coords)
      ?? active.find(([key]) => key === previousOrigin.coords) ?? active[0] ?? [null, null];
    const preferredCity = cities.find((city) => city.record_id === preferred?.origin_city_id);
    const originCoords = preferredCity?.data.coordinates;
    const coords = originCoords ? `${originCoords.x}:${originCoords.y}` : null;
    farming = {
      ...farming,
      enabled: active.length > 0,
      preferred_origin: preferredCity ? {
        id: preferredCity.record_id,
        name: preferredCity.data.name ?? preferredCity.record_id,
        coords,
        island_id: planning.villages.find((village) => village.key === coords)?.islandId ?? null,
      } : null,
      preferred_target: preferredKey ? { coords: preferredKey, island_id: preferred?.island_id ?? null } : null,
      island_targets: targets,
    };
  }

  return {
    ...config,
    schema_version: config.schema_version ?? '1.0.0',
    account_id: account.record_id,
    world: account.data.world,
    server_code: account.data.server_settings?.server_code,
    updated_at: now,
    account_preferences: {
      ...preferences, construction, logistics, turn_objective: objective, barbarian_farming: farming,
    },
  };
}

function applyBoard(board: ReturnType<typeof contentFields>, action: BoardAction, planning: PlanningState, cities: CityRecord[]) {
  if (action.type === 'set_operational_deadline') {
    const operational_deadlines = { ...fields(board.operational_deadlines) };
    if (action.dueAt) operational_deadlines[action.milestoneId] = action.dueAt;
    else delete operational_deadlines[action.milestoneId];
    return { ...board, schema_version: '1.0.0', operational_deadlines };
  }
  const pvpPlans = [...planning.pvpPlans];
  const subplans = [...planning.subplans];
  if (action.type === 'save_pvp') {
    const { plan } = action;
    requireCity(cities, plan.originCityId);
    if (plan.status === 'planned' && !plan.targetPlayer && !plan.targetCity && !plan.coordinates) {
      throw new ToolError('invalid_input', 'Indica un jugador, una ciudad o unas coordenadas para planificar la operación.');
    }
    const index = plan.id ? pvpPlans.findIndex((item) => item.id === plan.id) : -1;
    if (plan.id && index < 0) throw new ToolError('not_found', 'El plan PvP ya no está en la lista.');
    const updated = { ...plan, id: plan.id ?? crypto.randomUUID() };
    if (index >= 0) pvpPlans[index] = updated;
    else pvpPlans.unshift(updated);
  } else if (action.type === 'delete_pvp') {
    const index = pvpPlans.findIndex((plan) => plan.id === action.id);
    if (index < 0) throw new ToolError('not_found', 'El plan PvP ya no está en la lista.');
    pvpPlans.splice(index, 1);
  } else if (action.type === 'save_subplan') {
    const { subplan } = action;
    const city = requireCity(cities, subplan.cityId)!;
    if ((subplan.fromLevel != null || subplan.toLevel != null) && !subplan.building) {
      throw new ToolError('invalid_input', 'Indica el edificio si añades niveles al subplan.');
    }
    if ((subplan.fromLevel == null) !== (subplan.toLevel == null)) {
      throw new ToolError('invalid_input', 'Indica tanto el nivel de partida como el siguiente.');
    }
    if (subplan.fromLevel != null && subplan.toLevel != null && subplan.toLevel !== subplan.fromLevel + 1) {
      throw new ToolError('invalid_input', 'Un subplan de obra corresponde a una mejora de un nivel.');
    }
    if (subplan.building && subplan.toLevel != null && subplans.some((item) => (
      item.id !== subplan.id && item.cityId === subplan.cityId && item.building === subplan.building &&
      item.toLevel === subplan.toLevel && item.status !== 'cancelled' && subplan.status !== 'cancelled'
    ))) {
      throw new ToolError('invalid_input', 'Ya existe un subplan para ese edificio y nivel.');
    }
    if (subplan.building && subplan.toLevel != null && subplan.status !== 'done' && subplan.status !== 'cancelled'
      && !subplan.id && planning.growthPlans.some((plan) => plan.cityId === subplan.cityId && plan.queue.some((item) =>
        normalizedBuilding(item.building) === subplan.building && item.level === subplan.toLevel))) {
      throw new ToolError('invalid_input', 'Esta mejora ya está registrada en la cola de construcción.');
    }
    const newStorage = subplan.toLevel === 1 && storageBuildingKey(subplan.building);
    if (newStorage && (subplan.status === 'pending' || subplan.status === 'in_progress')) {
      const occupied = storageBuildingKeys(city.data.buildings);
      const queue = planning.growthPlans.filter((plan) => plan.cityId === subplan.cityId && plan.queueSlots && plan.observedAt)
        .sort((a, b) => Date.parse(b.observedAt!) - Date.parse(a.observedAt!))[0]?.queue ?? [];
      for (const item of queue) {
        const key = item.level === 1 && storageBuildingKey(item.building);
        if (key) occupied.add(key);
      }
      for (const item of subplans) {
        if (item.id === subplan.id || item.cityId !== subplan.cityId || item.toLevel !== 1
          || item.status === 'done' || item.status === 'cancelled') continue;
        const key = storageBuildingKey(item.building);
        if (key) occupied.add(key);
      }
      const limit = storageBuildingLimit(planning.storageExceptions, subplan.cityId);
      if (!occupied.has(newStorage) && occupied.size >= limit) {
        throw new ToolError('storage_limit', `${city.data.name ?? city.record_id} ya alcanza el límite de ${limit} depósitos entre edificios y obras pendientes.`);
      }
    }
    const index = subplan.id ? subplans.findIndex((item) => item.id === subplan.id) : -1;
    if (subplan.id && index < 0) throw new ToolError('not_found', 'El subplan ya no está en la lista.');
    const updated = { ...subplan, id: subplan.id ?? crypto.randomUUID() };
    if (index >= 0) subplans[index] = updated;
    else subplans.unshift(updated);
  } else {
    const index = subplans.findIndex((subplan) => subplan.id === action.id);
    if (index < 0) throw new ToolError('not_found', 'El subplan ya no está en la lista.');
    subplans.splice(index, 1);
  }
  return { ...board, schema_version: '1.0.0', pvp_plans: pvpPlans, subplans };
}

async function saveBarbarianCampaign(
  action: CampaignAction, planning: PlanningState, accountId: string, cities: CityRecord[], entries: Entry[],
  userId: string, db?: D1Database,
) {
  const village = planning.villages.find(item => item.key === action.islandKey);
  if (!village) throw new ToolError('not_found', 'La isla no está registrada en esta cuenta.');
  const record = findBarbarianCampaignRecord(entries, village.key);
  const previous = village.campaign;
  if ((action.type === 'start_barbarian_campaign' && previous?.status === 'active' && previous.baseCityId === action.baseCityId)
    || (action.type === 'pause_barbarian_campaign' && previous?.status === 'paused')) return planning;
  if ((record?.revision ?? 0) !== action.expectedCampaignRevision) {
    throw new ToolError('revision_conflict', 'El plan de farmeo cambió en otro turno.');
  }
  if (previous?.status === 'done') throw new ToolError('invalid_input', 'La campaña ya alcanzó su objetivo.');
  const id = record?.record_id ?? barbarianCampaignId(village.key);
  const city = requireCity(cities, action.type === 'start_barbarian_campaign' ? action.baseCityId : previous?.baseCityId ?? null);
  if (!city || !village.cityIds.includes(city.record_id)) {
    throw new ToolError('invalid_input', 'Elige una ciudad propia en la isla del pueblo.');
  }
  if (action.type === 'pause_barbarian_campaign' && !previous) throw new ToolError('not_found', 'El plan aún no se ha activado.');
  if (previous && previous.baseCityId !== city.record_id) {
    throw new ToolError('invalid_input', 'Reanuda el plan desde la base ya asignada.');
  }
  const now = new Date().toISOString();
  const campaign: BarbarianCampaign = previous
    ? { ...previous, status: action.type === 'pause_barbarian_campaign' ? 'paused' : 'active' }
    : { id, baseCityId: city.record_id, islandKey: village.key, targetLevel: CAMPAIGN_LIMIT, allowPartial: true,
      status: 'active', createdAt: now, ...draftBarbarianCampaign(id, village.level, CAMPAIGN_LIMIT) };
  const recordContent = contentFields(record?.data.content);
  const saved = await runTool('save_entry', {
    return_record: true,
    account_id: accountId, entry_id: id, kind: 'plan', expected_revision: record?.revision ?? 0,
    data: {
      title: `Farmeo bárbaro · ${city.data.name ?? city.record_id} [${village.key}]`, priority: 'high',
      status: campaign.status === 'active' ? 'in_progress' : 'pending', observed_at: now,
      source: 'Cuartel de mando · Planes militares',
      content: JSON.stringify({
        ...recordContent, project_id: id, project_type: 'military_plan', status: campaign.status,
        permissions: { ...fields(recordContent.permissions), specification_only: false }, barbarian_campaign: campaign,
      }),
    },
  }, userId, db) as Entry;
  return buildPlanning(cities, [...entries.filter(entry => entry.record_id !== id || entry.kind !== 'plan'), saved]);
}

export async function savePlanning(input: z.infer<typeof planningInput>, userId: string, db?: D1Database) {
  const { account, cities, entries } = await readPlanningLedger(input.accountId, userId, db);
  const planning = buildPlanning(cities, entries);
  const { action } = input;
  if (action.type === 'start_barbarian_campaign' || action.type === 'pause_barbarian_campaign') {
    return saveBarbarianCampaign(action, planning, input.accountId, cities, entries, userId, db);
  }
  const configWrite = action.type === 'set_focus' || action.type === 'set_building_upgrade' || action.type === 'set_premium_trader'
    || action.type === 'set_wine_target' || action.type === 'set_pve_target';
  const recordId = configWrite ? configRecordId : planningBoardId;
  const record = getPlanningRecord(entries, recordId);
  const revision = Number(input.expectedRevision.split(':')[configWrite ? 0 : 1]);
  if ((record?.revision ?? 0) !== revision) {
    throw new ToolError('revision_conflict', 'La planificación ha cambiado. Carga la versión actual y repite el cambio.');
  }
  if (action.type === 'set_operational_deadline') {
    if (input.expectedRevision !== planning.revision) {
      throw new ToolError('revision_conflict', 'Cambió el objetivo de construcción. Revisa la planificación actual.');
    }
    const plan = operationalPlan({ account, cities, entries });
    if (!plan.milestones.some((item) => item.id === action.milestoneId)) {
      throw new ToolError('not_found', 'La obra ya no figura en el plan operativo.');
    }
  }
  const oldContent = contentFields(record?.data.content);
  const now = new Date().toISOString();
  const updated = configWrite
    ? applyConfig(oldContent, action, planning, cities, entries, account, now)
    : applyBoard(oldContent, action, planning, cities);
  const content = JSON.stringify(updated);
  const maxContent = configWrite ? OPERATIONAL_CONFIG_CONTENT_LIMIT : ENTRY_CONTENT_LIMIT;
  if (content.length > maxContent) throw new ToolError('too_large', 'El registro supera el tamaño disponible para la planificación.');
  const saved = await runTool('save_entry', {
    return_record: true,
    account_id: input.accountId,
    entry_id: recordId,
    expected_revision: revision,
    kind: 'note',
    data: {
      title: record?.data.title ?? (configWrite ? 'Preferencias operativas de los turnos' : 'Planificación · Subplanes de obra y planes PvP'),
      content,
      observed_at: now,
      status: 'in_progress',
      source: 'Cuartel de mando · Planificación',
    },
  }, userId, db) as Entry;
  return buildPlanning(cities, [...entries.filter((entry) => entry.record_id !== recordId || entry.kind !== 'note'), saved]);
}
