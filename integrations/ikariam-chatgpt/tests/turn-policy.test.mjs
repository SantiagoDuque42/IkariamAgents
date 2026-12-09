import test from 'node:test';
import assert from 'node:assert/strict';
import {turnPolicy} from '../lib/icariam/turn-policy.mjs';

const identity = {account_id:'example', world:'s1-demo'};
const now = '2026-12-10T00:00:00Z';
function account() {
  return {...identity, world:'Demo', server_code:identity.world, account_preferences:{
    construction:{priority_city_id:'research-port'},
    turn_execution:{...identity, world:'Demo', mode:'authorized_adapter', adapter_id:'authorized-game',
      authorization:{status:'active', source:'user_instruction', scope:'Ordinary orders of this account',
        recorded_at:'2026-12-01T10:00:00Z', action_types:['build', 'build']}}}};
}

test('existing scoped authorizations survive without promoting cross-account and expired grants', () => {
  const cfg = account();
  assert.equal(turnPolicy({}, now, identity).execution_mode, 'manual');
  assert.equal(turnPolicy(cfg, now, {...identity, account_id:'other'}).priority_city_id, null);
  assert.equal(turnPolicy(cfg, now, {...identity, world:'Other'}).execution_mode, 'manual');
  assert.equal(turnPolicy(cfg, now, {...identity, world:'Demo', server_code:'s9-other'}).execution_mode, 'manual');
  assert.deepEqual(turnPolicy(cfg, now, identity).allowed_action_types, ['build']);
  assert.equal(turnPolicy(cfg, now, identity).execution_mode, 'authorized');
  cfg.account_preferences.turn_execution.authorization.expires_at = now;
  assert.equal(turnPolicy(cfg, now, identity).execution_mode, 'manual');
  cfg.account_preferences.turn_execution.authorization.expires_at = 'bad-date';
  assert.equal(turnPolicy(cfg, now, identity).execution_mode, 'manual');
});

test('one-off requests require explicit active status and future expiry, and expose only a record reference', () => {
  const cfg = account();
  const rule = {id:'wine-test', kind:'market_order', status:'active', record_id:'market-test', expires_at:'2026-12-10T00:01:00Z'};
  cfg.operational_rules = [rule, {...rule, id:'replaced', status:'superseded'}, {...rule, id:'old', expires_at:now},
    {...rule, id:'missing-end', expires_at:null}, {...rule, id:'not-yet', starts_at:'2027-01-01T00:00:00Z'}];
  assert.deepEqual(turnPolicy(cfg,now,identity).active_rules, [{id:rule.id,kind:rule.kind,record_id:rule.record_id,expires_at:rule.expires_at}]);
});
