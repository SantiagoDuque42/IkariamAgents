import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {turnGuidance} from '../lib/icariam/turn-guidance.mjs';

test('initial context points to scoped projections while a treaty points to its own procedure', () => {
  const opening=turnGuidance('test','arbitrate');
  assert.equal(opening.next_reads[0].arguments.view,'summary');
  const action={city_id:'island-city',domain:'diplomacy',action_type:'offer_cultural_treaty',
    evidence_required:'Offer visible in museum',approval_requirement:'recipient and message'};
  const result=turnGuidance('test','preflight',action,{execution_mode:'authorized',authorization_ref:'account-grant'});
  assert.ok(existsSync(new URL('../plugin-src/skills/'+result.reference,import.meta.url)));
  assert.equal(result.next_reads[1].arguments.record.record_id,'ops-module-diplomat-cultural-v1');
  assert.equal(result.approval_requirement,'recipient and message');
  assert.equal(turnGuidance('test','record_receipt',action).evidence_required,action.evidence_required);
});

test('generic domain resolves from the shared registry', () => {
  const result=turnGuidance('test','preflight',{domain:'espionage',action_type:'observe',city_id:'target'});
  assert.equal(result.reference,'operativo-spy/SKILL.md');
  assert.deepEqual(result.next_reads[0].arguments.fields,['name','coordinates','observed_at']);
});

import {crearDiarioTurno} from '../plugin-src/skills/operativo-ejecucion/scripts/diario-turno.mjs';
function journal(mode='authorized_adapter') {
  const calls=[];
  let revision=1,status='selected';
  async function llamar(name,args) {
    calls.push(name);
    const base={turn_id:'t',revision};
    if (name==='get_turn_context') return {...base,action:{status,action_id:'a'},details:{action:{id:'a',idempotency_key:'key'}}};
    if (args.expected_revision!==revision) throw new Error('Conflicto de revisión');
    if (name==='preflight') return {...base,execution_mode:mode,verdict:'ready'};
    if (name==='record_attempt') {
      status='dispatch_pending';
      return {...base,revision:++revision,action_id:'a',status,execution_mode:mode};
    }
    if (name==='record_receipt') {
      status=args.status;
      return {...base,revision:++revision,status,evidence_ref:args.evidence_ref};
    }
  }
  return {calls,diario:crearDiarioTurno({llamar,account_id:'demo',turn_id:'t',action_id:'a',evidencia:async()=>({})})};
}
test('legacy UI journal obtains one durable attempt, rejects another click and preserves uncertainty',async()=>{
  const {diario,calls}=journal();
  assert.equal(await diario.leer('key'),null);
  await assert.rejects(diario.reservar('another'));
  assert.equal(await diario.reservar({orden:{idempotency_key:'key'}}),true);
  assert.equal(await diario.reservar('key'),false);
  assert.equal(calls.filter(n=>n==='record_attempt').length,1);
  assert.equal((await diario.guardar('key',{estado:'por_conciliar'})).status,'unknown');
  assert.equal((await diario.guardar('key',{status:'confirmed',evidence_ref:'museum:match'})).status,'confirmed');
  assert.equal((await diario.leer('a')).reenvioBloqueado,true);
});
test('a manual preflight never opens the UI commit path',async()=>{
  const {diario,calls}=journal('manual');
  assert.equal(await diario.reservar('a'),false);
  assert.equal(calls.includes('record_attempt'),false);
});
