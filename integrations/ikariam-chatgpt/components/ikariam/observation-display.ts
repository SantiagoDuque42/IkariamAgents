import type { City, Resource } from '../../lib/icariam/dashboard-types';

const DAY_MS = 24 * 60 * 60 * 1000;

export function observationQuality(observedAt: string | null | undefined, referenceAt: string): 'recent' | 'stale' | 'missing' {
  const observed = Date.parse(observedAt ?? '');
  const reference = Date.parse(referenceAt);
  if (!Number.isFinite(observed) || !Number.isFinite(reference) || observed > reference) return 'missing';
  return reference - observed <= DAY_MS ? 'recent' : 'stale';
}

export function cityStockObservedAt(city: City, id: Resource) {
  // For a partial update, the global date may refer to another field. Use the
  // global date only for older grouped snapshots without per-field provenance.
  return city._field_observed_at && Object.keys(city._field_observed_at).length
    ? city._field_observed_at['stocks.' + id]
    : city.observed_at;
}

type Row = { id: Resource; stock: number | null; safe: number | null; capacity: number | null };

export function stockCoverage(city: City, rows: readonly Row[], referenceAt: string) {
  let confirmed = 0;
  let unknown = 0;
  let stale = 0;
  for (const { id, stock, safe, capacity } of rows) {
    if (stock == null || safe == null || capacity == null || stock > capacity || safe > capacity) {
      unknown++;
      continue;
    }
    const quality = observationQuality(cityStockObservedAt(city, id), referenceAt);
    if (quality === 'missing') unknown++;
    else if (quality === 'stale') stale++;
    else if (stock >= safe) confirmed++;
  }
  return { confirmed, unknown, stale, fullySupplied: rows.length > 0 && confirmed === rows.length };
}

export function actionTiming(action: { at: string; latestAt?: string | null; timing?: 'on_time' | 'late' | 'unbounded' }) {
  // Older payloads do not include timing. Check the timestamps as a second
  // guard so an inconsistent payload never shows the step as on time.
  if (action.timing === 'late' || Date.parse(action.at) > Date.parse(action.latestAt ?? '')) return 'late';
  if (!Number.isFinite(Date.parse(action.latestAt ?? '')) || !Number.isFinite(Date.parse(action.at))) return 'unbounded';
  return action.timing ?? 'on_time';
}
