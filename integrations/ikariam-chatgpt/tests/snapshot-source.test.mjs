import test from 'node:test';
import assert from 'node:assert/strict';
import {savedSnapshot} from '../outputs/service-test.mjs';
import {turnToolSchemas} from '../lib/icariam/turn-inputs.mjs';

test('a saved snapshot fixes the revision used for arbitration and subsequent preflight', async()=>{
  const ref = {kind:'report',record_id:'cut',revision:4};
  const source = {kind:'snapshot',account_id:'test',data:{revisions:{'account:test':1}}};
  const db = {prepare(){return {bind(owner,account,kind,id){
    assert.deepEqual([owner,account,kind,id],['owner','test','report','cut']);
    return {first:()=>({revision:4,data:JSON.stringify({content:JSON.stringify({snapshot:source})})})};
  }}}};
  const result=await savedSnapshot(db,['owner','test'],ref);
  assert.equal(result.data.revisions['report:cut'],4);
  await assert.rejects(savedSnapshot(db,['owner','test'],{...ref,revision:3}),{code:'revision_conflict'});
  const args={account_id:'test',turn_id:'t',request:{},expected_revision:1};
  assert.ok(turnToolSchemas.arbitrate.safeParse({...args,snapshot_ref:ref}).success);
  assert.equal(turnToolSchemas.arbitrate.safeParse({...args,snapshot_ref:ref,snapshot:source}).success,false);
});
