import test from 'node:test';
import assert from 'node:assert/strict';
import { modelResult } from '../lib/icariam/model-result.mjs';

test('ledger writes return ids and revision without the merged record', () => {
  const saved = { saved: true, account_id: 'a', kind: 'note', record_id: 'ops-state-v1',
    data: { title: 't', content: '{"x":1}' }, revision: 4, updated_at: '2026-12-09T10:00:00.000Z', game_action_executed: false };
  for (const name of ['save_account', 'save_city', 'save_entry']) {
    assert.deepEqual(modelResult(name, saved), {
      saved: true, account_id: 'a', kind: 'note', record_id: 'ops-state-v1', revision: 4,
      updated_at: '2026-12-09T10:00:00.000Z', game_action_executed: false,
    });
  }
});

test('reads and other tools pass through unchanged', () => {
  const read = { records: [{ kind: 'city', data: { name: 'X' } }], next_cursor: null };
  assert.equal(modelResult('get_account', read), read);
  assert.equal(modelResult('save_trade', read), read);
  assert.equal(modelResult('save_entry', null), null);
});
