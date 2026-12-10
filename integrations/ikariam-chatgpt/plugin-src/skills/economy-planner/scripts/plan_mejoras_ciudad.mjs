import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const MATERIALES = ['wood', 'marble', 'crystal', 'sulfur', 'wine'];
const ALMACENAMIENTO = new Set(['deposito', 'almacen']);
const GRUPOS = [
  [10, 'Oficina del Arquitecto', ['oficina_arquitecto']],
  [20, 'Carpintería', ['carpinteria']],
  [30, 'Capacidad y protección', ['deposito', 'almacen']],
  [40, 'Reductores de prioridad intermedia', ['optico', 'area_pirotecnica', 'prensa_vino']],
  [50, 'Gobierno y crecimiento de la población', ['residencia_gobernador', 'palacio', 'intendencia', 'taberna', 'museo']],
  [60, 'Carga y ritmo de construcción', ['puerto_comercial', 'puerto_de_carga', 'cronoforja']],
  [65, 'Producción local', ['cantero', 'cabana_guardabosques', 'vinicultor', 'soplador_vidrio', 'torre_alquimista']],
  [70, 'Ciencia y bonificaciones', ['academia', 'santuario_dioses', 'templo', 'archivo_cartas_nauticas', 'taller_invenciones']],
  [80, 'Defensa y reclutamiento', ['muralla', 'cuartel', 'astillero_guerra', 'escondite']],
  [90, 'Comercio, alianza y edificios especiales', ['tienda', 'mercado_negro', 'embajada', 'fortaleza_pirata', 'cine', 'torre_helios', 'fuente_ambrosia']],
];

export const prioridadesEdificios = Object.freeze(Object.fromEntries(
  GRUPOS.flatMap(([priority, reason, keys]) => keys.map(key => [key, Object.freeze({ priority, reason })])),
));

const ALIAS = {
  oficina_del_arquitecto: 'oficina_arquitecto', estudio_de_arquitecto: 'oficina_arquitecto',
  arquitecto: 'oficina_arquitecto', architect: 'oficina_arquitecto', architects_office: 'oficina_arquitecto',
  carpenter: 'carpinteria', carpentering: 'carpinteria', optician: 'optico',
  area_de_pruebas_pirotecnicas: 'area_pirotecnica', pirotecnia: 'area_pirotecnica', firework_test_area: 'area_pirotecnica',
  prensa_de_vino: 'prensa_vino', wine_press: 'prensa_vino', warehouse: 'deposito', vertedero: 'almacen', dump: 'almacen',
  residencia_del_gobernador: 'residencia_gobernador', governors_residence: 'residencia_gobernador',
  ayuntamiento: 'intendencia', town_hall: 'intendencia', muralla_de_la_ciudad: 'muralla',
  cabana_del_guardabosques: 'cabana_guardabosques', santuario_de_los_dioses: 'santuario_dioses',
  astillero_de_guerra: 'astillero_guerra', torre_del_alquimista: 'torre_alquimista',
  taller_de_invenciones: 'taller_invenciones', taller_de_inventos: 'taller_invenciones', taller: 'taller_invenciones',
  soplador_de_vidrio: 'soplador_vidrio', puerto_carga: 'puerto_de_carga', dockyard: 'puerto_de_carga',
  astillero_de_carga: 'puerto_de_carga', deposito_de_mercantes: 'puerto_de_carga',
  trading_port: 'puerto_comercial', comercio: 'tienda', puesto_comercial: 'tienda',
  forja_de_cronos: 'cronoforja', chronos_forge: 'cronoforja',
  archivo_de_cartas_nauticas: 'archivo_cartas_nauticas', sea_chart_archive: 'archivo_cartas_nauticas',
  cine_teatro: 'cine', cineteatro: 'cine', teatro: 'cine', torre_de_helios: 'torre_helios',
  fuente_de_ambrosia: 'fuente_ambrosia',
};

