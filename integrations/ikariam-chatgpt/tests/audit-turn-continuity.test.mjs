import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkTurnContinuity } from '../plugin-src/skills/operativo-orquestador/scripts/check-turn-continuity.mjs';
import { executionDashboard } from '../lib/icariam/execution-dashboard.ts';
const at = (hhmm) => '2026-12-05T' + hhmm + ':00+01:00';

test('replay: scheduled, lost access, uncertain click, receipt, then diary-only recovery', () => {
  const occurrenceAt = at('11:54');
  const openedAt = at('11:56');
  const closedAt = at('12:07');
  assert.equal(checkTurnContinuity({ occurrenceAt }).next, 'check_opening');
  assert.equal(checkTurnContinuity({ occurrenceAt, access: 'blocked' }).next, 'verify_access');
  const opening = { occurrenceAt, openedAt, policyRevision: 7 };
  const failed = checkTurnContinuity({ ...opening, orders: [{ id: 'opaque-move', state: 'dispatch_pending' }] });
  assert.equal(failed.next, 'reconcile_before_retry');
  assert.equal(failed.delaySeconds, 120);
  assert.deepEqual(failed.unresolved, ['opaque-move']);
  const close = { ...opening, closedAt, access: 'verified', orders: [{ id: 'opaque-move', state:'delivered' }] };
  const diary = checkTurnContinuity({ ...close, journal: { status:'failed' } });
  assert.equal(diary.confirmedClose, true);
  assert.equal(diary.next, 'publish_journal_only');
  assert.equal(diary.policyRevision, '7');
  assert.equal(checkTurnContinuity({ ...close }).next,'check_journal_only');
  assert.equal(checkTurnContinuity({ ...close, journal: { status:'published', ref:'diary', observed_at:at('12:09') } }).next,'closed');
});

test('same UTC occurrence is flagged, not hidden or silently counted as unique', () => {
  const records = ['a','b'].map((id, i) => ({ kind:'report', record_id:'ops-cycle-'+id, account_id:'fixture',
    revision:1, updated_at:at('12:00'), data:{ content:JSON.stringify({ cycle_id:id, execution:{
      scheduled_at:i ? '2026-12-05T10:54:00Z' : at('11:54'), opened_at:at('11:55'),
    }}) } }));
  const { turns } = executionDashboard(records,new Map(),Date.parse(at('12:00')));
  assert.equal(turns.length, 2);
  assert.ok(turns.every(x=>x.sameOccurrence===2 && x.continuity.delaySeconds===60));
});
