// Inputs and outputs use the historical series v1 contract; internally dates are UTC microseconds.
const HOUR = 3_600_000_000;
const EVENTS = ['delta', 'net_per_hour', 'minimum', 'maximum'];
const own = (obj, key) => Object.hasOwn(obj, key);
export function finite(value, label, min = -Infinity) {
  if (!Number.isFinite(value) || value < min) throw new RangeError(label + ': invalid number');
  return value;
}
export function text(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(label + ': expected text');
  return value;
}
function nullable(value, label, min) {
  return value === null ? null : finite(value, label, min);
}
export function timestamp(value) {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(Z|[+-]\d{2}:?\d{2})$/i.exec(value);
  if (!match) throw new Error('Invalid timestamp or missing timezone');
  const date = new Date(match[1] + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== match[1] || +match[2].slice(0, 2) > 23) {
    throw new Error('Invalid calendar date');
  }
  const exact = Date.parse(match[1] + 'T' + match[2] + ':' + (match[3] ?? '00') + match[5]) * 1000 + Number((match[4] ?? '').padEnd(6, '0'));
  if (!Number.isSafeInteger(exact)) throw new Error('Timestamp outside supported precision');
  return exact;
}
export function iso(at) {
  if (at === null) return null;
  const seconds = Math.floor(at / 1e6);
  const fraction = Math.round(at - seconds * 1e6);
  return new Date(seconds * 1000).toISOString().slice(0, -5) + (fraction ? '.' + String(fraction).padStart(6, '0') : '') + 'Z';
}
export function boundedChange(stock, delta, minimum = 0, maximum = null) {
  const raw = finite(stock + delta, 'projected stock');
  // If observed stock is above the cap it remains available until consumed.
  const ceiling = Math.max(stock, maximum ?? Infinity);
  return {
    stock: Math.max(minimum, Math.min(ceiling, raw)),
    overflow: Math.max(0, raw - ceiling)
  };
}
export function projectBalance({
  stock,
  net_per_hour,
  hours,
  capacity
}) {
  if (capacity !== undefined && stock > capacity) throw new Error('El inventario inicial supera la capacidad indicada.');
  const delta = net_per_hour * hours;
  const result = boundedChange(stock, delta, 0, capacity);
  return {
    operation: 'projection',
    projected_stock: result.stock,
    unconstrained_stock: stock + delta,
    hours_until_empty: net_per_hour < 0 ? stock / -net_per_hour : null,
    hours_until_full: capacity !== undefined && net_per_hour > 0 ? (capacity - stock) / net_per_hour : null,
    overflow: result.overflow,
    assumption: 'Flujo neto constante, sin nuevos envíos, consumos puntuales ni cambios de bonificaciones. El modelo deja de describir la actividad tras agotamiento.'
  };
}
function scope(request) {
  return {
    account_id: text(request.account_id, 'account_id'),
    world: text(request.world, 'world')
  };
}
function checkBounds(min, max) {
  if (max !== null && max < min) throw new Error('Maximum below minimum');
}
function indexEvents(rows, series) {
  const unique = new Map(),
    grouped = new Map();
  for (const row of rows) {
    const id = text(row.id, 'event.id'),
      key = text(row.key, 'event.key'),
      at = timestamp(row.at);
    if (!series.has(key)) throw new Error('Unknown series for event ' + id);
    const changes = {};
    for (const field of EVENTS.filter(name => own(row, name))) {
      const min = ['minimum', 'maximum'].includes(field) ? 0 : -Infinity;
      changes[field] = ['net_per_hour', 'maximum'].includes(field) ? nullable(row[field], field, min) : finite(row[field], field, min);
    }
    if (!Object.keys(changes).length) throw new Error('Empty event ' + id);
    const event = {
      id,
      key,
      at,
      changes
    };
    if (unique.has(id)) {
      if (JSON.stringify(event) !== JSON.stringify(unique.get(id))) throw new Error('Conflicting duplicate event ' + id);
      continue;
    }
    unique.set(id, event);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(event);
  }
  for (const events of grouped.values()) events.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return grouped;
}
class Series {
  constructor(row) {
    this.now = timestamp(row.observed_at);
    const minimum = finite(own(row, 'minimum') ? row.minimum : 0, 'minimum', 0);
    const maximum = nullable(row.maximum ?? null, 'maximum', 0);
    checkBounds(minimum, maximum);
    this.result = {
      key: text(row.key, 'key'),
      unit: text(row.unit, 'unit'),
      observed_at: iso(this.now),
      stock: nullable(row.stock, 'stock', 0),
      net_per_hour: nullable(row.net_per_hour ?? null, 'rate'),
      minimum,
      maximum,
      first_empty_at: null,
      first_full_at: null,
      lost_to_capacity: 0,
      unmet_delta: 0,
      applied_event_ids: [],
      issues: []
    };
    if (row.stock === null) this.unknown('unknown_initial_stock');else if (row.stock < minimum) throw new Error('Observed stock below minimum');else if (maximum !== null && row.stock > maximum) this.result.issues.push('observed_stock_above_capacity');
    this.mark();
  }
  mark() {
    const r = this.result;
    if (r.stock === null) return;
    if (r.stock <= r.minimum) r.first_empty_at ??= iso(this.now);
    if (r.maximum !== null && r.stock >= r.maximum) r.first_full_at ??= iso(this.now);
  }
  unknown(issue) {
    const r = this.result;
    r.stock = r.lost_to_capacity = r.unmet_delta = null;
    if (!r.issues.includes(issue)) r.issues.push(issue);
  }
  change(delta) {
    const r = this.result;
    if (r.stock === null) return;
    const gain = boundedChange(r.stock, delta, r.minimum, r.maximum);
    r.stock = gain.stock;
    r.lost_to_capacity += gain.overflow;
  }
  advance(to) {
    if (this.now >= to) return;
    const r = this.result;
    if (r.stock !== null) {
      if (r.net_per_hour === null) this.unknown('unknown_net_rate');else {
        const delta = r.net_per_hour * ((to - this.now) / HOUR);
        const bound = delta > 0 ? r.maximum : r.minimum;
        if (bound !== null && delta !== 0 && (delta > 0 ? r.stock + delta >= bound : r.stock + delta <= bound)) {
          const field = delta > 0 ? 'first_full_at' : 'first_empty_at';
          r[field] ??= iso(this.now + Math.round((bound - r.stock) / r.net_per_hour * HOUR));
        }
        this.change(delta);
      }
    }
    this.now = to;
  }
  apply({
    id,
    changes
  }) {
    const r = this.result;
    for (const name of ['minimum', 'maximum', 'net_per_hour']) if (own(changes, name)) r[name] = changes[name];
    checkBounds(r.minimum, r.maximum);
    if (r.stock !== null && r.stock < r.minimum) this.unknown('minimum_above_projected_stock');
    const delta = changes.delta ?? 0;
    if (r.stock !== null && r.stock + delta < r.minimum) {
      r.unmet_delta += r.minimum - r.stock - delta;
      if (!r.issues.includes('event_exceeds_projected_stock')) r.issues.push('event_exceeds_projected_stock');
    }
    this.change(delta);
    this.mark();
    r.applied_event_ids.push(id);
  }
  output() {
    const r = this.result;
    return {
      ...r,
      free_capacity: r.stock === null || r.maximum === null ? null : Math.max(0, r.maximum - r.stock)
    };
  }
}
export function project(request) {
  const fields = scope(request),
    snapshot_id = text(request.snapshot_id, 'snapshot_id'),
    at = timestamp(request.as_of);
  const series = new Map();
  for (const row of request.series) {
    const line = new Series(row);
    if (series.has(row.key) || line.now > at) throw new Error('Duplicate or future observation: ' + row.key);
    series.set(row.key, line);
  }
  const events = indexEvents(request.events ?? [], series);
  for (const [key, line] of series) {
    const observed = line.now;
    for (const event of events.get(key) ?? []) {
      if (event.at <= observed || event.at > at) continue;
      line.advance(event.at);
      line.apply(event);
    }
    line.advance(at);
  }
  return {
    schema_version: '1.0.0',
    ...fields,
    snapshot_id,
    as_of: iso(at),
    series: Array.from(series.values(), line => line.output())
  };
}
export function compare(request) {
  const fields = scope(request),
    p = request.projection;
  if (p.schema_version !== '1.0.0' || fields.world !== p.world || fields.account_id !== p.account_id) throw new Error('Incompatible projection scope or version');
  const at = timestamp(p.as_of),
    seen = new Map(),
    forecast = new Map(),
    observations = [];
  for (const row of p.series) {
    text(row.key, 'series.key');
    text(row.unit, 'series.unit');
    nullable(row.stock, 'series.stock', 0);
    if (forecast.has(row.key)) throw new Error('Duplicate projection series');
    forecast.set(row.key, row);
  }
  for (const row of request.observations) {
    const key = text(row.key, 'key'),
      unit = text(row.unit, 'unit'),
      observedAt = timestamp(row.observed_at);
    const observed = finite(row.stock, 'stock', 0),
      tolerance = finite(own(row, 'absolute_tolerance') ? row.absolute_tolerance : 0, 'tolerance', 0);
    const id = JSON.stringify([key, unit, observedAt]),
      fingerprint = JSON.stringify([observed, tolerance]);
    if (seen.has(id)) {
      if (seen.get(id) !== fingerprint) throw new Error('Conflicting observations');
      continue;
    }
    seen.set(id, fingerprint);
    const expected = forecast.get(key);
    let status,
      projected = null,
      delta = null,
      absolute = null,
      relative = null;
    if (!expected) status = 'unknown_series';else if (unit !== expected.unit) status = 'different_unit';else if (at !== observedAt) status = 'different_time';else if (expected.stock === null) status = 'unavailable_projection';else {
      projected = expected.stock;
      delta = observed - projected;
      absolute = Math.abs(delta);
      relative = observed === 0 ? null : finite(absolute / observed, 'relative error');
      status = absolute <= tolerance ? 'within_tolerance' : 'diverged';
    }
    observations.push({
      key,
      unit,
      observed_at: iso(observedAt),
      projected,
      observed,
      delta,
      absolute_error: absolute,
      relative_error: relative,
      absolute_tolerance: tolerance,
      status
    });
  }
  return {
    schema_version: '1.0.0',
    ...fields,
    snapshot_id: text(p.snapshot_id, 'snapshot_id'),
    as_of: iso(at),
    observations
  };
}
export function researchRoute({
  task,
  points,
  events,
  at
}) {
  if (!task) return null;
  const {
    objetivos: targets
  } = task;
  if (!points) return {
    targets,
    issues: ['research_points_missing'],
    steps: []
  };
  const line = new Series({
    ...points,
    observed_at: at
  });
  const queue = (indexEvents(events, new Set([points.key])).get(points.key) ?? []).filter(e => e.at > line.now);
  const steps = [],
    issues = [...(task.datos_pendientes ?? [])];
  let index = 0;
  for (const step of task.pasos) {
    const cost = nullable(step.puntos ?? null, 'research cost', 0);
    let eta = null;
    while (!issues.length && cost !== null && line.result.stock !== null) {
      const {
        net_per_hour: rate,
        stock,
        maximum
      } = line.result;
      if (stock >= cost) {
        eta = line.now;
        break;
      }
      const reachable = rate > 0 && (maximum === null || cost <= maximum);
      const target = reachable ? line.now + Math.round((cost - stock) / rate * HOUR) : Infinity;
      const next = queue[index];
      if (Number.isFinite(target) && (!next || target < next.at)) {
        line.advance(target);
        line.result.stock = cost;
        eta = target;
        break;
      }
      if (!next || rate === null) break;
      line.advance(next.at);
      while (queue[index]?.at === next.at) line.apply(queue[index++]);
    }
    if (eta === null && !issues.length) issues.push('research_step_undetermined');
    if (eta !== null) line.apply({
      id: 'scenario:research:' + step.id,
      changes: {
        delta: -cost
      }
    });
    steps.push({
      id: step.id,
      name: step.nombre,
      points: cost,
      affordable_at: iso(eta)
    });
  }
  return {
    targets,
    issues,
    steps
  };
}