const integer = value => Number.isSafeInteger(value) && value >= 0;
const own = (map, key) => Object.hasOwn(map, key) ? map[key] : undefined;
const slug = (value = '') => String(value).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/['’]/gu, '').replace(/[^a-z0-9]+/gu, '_').replace(/^_|_$/gu, '');

function clave(raw) {
  const [base, copy] = slug(raw).split(/_(\d+)$/u);
  const type = own(ALIAS, base) ?? base;
  return { type, key: copy ? `${type}_${copy}` : type };
}

function inventario(city) {
  return Object.entries(city.buildings ?? {}).filter(([, level]) => integer(level) && level > 0)
    .map(([raw, level]) => ({ ...clave(raw), level, position: city.positions?.[raw] ?? null }));
}

function resolverEdificio(item, buildings) {
  const { type, key } = clave(item.building_key ?? item.building);
  const related = buildings.filter(building => !type || building.type === type);
  if (integer(item.position)) {
    const matches = related.filter(building => building.position === item.position);
    if (matches.length === 1 && (!item.building_key || matches[0].key === key)) return matches[0];
  }
  const exact = related.filter(building => building.key === key);
  if (exact.length === 1 && (item.building_key || key !== type || related.length === 1)
    && (item.position == null || exact[0].position == null || item.position === exact[0].position)) return exact[0];
  return null;
}

function nivelesEnCola(buildings, queue) {
  const levels = new Map(buildings.map(({ key, level }) => [key, level]));
  const jobs = queue.jobs ?? [];
  let complete = integer(queue.total) && integer(queue.occupied) && queue.occupied <= queue.total
    && jobs.length === queue.occupied && levels.size === buildings.length;
  for (const [index, job] of jobs.entries()) {
    const building = resolverEdificio(job, buildings);
    const phase = job.phase ?? job.status;
    if (!building || job.level !== levels.get(building.key) + 1
      || !(phase === 'queued' || phase === 'waiting' || (phase === 'active' && index === 0))) {
      complete = false;
      continue;
    }
    levels.set(building.key, job.level);
  }
  return { levels, complete };
}

function mapaMateriales(map) {
  return map && typeof map === 'object' && !Array.isArray(map) && Object.keys(map).length > 0
    && Object.entries(map).every(([key, amount]) => MATERIALES.includes(key) && integer(amount));
}

function capacidadTrasCola(city, queue, buildings) {
  if (mapaMateriales(queue.capacity_after)) return { amounts: queue.capacity_after, pending: false };
  const pending = (queue.jobs ?? []).some(job => ALMACENAMIENTO.has(resolverEdificio(job, buildings)?.type));
  return { amounts: city.capacity ?? {}, pending };
}

function capacidadesNecesarias(costs, capacity, floors) {
  const amounts = {};
  const missing = new Set();
  for (const cost of costs.filter(mapaMateriales)) {
    for (const [material, amount] of Object.entries(cost)) {
      if (amount === 0) continue;
      if (!integer(capacity[material])) {
        missing.add(material);
        continue;
      }
      const floor = integer(floors[material]) ? floors[material] : 0;
      const gap = amount + floor - capacity[material];
      if (gap > 0) amounts[material] = Math.max(amounts[material] ?? 0, gap);
    }
  }
  return { amounts, missing: [...missing] };
}

function presupuesto(quote, capacity, floors) {
  const cost = quote?.cost;
  if (!mapaMateriales(cost)) return { status: cost?.ambrosia > 0 ? 'premium_required' : 'needs_cost' };
  const needs = capacidadesNecesarias([cost], capacity.amounts, floors);
  if (Object.keys(needs.amounts).length) {
    return { status: capacity.pending ? 'needs_queued_capacity' : 'capacity_blocked', capacity_gap: needs.amounts };
  }
  const payable = Object.entries(cost).filter(([, amount]) => amount > 0);
  if (payable.some(([material]) => !integer(quote.available_at_start?.[material]))) return { status: 'needs_budget' };
  const deficit = Object.fromEntries(payable.flatMap(([material, amount]) => {
    const missing = amount - quote.available_at_start[material];
    return missing > 0 ? [[material, missing]] : [];
  }));
  if (Object.keys(deficit).length) return { status: 'needs_materials', deficit };
  if (quote.can_queue !== true) return { status: 'needs_queue_control' };
  return { status: 'ready' };
}

function orden(a, b) {
  return a.priority - b.priority || b.capacity_gain_useful - a.capacity_gain_useful
    || a.level_after_queue - b.level_after_queue || a.building_key.localeCompare(b.building_key, 'es', { numeric: true });
}

function aplicarPrioridadDepósito(candidate, storageNeed, capacity) {
  if (!candidate.is_storage || candidate.status === 'at_max' || candidate.status === 'target_reached') return;
  if (!Object.keys(storageNeed).length) {
    if (candidate.target_level == null) candidate.status = 'no_capacity_need';
    return;
  }
  candidate.priority = 0;
  candidate.reason = 'Ampliar la capacidad antes de las próximas obras';
  if (capacity.pending) {
    candidate.status = 'needs_queued_capacity';
    return;
  }
  const gain = candidate.capacity_gain;
  if (!mapaMateriales(gain)) {
    if (!['awaiting_receipt', 'needs_cost', 'conflicting_quotes', 'premium_required'].includes(candidate.status)) {
      candidate.status = 'needs_capacity_gain';
    }
    return;
  }
  candidate.capacity_gain_useful = Object.entries(storageNeed).reduce(
    (sum, [material, gap]) => sum + Math.min(gap, gain[material] ?? 0), 0,
  );
  if (candidate.capacity_gain_useful === 0) {
    candidate.priority = 30;
    candidate.status = 'no_capacity_need';
  }
}

export function planificarMejorasCiudad({
  city, construction = {}, project, queue = {}, quotes = [], upcoming_costs = [], stock_before_supply,
}) {
  const cityId = String(city?.id ?? '');
  const improving = city?.development_status == null
    ? cityId === String(construction.priority_city_id ?? '')
    : ['mejorar', 'en_mejora', 'improve', 'improving'].includes(slug(city.development_status));
  if (!cityId || !improving) return { city_id: cityId, status: 'inactive', recommendation: null, ranked: [] };

  const buildings = inventario(city);
  const { levels, complete } = nivelesEnCola(buildings, queue);
  const capacity = capacidadTrasCola(city, queue, buildings);
  const floors = city.protected ?? {};
  const targets = [construction.priority_project, project].reduce((result, plan) => (
    String(plan?.city_id) === cityId ? { ...result, ...plan.target_levels } : result
  ), {});
  const uncertain = (queue.pending ?? []).map(item => {
    const building = resolverEdificio(item, buildings);
    return building && integer(item.level) && item.level > 0 ? { key: building.key, level: item.level } : null;
  });
  const prior = new Set(uncertain.filter(item => item && item.level > levels.get(item.key))
    .map(item => `${item.key}:${item.level}`));
  const boundQuotes = quotes.map(quote => ({ quote, key: resolverEdificio(quote, buildings)?.key }));
  const ranked = buildings.map(({ key, type, level, position }) => {
    const queuedLevel = levels.get(key);
    const nextLevel = queuedLevel + 1;
    const target = own(targets, key) ?? own(targets, type);
    const options = boundQuotes.filter(option => option.key === key && option.quote.level === nextLevel);
    const quote = options.length === 1 ? options[0].quote : null;
    const id = `${key}:${nextLevel}`;
    const rule = own(prioridadesEdificios, type) ?? { priority: 100, reason: 'Otro edificio observado' };
    const candidate = {
      id, building_key: key, type, position: position ?? quote?.position ?? null,
      current_level: level, level_after_queue: queuedLevel, level: nextLevel, target_level: target ?? null,
      ...rule, is_storage: ALMACENAMIENTO.has(type), cost: quote?.cost ?? null,
      starts_at: quote?.starts_at ?? null, duration_seconds: quote?.duration_seconds ?? null,
      source_ref: quote?.source_ref ?? null, capacity_gain: quote?.capacity_gain ?? null, capacity_gain_useful: 0,
    };
    if (integer(target) && queuedLevel >= target) return { ...candidate, status: 'target_reached' };
    if (quote?.at_max === true) return { ...candidate, status: 'at_max' };
    if (prior.has(id)) return { ...candidate, status: 'awaiting_receipt' };
    if (options.length > 1) return { ...candidate, status: 'conflicting_quotes' };
    return { ...candidate, ...presupuesto(quote, capacity, floors), safe_for: Array.isArray(quote?.safe_for) ? quote.safe_for : [] };
  });

  const finished = candidate => ['target_reached', 'at_max'].includes(candidate.status);
  const focus = ranked.filter(candidate => !candidate.is_storage && !finished(candidate)).sort(orden)[0];
  const costs = [focus?.cost, ...upcoming_costs.slice(0, 2).map(job => job.cost), stock_before_supply];
  const needed = capacidadesNecesarias(costs, capacity.amounts, floors);
  for (const candidate of ranked) aplicarPrioridadDepósito(candidate, needed.amounts, capacity);
  ranked.sort(orden);

  const outstanding = ranked.filter(candidate => !finished(candidate) && candidate.status !== 'no_capacity_need');
  const protectedFocus = outstanding.filter(candidate => candidate.priority === 10 || candidate.priority === 20);
  const best = outstanding.find(candidate => candidate.status === 'ready' && (
    candidate.priority === 0 || protectedFocus.every(aim => aim.priority >= candidate.priority || candidate.safe_for.includes(aim.id))
  ));
  const reserved = queue.reserved_slots ?? 0;
  const occupiedByCommitments = integer(reserved) ? queue.occupied + Math.max(reserved, prior.size) : NaN;
  const free = complete && !uncertain.includes(null) && integer(occupiedByCommitments)
    ? Math.max(0, queue.total - occupiedByCommitments) : null;
  const status = !buildings.length ? 'needs_inventory' : free == null ? 'needs_queue_reconciliation'
    : free === 0 ? 'queue_full' : best ? 'candidate_ready' : outstanding.length ? 'pending_evidence_or_budget' : 'no_candidates';
  const supply = outstanding.find(candidate => candidate.priority === 0 && candidate.deficit && candidate.capacity_gain_useful > 0) ?? focus;
  return {
    city_id: cityId, status, free_slots: free, recommendation: status === 'candidate_ready' ? best : null,
    focus_building: focus?.id ?? null, capacity_after_queue: capacity.amounts, capacity_need: needed.amounts,
    capacity_missing_for: needed.missing, queued_capacity_pending: capacity.pending,
    supply: complete && supply?.deficit ? { building: supply.id, materials: supply.deficit, receive_before: supply.starts_at } : null,
    ranked,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const input = JSON.parse(readFileSync(0, 'utf8'));
    process.stdout.write(`${JSON.stringify(planificarMejorasCiudad(input), null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
