import { finite, iso, project, text, timestamp } from './stock.mjs';
export const materials = ['wood', 'wine', 'marble', 'crystal', 'sulfur'];
const reducers = ['carpinteria', 'prensa_vino', 'oficina_arquitecto', 'optico', 'area_pirotecnica'];
const stable = value => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])])) : Array.isArray(value) ? value.map(stable) : value;
export const same = (left, right) => JSON.stringify(stable(left)) === JSON.stringify(stable(right));
function range(row, label) {
  if (!Array.isArray(row) || row.length !== 2) throw new Error('Invalid range: ' + label);
  const low = finite(row[0], label);
  return [low, finite(row[1], label, low)];
}
export function timedEvents(rows) {
  const events = new Map();
  for (const row of rows) {
    const id = text(row.id, 'event.id');
    text(row.source_ref, 'source_ref');
    if (['net_per_hour', 'minimum', 'maximum'].some(key => key in row)) throw new Error('Estimated event must express a delta');
    const [low, high] = range(row.delta_range, 'delta_range');
    if (finite(row.delta, 'delta', low) > high) throw new Error('Nominal delta outside range');
    const early = timestamp(row.earliest_at),
      late = timestamp(row.latest_at),
      at = timestamp(row.at);
    if (!(early <= at && at <= late)) throw new Error('Nominal ETA outside range');
    const saved = {
      ...row,
      at: iso(at),
      earliest_at: iso(early),
      latest_at: iso(late)
    };
    if (events.has(id) && !same(events.get(id), saved)) throw new Error('Conflicting estimates: ' + id);
    events.set(id, saved);
  }
  return [...events.values()];
}
export function stockRanges({
  projection,
  uncertainty,
  estimates,
  expected
}) {
  const at = timestamp(projection.as_of),
    bounds = new Map();
  for (const row of projection.series) bounds.set(row.key, {
    anchor: timestamp(row.observed_at),
    low: 0,
    high: 0
  });
  for (const event of estimates) {
    const b = bounds.get(event.key);
    if (!b || timestamp(event.earliest_at) > at || timestamp(event.latest_at) <= b.anchor) continue;
    b.low += Math.min(0, event.delta_range[0]);
    b.high += Math.max(0, event.delta_range[1]);
  }
  const sides = [0, 1].map(side => {
    const series = projection.series.map(row => {
      const rate = uncertainty.rate_ranges?.[row.key];
      if (!rate || row.net_per_hour == null) return row;
      const limits = range(rate, 'rate_range');
      if (row.net_per_hour < limits[0] || row.net_per_hour > limits[1]) throw new Error('Nominal rate outside range');
      return {
        ...row,
        net_per_hour: limits[side]
      };
    });
    return new Map(project({
      ...projection,
      series
    }).series.map(row => [row.key, row.stock]));
  });
  return Object.fromEntries(Object.entries(expected).map(([key, row]) => {
    const cutoff = uncertainty.valid_until?.[key] ?? null,
      stale = cutoff !== null && timestamp(cutoff) < at;
    const known = !stale && row.stock !== null && sides.every(side => side.get(key) != null);
    const minimum = known ? Math.max(row.minimum, sides[0].get(key) + bounds.get(key).low) : null;
    const maximum = known ? sides[1].get(key) + bounds.get(key).high : null;
    return [key, {
      minimum,
      expected: row.stock,
      maximum,
      usable_space: maximum !== null && row.maximum !== null ? Math.max(0, row.maximum - maximum) : null,
      status: stale ? 'refresh_required' : known ? 'bounded' : 'missing_inputs',
      observed_at: row.observed_at,
      valid_until: cutoff
    }];
  }));
}
// Use decimal integers for calibrated percentages, including half-up ties.
function fraction(value) {
  const [whole, exp = 0] = String(value).split('e');
  const [integer, fractional = ''] = whole.split('.');
  const digits = BigInt(integer + fractional),
    power = fractional.length - Number(exp);
  return power >= 0 ? [digits, 10n ** BigInt(power)] : [digits * 10n ** BigInt(-power), 1n];
}
function discounted(base, fixed, local, cap, level, rounding) {
  const [b, B] = fraction(base),
    [f, F] = fraction(fixed),
    [l, L] = fraction(local),
    [c, C] = fraction(cap);
  const localCost = BigInt(level) * l * C,
    limit = c * L;
  const denominator = 100n * F * L * C;
  const reduction = f * L * C + F * (localCost > limit ? limit : localCost);
  if (reduction >= denominator) throw new Error('Construction discount reaches 100%');
  const n = b * (denominator - reduction),
    d = B * denominator;
  if (!['floor', 'up', 'nearest'].includes(rounding)) throw new Error('Unknown rounding');
  const add = rounding === 'floor' ? 0n : rounding === 'up' ? d - 1n : d / 2n;
  const result = Number((n + add) / d);
  if (!Number.isSafeInteger(result)) throw new Error('Cost outside safe integer range');
  return result;
}
export function effectiveCost({
  quotes,
  levels,
  material,
  model
}) {
  const reducer = reducers[materials.indexOf(material)];
  if (!reducer) throw new Error('Unknown material');
  const level = levels[reducer] ?? null;
  const verified = quotes.filter(q => q.amount != null);
  for (const q of verified) {
    finite(q.amount, 'quote', 0);
    text(q.source_ref, 'quote.source_ref');
  }
  const exact = verified.filter(q => level !== null && q.reducer_level === level);
  const result = {
    reducer_level: level
  };
  if (exact.length) {
    const amounts = exact.map(q => q.amount);
    const minimum = Math.min(...amounts),
      maximum = Math.max(...amounts);
    return minimum === maximum ? {
      ...result,
      minimum,
      maximum,
      method: 'matching_quote',
      source_ref: exact[0].source_ref
    } : {
      ...result,
      minimum,
      maximum,
      method: 'conflicting_quotes'
    };
  }
  if (model?.validated === true && level !== null) {
    const values = ['base_amount', 'other_discount_pct', 'discount_per_level_pct', 'local_discount_cap_pct'].map(k => finite(model[k], k, 0));
    const amount = discounted(...values, level, model.rounding);
    return {
      ...result,
      minimum: amount,
      maximum: amount,
      method: 'verified_base_and_discount',
      source_ref: text(model.source_ref, 'source_ref')
    };
  }
  const prior = verified.filter(q => level !== null && q.reducer_level != null && q.reducer_level <= level).sort((a, b) => b.amount - a.amount)[0];
  return prior ? {
    ...result,
    minimum: 0,
    maximum: prior.amount,
    method: 'earlier_quote_upper_bound',
    source_ref: prior.source_ref
  } : {
    ...result,
    minimum: null,
    maximum: null,
    method: 'quote_required'
  };
}
function materialDeadline(base, city, job, start, costs, uncertain, unknown, mirror) {
  const before = Math.max(timestamp(base.as_of), start - 1);
  const forecast = mirror({
    ...base,
    as_of: iso(before),
    uncertainty: {
      ...base.uncertainty,
      events: [...base.uncertainty.events, ...uncertain]
    }
  });
  const materials = Object.create(null);
  for (const [key, cost] of Object.entries(costs)) {
    const series = 'city:' + city + ':' + key;
    const stock = forecast.stock_ranges[series] ?? {},
      floor = forecast.protected_coverage[series]?.target;
    const amount = cost.maximum,
      usable = amount !== null && stock.minimum != null && !unknown.has(key);
    materials[key] = {
      cost,
      stock,
      missing_for_start: usable ? Math.max(0, amount - stock.minimum) : null,
      missing_with_protected_stock: usable && floor != null ? Math.max(0, amount + floor - stock.minimum) : null,
      expected_missing_for_start: amount !== null && stock.expected != null && !unknown.has(key) ? Math.max(0, amount - stock.expected) : null,
      earlier_debit_unknown: unknown.has(key),
      receive_before: iso(start)
    };
    if (amount !== null) uncertain.push({
      id: city + ':' + job.id + ':debit:' + key,
      key: series,
      at: iso(start),
      delta: -amount,
      earliest_at: iso(start),
      latest_at: iso(start),
      delta_range: [-amount, -cost.minimum],
      source_ref: job.source_ref
    });
  }
  return materials;
}
export function constructionPlan(request, mirror) {
  const base = request.projection,
    at = timestamp(base.as_of),
    initial = mirror(base),
    cities = new Set();
  const queues = request.queues.map(queue => {
    const city = text(queue.city_id, 'queue.city_id');
    if (cities.has(city)) throw new Error('Duplicate construction queue');
    cities.add(city);
    const levels = Object.fromEntries(Object.entries(initial.building_inventory[city] ?? {}).filter(([, v]) => 'level' in v).map(([k, v]) => [k, v.level]));
    for (const [key, level] of Object.entries(queue.observed_reducer_levels ?? {})) {
      if (!reducers.includes(key) || !Number.isSafeInteger(level) || level < 0 || key in levels && levels[key] !== level) throw new Error('Invalid or conflicting reducer level');
      levels[key] = level;
    }
    const waiting = new Set(queue.jobs.filter(j => j.status === 'waiting').flatMap(j => materials.flatMap(k => ['', city + ':'].map(prefix => JSON.stringify(['city:' + city + ':' + k, prefix + j.id + ':debit:' + k])))));
    const settings = base.uncertainty ?? {};
    const projection = {
      ...base,
      uncertainty: {
        ...settings,
        events: (settings.events ?? []).filter(e => !waiting.has(JSON.stringify([e.key, e.id])))
      }
    };
    const debits = [],
      unknown = new Set(),
      ids = new Set();
    let cursor = at + 1;
    const steps = queue.jobs.map((job, i) => {
      if (ids.has(job.id)) throw new Error('Duplicate queue entry');
      text(job.source_ref, 'construction.source_ref');
      if (!Number.isInteger(job.target_level) || job.target_level < 1) throw new Error('Invalid target level');
      const step = {
        id: job.id,
        building: job.building,
        level: job.target_level,
        prerequisites: [...ids]
      };
      ids.add(job.id);
      if (job.status === 'active' && i === 0) {
        const end = job.ends_at ? timestamp(job.ends_at) : null;
        cursor = end !== null && end >= at ? Math.max(cursor, end) : null;
        Object.assign(step, {
          status: 'active',
          ends_at: iso(end),
          check_finish: cursor === null
        });
      } else if (job.status === 'waiting') {
        const raw = job.quotes ?? {},
          model = job.cost_model ?? {};
        const names = job.materials ?? [...new Set([...Object.keys(raw), ...Object.keys(model)])];
        if (names.some(k => !materials.includes(k)) || new Set(names).size !== names.length) throw new Error('Invalid construction material list');
        const costs = Object.fromEntries([...names].sort().map(material => [material, effectiveCost({
          quotes: raw[material] ?? [],
          levels,
          material,
          model: model[material]
        })]));
        const duration = job.duration_seconds == null ? null : finite(job.duration_seconds, 'duration', 1);
        const end = cursor !== null && duration !== null ? cursor + Math.round(duration * 1e6) : null;
        Object.assign(step, {
          status: names.length ? 'awaiting_clock' : 'unknown_budget',
          starts_at: iso(cursor),
          ends_at: iso(end),
          costs
        });
        if (cursor !== null && names.length) {
          step.materials = materialDeadline(projection, city, job, cursor, costs, debits, unknown, mirror);
          const gaps = Object.values(step.materials).map(r => r.missing_for_start);
          step.status = gaps.includes(null) ? 'unknown_budget' : gaps.some(Boolean) ? 'needs_supply' : 'covered';
        }
        for (const name of names.length ? names.filter(k => costs[k].maximum === null) : materials) unknown.add(name);
        cursor = end;
      } else throw new Error('Unknown queue status or misplaced active job');
      if (cursor !== null) levels[job.building] = job.target_level;
      return step;
    });
    return {
      city_id: city,
      steps
    };
  });
  return {
    account_id: base.account_id,
    world: base.world,
    snapshot_id: base.snapshot_id,
    as_of: base.as_of,
    queues
  };
}
