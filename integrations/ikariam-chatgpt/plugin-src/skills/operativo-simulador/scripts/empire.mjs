import catalogue from '../references/barbaros.json' with { type: 'json' };
import { finite, iso, project, researchRoute, text, timestamp } from './stock.mjs';
import { materials, same, stockRanges, timedEvents } from './stock-planning.mjs';
const keyOf = (entity, path) => JSON.stringify([entity, path]);
const timeOf = row => timestamp(row.observed_at);
const DEITIES = Object.fromEntries(['pan', 'dioniso', 'tique', 'tea', 'hefesto', 'pluto'].map((deity, i) => [deity, [...materials, 'gold'][i]]));
const ACCOUNT = [['gold', 'treasury', 'gold', 'gold_net_per_hour'], ['research_points', 'research_points', 'research_point', 'research_per_hour'], ['merchant_ships', 'merchant_ships_available', 'ship', null, 'merchant_ships_total'], ['freighters', 'freighters_available', 'ship', null, 'freighters_total'], ['favor', 'favor', 'favor', null, 'favor_capacity']];
const CITY = [...materials.map(m => [m, 'stocks.' + m, m, 'net_per_hour.' + m, 'capacity.' + m]), ['population', 'population', 'citizen', 'population_per_hour', 'population_capacity'], ['construction_slots', 'construction.slots_available', 'slot', null, 'construction.slots_capacity']];
export function observations(rows, at) {
  const values = new Map(),
    conflicts = new Set();
  for (const row of rows) {
    const time = timeOf(row);
    if (row.quality !== 'observed' || time > at) continue;
    const k = keyOf(text(row.entity, 'entity'), text(row.path, 'path')),
      prior = values.get(k);
    if (!prior || time > timeOf(prior)) {
      values.set(k, row);
      conflicts.delete(k);
    } else if (time === timeOf(prior) && (!same(prior.value, row.value) || (prior.unit ?? null) !== (row.unit ?? null))) conflicts.add(k);
  }
  const entities = new Set([...values.values()].map(row => row.entity));
  const selected = new Map(values);
  for (const key of conflicts) values.delete(key);
  return {
    entities,
    selected,
    ties: conflicts,
    conflicts: [...conflicts].sort().map(key => JSON.parse(key)),
    rows: [...values.values()],
    get: (entity, path) => values.get(keyOf(entity, path))
  };
}
export function defineSeries(entity, account, extras) {
  const rows = entity === account ? [...ACCOUNT] : entity.startsWith('city:') ? [...CITY] : [];
  for (const extra of extras.filter(x => x.entity === entity)) {
    if (!extra.rate_path && extra.event_driven !== true) throw new Error('Specify an observed rate or event-driven behavior');
    rows.push([extra.suffix, extra.stock_path, extra.unit, extra.rate_path, extra.capacity_path]);
  }
  return rows;
}
function makeSeries(fields, entities, account, extras) {
  const series = new Map(),
    changes = [],
    missing = [],
    inputs = new Set();
  for (const entity of [...entities].sort()) {
    for (const [suffix, path, unit, rate, cap] of defineSeries(entity, account, extras)) {
      for (const key of [path, rate, cap].filter(Boolean)) inputs.add(keyOf(entity, key));
      const key = entity + ':' + suffix,
        stock = fields.get(entity, path);
      if (stock?.value == null) {
        missing.push(key);
        continue;
      }
      if (stock.unit !== undefined && stock.unit !== unit) throw new Error('Unexpected units for ' + key);
      const row = {
        key,
        unit,
        observed_at: stock.observed_at,
        stock: stock.value
      };
      if (!rate) row.net_per_hour = 0;
      for (const [path, field] of [[rate, 'net_per_hour'], [cap, 'maximum']]) {
        const reading = fields.get(entity, path);
        if (!reading) continue;
        if (timeOf(reading) <= timeOf(stock)) row[field] = reading.value;else changes.push({
          id: key + ':' + field + ':observed:' + reading.observed_at,
          key,
          at: reading.observed_at,
          [field]: reading.value
        });
      }
      if (series.has(key)) throw new Error('Duplicate series ' + key);
      series.set(key, row);
    }
  }
  return {
    series,
    changes,
    missing: missing.sort(),
    inputs
  };
}
export function timer(row, at) {
  if (row?.value == null) return null;
  let early, late;
  if ('earliest_at' in row.value) {
    early = timestamp(row.value.earliest_at);
    late = timestamp(row.value.latest_at);
    if (early > late) throw new Error('Reversed timer window');
  } else {
    const time = timeOf(row),
      remaining = finite(row.value.remaining_seconds, 'remaining_seconds', 0);
    const precision = finite(row.value.precision_seconds ?? 1, 'precision_seconds', 0);
    early = time + Math.round(Math.max(0, remaining - precision) * 1e6);
    late = time + Math.round((remaining + precision) * 1e6);
  }
  return {
    observed_at: iso(timeOf(row)),
    earliest_at: iso(early),
    latest_at: iso(late),
    remaining_seconds: [early, late].map(t => Math.max(0, (t - at) / 1e6)),
    status: at < early ? 'running' : at < late ? 'window_open' : 'verify_after_timer'
  };
}
function sanctuary(fields, at, account, stocks, changes) {
  const deities = {},
    events = [];
  for (const [deity, material] of Object.entries(DEITIES)) {
    const cities = fields.rows.filter(row => row.entity.startsWith('city:') && row.path === 'worship.deity' && row.value === deity).map(row => row.entity).sort();
    const entity = 'deity:' + deity,
      donated = fields.get(entity, 'favor_donated'),
      paths = ['benevolence', 'daily_blessing'];
    if (!donated && !cities.length && !paths.some(p => fields.get(entity, p))) continue;
    const bonuses = [];
    for (const city of cities) {
      const reading = fields.get(city, 'worship.bonus_pct');
      if (reading && timeOf(reading) >= timeOf(fields.get(city, 'worship.deity'))) bonuses.push([city.slice(5), reading.value]);
    }
    const result = {
      city_ids: cities.map(c => c.slice(5)),
      favor_donated_last_seen: donated?.value ?? null,
      favor_observed_at: donated?.observed_at ?? null,
      effective_bonus_by_city: Object.fromEntries(bonuses)
    };
    for (const path of paths) {
      const t = timer(fields.get(entity, path), at);
      result[path] = t;
      if (!t || !cities.length) continue;
      const early = timestamp(t.earliest_at),
        late = timestamp(t.latest_at);
      for (const target of material === 'gold' ? [account] : cities) {
        const key = target + ':' + material,
          stock = stocks.get(key);
        if (!stock) continue;
        const reading = fields.get(target, material === 'gold' ? 'gold_net_per_hour' : 'net_per_hour.' + material);
        if (reading && timeOf(reading) >= late) continue;
        if (early === late && changes.some(e => e.key === key && 'net_per_hour' in e && timestamp(e.at) === early)) continue;
        if (early <= timeOf(stock)) stock.net_per_hour = null;else events.push({
          id: key + ':' + deity + ':' + path + ':rate-check',
          key,
          at: t.earliest_at,
          net_per_hour: null
        });
      }
    }
    deities[deity] = result;
  }
  return {
    deities,
    events
  };
}
function reference(level) {
  if (!Number.isInteger(level) || !Object.hasOwn(catalogue.levels, level)) return null;
  const entry = Object.fromEntries(catalogue.order.entry.map((k, i) => [k, catalogue.levels[level][i]]));
  for (const name of ['loot', 'defenders']) entry[name] = Object.fromEntries(catalogue.order[name].map((k, i) => [k, entry[name][i]]));
  const decade = Math.floor(level / 10) * 10,
    group = level < 10 ? '1-9' : level === 50 ? '50' : decade + '-' + (decade + 9);
  return {
    ...entry,
    source: catalogue.sources[group],
    next_level_if_victory: Math.min(level + 1, 50),
    discrepancy: catalogue.differences[level] ?? null
  };
}
function villages(fields, entities, at) {
  const islands = Object.create(null);
  for (const entity of [...entities].filter(e => e.startsWith('island:')).sort()) {
    const level = fields.get(entity, 'barbarians.level'),
      value = level?.value ?? null,
      cycle = fields.get(entity, 'barbarians.cycle');
    const row = {
      level_last_seen: value,
      level_observed_at: level?.observed_at ?? null,
      field_observed_at: {}
    };
    for (const name of ['wall_level', 'status', 'defenders', 'loot', 'field_size', 'rebuild']) {
      const obs = fields.get(entity, 'barbarians.' + name);
      if (value === null || obs?.value?.level !== value || cycle && timeOf(obs) < timeOf(cycle) && obs.value.cycle !== cycle.value) continue;
      row[name] = name === 'rebuild' ? timer(obs, at) : obs.value.value;
      row.field_observed_at[name] = obs.observed_at;
    }
    islands[entity.slice(7)] = {
      ...row,
      reference: reference(value)
    };
  }
  return {
    catalogue_version: catalogue.reference_version,
    islands
  };
}
function inventory(rows) {
  const result = Object.create(null);
  for (const row of rows.filter(r => r.entity.startsWith('city:') && Number.isInteger(r.value) && r.value >= 0)) {
    const match = /^(buildings|building_positions)\.([^.]+)$/.exec(row.path);
    if (!match) continue;
    const city = result[row.entity.slice(5)] ??= Object.create(null),
      key = match[1] === 'buildings' ? 'level' : 'position';
    const building = city[match[2]] ??= {
      field_observed_at: {},
      field_source_ids: {}
    };
    building[key] = row.value;
    building.field_observed_at[key] = row.observed_at;
    building.field_source_ids[key] = row.source_id;
  }
  return result;
}
function expeditionCredits(returns, request, at, stocks) {
  const credits = [],
    uncertain = new Map();
  for (const e of returns) {
    if (e.scope?.account_id !== request.account_id || e.scope?.world !== request.world) throw new Error('Expedition return belongs to another account or world');
    const first = timestamp(e.earliest_at),
      last = timestamp(e.at),
      seen = timestamp(e.observed_at);
    if (!(first <= last && last <= seen)) throw new Error('Invalid expedition return timestamp');
    if (seen > at) continue;
    const stock = stocks.get(e.key);
    if (stock && first <= timeOf(stock) && timeOf(stock) < last) {
      if (!uncertain.has(e.key)) uncertain.set(e.key, []);
      uncertain.get(e.key).push(e.id);
      stock.net_per_hour = null;
    } else credits.push(e);
  }
  return {
    credits,
    uncertain
  };
}
export function mirror(request) {
  const at = timestamp(request.as_of),
    account = 'account:' + request.account_id,
    fields = observations(request.fields, at);
  const entities = new Set([account, ...fields.entities, ...(request.entities ?? [])]),
    extras = request.series_definitions ?? [];
  const {
    series,
    changes,
    missing,
    inputs
  } = makeSeries(fields, entities, account, extras);
  const {
    uncertain,
    credits
  } = expeditionCredits(request.expedition_returns ?? [], request, at, series);
  const events = [...(request.events ?? []), ...credits],
    estimates = timedEvents(request.uncertainty?.events ?? []);
  const estimatedIds = new Set(estimates.map(e => e.id));
  if (events.some(e => estimatedIds.has(e.id))) throw new Error('A stock event cannot be both recorded and estimated');
  const actual = [...events.filter(e => series.has(e.key)), ...changes],
    future = estimates.filter(e => series.has(e.key));
  const gods = sanctuary(fields, at, account, series, actual);
  actual.push(...gods.events);
  const baseline = {
    account_id: request.account_id,
    world: request.world,
    snapshot_id: request.snapshot_id,
    as_of: iso(at),
    series: [...series.values()],
    events: actual
  };
  const output = project({
    ...baseline,
    events: [...actual, ...future]
  });
  for (const line of output.series) if (uncertain.has(line.key)) line.issues.push('expedition_return_overlaps_stock_observation');
  const byKey = Object.fromEntries(output.series.map(r => [r.key, r])),
    research = account + ':research_points';
  const route = task => researchRoute({
    task,
    points: byKey[research],
    events: [...actual, ...future].filter(e => e.key === research),
    at: iso(at)
  });
  const protectedRows = fields.rows.filter(r => r.entity.startsWith('city:') && r.path.startsWith('protected.')).map(r => {
    const key = r.entity + ':' + r.path.slice(10),
      target = r.value === null ? null : finite(r.value, 'protected', 0),
      stock = byKey[key]?.stock;
    return [key, {
      target,
      observed_at: r.observed_at,
      shortfall: stock != null && target !== null ? Math.max(0, target - stock) : null
    }];
  });
  Object.assign(output, {
    model_version: '1.3.0',
    building_inventory: inventory(fields.rows),
    barbarians: villages(fields, entities, at),
    sanctuary: gods.deities,
    timers: Object.fromEntries(fields.rows.filter(r => r.path.endsWith('.timer')).map(r => [r.entity + ':' + r.path, timer(r, at)])),
    protected_coverage: Object.fromEntries(protectedRows),
    research_route: route(fields.get(account, 'research.route')?.value),
    research_options: (fields.get(account, 'research.options')?.value ?? []).map(route),
    unanchored_event_ids: [...events, ...estimates].filter(e => !series.has(e.key)).map(e => e.id),
    expedition_returns_needing_fresh_stock: [...new Set([...uncertain.values()].flat())].sort(),
    conflicting_fields: fields.conflicts,
    missing_series: missing
  });
  if (request.uncertainty) output.stock_ranges = stockRanges({
    projection: baseline,
    uncertainty: request.uncertainty,
    estimates: future,
    expected: byKey
  });
  if (extras.length) output.series_definitions = extras;
  if (request.field_coverage) {
    output.field_coverage = [...fields.rows].sort((a, b) => a.entity === b.entity ? a.path < b.path ? -1 : 1 : a.entity < b.entity ? -1 : 1).map(r => {
      const age = (at - timeOf(r)) / 60e6;
      return {
        entity: r.entity,
        path: r.path,
        value: r.value,
        unit: r.unit ?? null,
        source_id: r.source_id,
        observed_at: r.observed_at,
        age_minutes: Math.round(age * 100) / 100,
        status: r.value === null ? 'null' : age > request.field_coverage.max_age_minutes ? 'stale' : 'fresh',
        use: inputs.has(keyOf(r.entity, r.path)) ? 'model_input' : 'other_field'
      };
    });
  }
  return output;
}
