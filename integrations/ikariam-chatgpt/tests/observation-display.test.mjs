import test from 'node:test';
import assert from 'node:assert/strict';
import { actionTiming, observationQuality, stockCoverage } from '../components/ikariam/observation-display.ts';

const referenceAt = '2026-12-05T21:00:00Z';
const old = '2026-12-04T20:59:59Z';
const recent = '2026-12-05T20:00:00Z';
const wood = { id: 'wood', stock: 100, safe: 90, capacity: 150 };

test('only a dated recent, complete storage snapshot is green', () => {
  assert.deepEqual(stockCoverage({ observed_at: recent }, [wood], referenceAt),
    { confirmed: 1, unknown: 0, stale: 0, fullySupplied: true });
  assert.equal(stockCoverage({ observed_at: recent }, [{ ...wood, capacity: null }], referenceAt).fullySupplied, false);
  assert.equal(stockCoverage({ observed_at: recent }, [{ ...wood, stock: 160 }], referenceAt).unknown, 1);
  assert.equal(stockCoverage({ observed_at: old }, [wood], referenceAt).stale, 1);
  assert.equal(stockCoverage({ observed_at: recent, _field_observed_at: { 'stocks.wine': recent } }, [wood], referenceAt).unknown, 1);
});

test('missing or future military timestamps are not recent', () => {
  assert.equal(observationQuality(undefined, referenceAt), 'missing');
  assert.equal(observationQuality('2026-12-06T00:00:00Z', referenceAt), 'missing');
  assert.equal(observationQuality(old, referenceAt), 'stale');
  assert.equal(observationQuality(recent, referenceAt), 'recent');
});

test('the 136-second mismatch is late even if an old payload says on_time', () => {
  const at = '2026-12-05T13:21:40+01:00';
  assert.equal(actionTiming({ at, latestAt: '2026-12-05T13:19:24+01:00', timing: 'on_time' }), 'late');
  assert.equal(actionTiming({ at, latestAt: at }), 'on_time');
  assert.equal(actionTiming({ at, latestAt: null }), 'unbounded');
  assert.equal(actionTiming({ at, latestAt: null, timing: 'late' }), 'late');
});
