import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,input} from './fixtures/turn-service.mjs';

async function start(call, turn_id, proposal) {
  await call('open_turn', {turn_id});
  return call('arbitrate', {turn_id, expected_revision:1, ...proposal});
}

test('Pruebas sucesivas quedan paginadas y una repetición histórica no reabre una orden', async () => {
  const {call,sql} = setup();
  const turn_id='proofs', action_id='build-evidence';
  await start(call,turn_id,input('evidence',5));
  const attempt = await call('record_attempt',{turn_id, action_id, expected_revision:2, authorization_ref:'Entrega manual'});
  const write = (expected_revision,status,evidence_ref) =>
    call('record_receipt',{turn_id,action_id,expected_revision,status,evidence_ref});
  let revision=attempt.revision;
  for(let i=1;i<=7;i++) revision=(await write(revision,'issued','Evidencia '+i)).revision;
  revision=(await write(revision,'confirmed','Edificio al nivel objetivo')).revision;
  const replay=await write(3,'issued','Evidencia 1');
  assert.equal(replay.replayed,true);
  assert.equal(replay.revision,revision);
  assert.equal(replay.action.status,'confirmed');
  const first=await call('get_turn_context',{turn_id,action_id,limit:3});
  assert.equal(first.receipt.data.evidence_refs.length,5);
  assert.deepEqual(first.evidence.map(row=>row.evidence_ref),['Edificio al nivel objetivo','Evidencia 7','Evidencia 6']);
  const rest=await call('get_turn_context',{turn_id,action_id,after:first.next_after,limit:10});
  assert.deepEqual(rest.evidence.map(row=>row.evidence_ref),['Evidencia 5','Evidencia 4','Evidencia 3','Evidencia 2','Evidencia 1']);
  assert.equal(rest.next_after,null);
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM icariam_turn_evidence').get().n,8);
  sql.close();
});

test('El intento ambiguo anterior impide repetir su operación y deja disponible otra ciudad', async () => {
  const {call,sql}=setup();
  let selected=await start(call,'first',input('first',5));
  assert.deepEqual(selected.selected,['build-first']);
  await call('record_attempt',{turn_id:'first',action_id:'build-first',expected_revision:2,authorization_ref:'Entrega manual'});
  await call('record_receipt',{turn_id:'first',action_id:'build-first',expected_revision:3,status:'unknown',evidence_ref:'Pérdida de acceso'});
  await call('close_turn',{turn_id:'first',expected_revision:4});
  const proposed=input('repeat',5);
  const a=proposed.request.proposals[0].data.alternatives[0];
  a.action_type='queue_construction';
  const independent={...structuredClone(a),id:'other',idempotency_key:'other-city',city_id:'other-city',
    order_effect:{target_id:'3',parameters:{level:2}},claims:{}};
  proposed.request.proposals[0].data.alternatives.push(independent);
  proposed.request.assessments.other=structuredClone(proposed.request.assessments[a.id]);
  selected=await start(call,'second',proposed);
  assert.equal(selected.selected.length,2);
  const args={turn_id:'second',expected_revision:2,authorization_ref:'Entrega manual'};
  const repeated=await call('record_attempt',{...args,action_id:a.id});
  assert.equal(repeated.verdict,'reconcile');
  assert.ok(repeated.errors.includes('first/build-first'));
  const other=await call('record_attempt',{...args,action_id:'other'});
  assert.equal(other.status,'manual_pending');
  sql.close();
});
