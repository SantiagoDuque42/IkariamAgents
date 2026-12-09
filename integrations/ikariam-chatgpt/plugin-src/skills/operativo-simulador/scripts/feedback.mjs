import { defineSeries, mirror, observations, timer } from './empire.mjs';
import { finite, iso, text, timestamp } from './stock.mjs';
import { materials, same } from './stock-planning.mjs';
const comparable = () => ({
  status: 'no_comparable_forecast'
});
const scopeMatches = (a, b) => text(a.account_id, 'account_id') === text(b.account_id, 'account_id') && text(a.world, 'world') === text(b.world, 'world');
function compareValue(observed, expected, tolerance = 0) {
  if (!Number.isFinite(observed) || !Number.isFinite(expected)) return comparable();
  const delta = observed - expected,
    error = Math.abs(delta);
  return {
    status: error > tolerance ? 'diverged' : 'within_tolerance',
    observed,
    projected: expected,
    delta,
    absolute_error: error,
    absolute_tolerance: tolerance
  };
}
function compareTimer(row, expected) {
  const seen = timer(row, timestamp(row.observed_at));
  if (!seen || !expected) return comparable();
  const gap = Math.max(0, timestamp(seen.earliest_at) - timestamp(expected.latest_at), timestamp(expected.earliest_at) - timestamp(seen.latest_at)) / 1e6;
  return {
    status: gap ? 'diverged' : 'within_tolerance',
    absolute_error_seconds: gap,
    projected_window: [expected.earliest_at, expected.latest_at],
    observed_window: [seen.earliest_at, seen.latest_at]
  };
}
function compareVillage(row, village) {
  const name = row.path.slice('barbarians.'.length),
    level = village.level_last_seen,
    value = row.value;
  if (name === 'level') return {
    ...compareValue(value, level),
    baseline: 'last_observation'
  };
  if (level == null || value?.level !== level) return comparable();
  if (name === 'rebuild') return compareTimer(row, village[name]);
  const expected = village[name] ?? village.reference?.[name],
    baseline = village[name] != null ? 'last_observation' : 'community_reference';
  if (expected && value.value && typeof expected === 'object' && typeof value.value === 'object') {
    const components = Object.fromEntries(Object.entries(value.value).filter(([k]) => expected[k] != null).map(([k, v]) => [k, compareValue(v, expected[k])]));
    const outcomes = Object.values(components);
    return {
      components,
      baseline,
      status: outcomes.some(r => r.status === 'diverged') ? 'diverged' : outcomes.length ? 'within_tolerance' : 'no_comparable_forecast'
    };
  }
  return {
    ...compareValue(value.value, expected),
    baseline
  };
}
function compareReading(row, prediction, tolerances) {
  const {
      entity,
      path
    } = row,
    building = /^(buildings|building_positions)\.([^.]+)$/.exec(path);
  if (entity.startsWith('city:') && building && Number.isInteger(row.value) && row.value >= 0) {
    const expected = prediction.building_inventory[entity.slice(5)]?.[building[2]]?.[building[1] === 'buildings' ? 'level' : 'position'];
    return {
      ...compareValue(row.value, expected),
      baseline: 'last_observation'
    };
  }
  for (const [suffix, stock, unit, rate, cap] of defineSeries(entity, 'account:' + prediction.account_id, prediction.series_definitions ?? [])) {
    const field = path === stock ? 'stock' : path === rate ? 'net_per_hour' : materials.includes(suffix) && path === cap ? 'maximum' : null;
    if (!field) continue;
    if (field !== 'net_per_hour' && (row.unit ?? unit) !== unit) return {
      status: 'different_unit'
    };
    const key = entity + ':' + suffix,
      value = prediction.series.find(s => s.key === key)?.[field];
    return compareValue(row.value, value, field === 'stock' ? finite(tolerances[key] ?? 0, 'absolute_tolerance', 0) : 0);
  }
  if (entity.startsWith('island:') && path.startsWith('barbarians.')) return compareVillage(row, prediction.barbarians.islands[entity.slice(7)] ?? {});
  if (entity.startsWith('deity:') && ['benevolence', 'daily_blessing'].includes(path)) return compareTimer(row, prediction.sanctuary[entity.slice(6)]?.[path]);
  if (path.endsWith('.timer')) return compareTimer(row, prediction.timers[entity + ':' + path]);
  return comparable();
}
export function feedback(request) {
  const {
    batch,
    previous
  } = request;
  if (batch.kind !== 'observation_batch' || !scopeMatches(batch, request)) throw new Error('Invalid observation batch scope or kind');
  if (previous && !scopeMatches(previous.request, request)) throw new Error('Incompatible previous projection');
  const collected = timestamp(batch.created_at),
    issued = previous ? timestamp(previous.created_at) : collected;
  const kinds = new Map(batch.data.sources.map(s => [s.id, s.kind])),
    times = new Map();
  for (const row of batch.data.fields) {
    if (!kinds.has(row.source_id)) throw new Error('Unknown source');
    if (!['capture', 'transcription', 'registry', 'authorized_adapter'].includes(kinds.get(row.source_id))) continue;
    const at = timestamp(row.observed_at);
    if (at > collected) continue;
    if (!times.has(at)) times.set(at, []);
    times.get(at).push(row);
  }
  const anchors = observations(request.anchors ?? [], collected),
    updates = new Map(),
    comparisons = [],
    coverage = {};
  for (const at of [...times.keys()].sort((a, b) => a - b)) {
    const cut = observations(times.get(at), at);
    let forecast;
    for (const [key, row] of cut.selected) {
      const prior = anchors.selected.get(key),
        last = prior ? timestamp(prior.observed_at) : null;
      let reconciliation = 'update';
      if (cut.ties.has(key) || at === last && anchors.ties.has(key)) reconciliation = 'conflict';else if (last !== null && at <= last) reconciliation = at < last ? 'stale' : same([row.value, row.unit ?? null], [prior.value, prior.unit ?? null]) ? 'duplicate' : 'conflict';
      let result = {
        status: 'no_prior_forecast'
      };
      if (previous && issued < at && !['duplicate', 'conflict'].includes(reconciliation)) {
        forecast ??= mirror({
          ...previous.request,
          as_of: iso(at)
        });
        result = compareReading(row, forecast, request.stock_tolerance ?? {});
      }
      if (result.status === 'different_unit') reconciliation = 'conflict';
      if (reconciliation === 'update') updates.set(key, row);
      if (reconciliation === 'conflict' && (last === null || at >= last)) updates.delete(key);
      coverage[reconciliation] = (coverage[reconciliation] ?? 0) + 1;
      comparisons.push({
        entity: row.entity,
        path: row.path,
        observed_at: row.observed_at,
        source_id: row.source_id,
        reconciliation,
        ...result
      });
    }
  }
  return {
    model_version: '1.3.0',
    account_id: request.account_id,
    world: request.world,
    batch_id: batch.id,
    projection_id: previous?.id ?? null,
    coverage,
    comparisons,
    anchor_updates: [...updates.values()]
  };
}
export function calibrate(request) {
  const windows = [];
  for (const r of request.windows) {
    if (!scopeMatches(r, request) || r.regime !== request.regime || r.key !== request.key) throw new Error('Incompatible calibration windows');
    const start = timestamp(r.start),
      end = timestamp(r.end);
    if (end <= start) throw new Error('Invalid calibration interval');
    if (r.verified_clean === true && r.evidence_ref) windows.push({
      start,
      end,
      hours: (end - start) / 3.6e9,
      residual: finite(r.residual, 'residual')
    });
  }
  windows.sort((a, b) => a.start - b.start || a.end - b.end);
  if (windows.length < 3 || windows.some((r, i) => i && windows[i - 1].end > r.start)) return {
    status: 'insufficient_independent_windows',
    usable_windows: windows.length
  };
  const train = windows.slice(0, -1).map(w => w.residual / w.hours).sort((a, b) => a - b);
  const correction = (train[Math.floor((train.length - 1) / 2)] + train[Math.floor(train.length / 2)]) / 2;
  const held = windows.at(-1),
    before = Math.abs(held.residual),
    after = Math.abs(held.residual - correction * held.hours);
  const improves = after < before && train.every(x => x * correction > 0);
  return {
    status: improves ? 'candidate' : 'rejected',
    delta_per_hour: improves ? correction : null,
    error_before: before,
    error_after: after,
    usable_windows: windows.length
  };
}
