import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,input} from './fixtures/turn-service.mjs';
test('Turno 2.0 conserva reservas entre cierres, bloquea doble entrega y libera con evidencia',async()=>{
  const {call,sql}=setup();
  let t=await call('open_turn',{turn_id:'t1'});
  assert.equal(t.revision,1);
  assert.equal((await call('open_turn',{turn_id:'t2'})).turn_id,'t1');
  t=await call('arbitrate',{turn_id:'t1',expected_revision:1,...input()});
  assert.deepEqual(t.selected,['build-a']);
  let args={turn_id:'t1',expected_revision:2,action_id:'build-a'};
  assert.equal((await call('preflight',args)).verdict,'awaiting_authorization');
  args.authorization_ref='Confirmación de entrega manual';
  assert.equal((await call('preflight',args)).verdict,'ready');
  const results=await Promise.allSettled([call('record_attempt',args),call('record_attempt',args)]);
  assert.equal(results.filter(x=>x.value?.status==='manual_pending').length,1);
  assert.equal((await call('record_attempt',args)).verdict,'reconcile');
  delete args.authorization_ref;
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM icariam_reservations WHERE status='held'").get().n,1);
  assert.equal((await call('record_receipt',{...args,expected_revision:3,status:'unknown',evidence_ref:'Interfaz desconectada'})).action.status,'unknown');
  assert.equal((await call('close_turn',{turn_id:'t1',expected_revision:4})).status,'partial');
  await call('open_turn',{turn_id:'t2'});
  const ctx=await call('get_turn_context',{turn_id:'t2'});
  assert.deepEqual(ctx.earlier_pending.map(x=>x.action_id),['build-a']);
  assert.deepEqual((await call('arbitrate',{turn_id:'t2',expected_revision:1,...input('b')})).selected,[]);
  await call('record_receipt',{...args,expected_revision:5,status:'failed_no_effect',evidence_ref:'Cola vacía, sin movimiento ni débito'});
  assert.equal((await call('get_turn_context',{turn_id:'t1'})).status,'reconciled');
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM icariam_reservations WHERE status='held'").get().n,0);
  await assert.rejects(call('record_receipt',{...args,expected_revision:6,status:'confirmed',evidence_ref:'Cambio'}),e=>e.code==='invalid_transition');
  await call('close_turn',{turn_id:'t2',expected_revision:2});
  await call('open_turn',{turn_id:'t3'});
  assert.deepEqual((await call('arbitrate',{turn_id:'t3',expected_revision:1,...input('c')})).selected,['build-c']);
  sql.close();
});

test('La migración antigua conserva pendientes accionables y el modo autorizado precisa evidencia de acceso',async()=>{
  const state={reservations:[{idempotency_key:'old',claims:{'city:demo-city:wood':100},state:'committed_awaiting_debit'}],
    dispatch_intents:{old:{state:'issued',receipt_entry_id:'prior-receipt'}},pending_reconciliations:[{receipt_entry_id:'prior-receipt'}]};
  const config={account_id:'demo-account',world:'demo-world',account_preferences:{turn_execution:{
    account_id:'demo-account',world:'demo-world',mode:'authorized_adapter',adapter_id:'authorized-game',
    authorization:{source:'user_instruction',status:'active',scope:'Operaciones rutinarias',recorded_at:new Date(Date.now()-30000).toISOString()}}}};
  const {call,sql}=setup(state,config);
  await call('open_turn',{turn_id:'t1'});
  const ctx=await call('get_turn_context',{turn_id:'t1'});
  assert.equal(ctx.policy.execution_mode,'authorized');
  assert.equal(ctx.earlier_pending.length,1);
  assert.equal((await call('get_turn_context',{turn_id:'legacy-v1',action_id:'legacy-1'})).details.refs.includes('prior-receipt'),true);
  assert.deepEqual((await call('arbitrate',{turn_id:'t1',expected_revision:1,...input('a',100,1)})).selected,['build-a']);
  const args={turn_id:'t1',action_id:'build-a',expected_revision:2};
  assert.equal((await call('record_attempt',args)).verdict,'adapter_unavailable');
  const result=await call('record_attempt',{...args,game_session:{adapter_id:'authorized-game',can_dispatch:true,account_id:'demo-account',
    world:'demo-world',observed_at:new Date().toISOString(),evidence_ref:'Pestaña del mundo verificada'}});
  assert.equal(result.status,'dispatch_pending');
  await call('record_receipt',{...args,expected_revision:3,status:'issued',milestone:'started',evidence_ref:'Construcción iniciada'});
  await assert.rejects(call('record_receipt',{...args,expected_revision:4,status:'unknown',evidence_ref:'Perdida de sesión'}),e=>e.code==='invalid_transition');
  const done=await call('record_receipt',{...args,expected_revision:4,status:'confirmed',milestone:'completed',evidence_ref:'Nivel observado'});
  assert.equal(done.action.status,'confirmed');
  const again=await call('record_receipt',{...args,expected_revision:4,status:'confirmed',milestone:'completed',evidence_ref:'Nivel observado'});
  assert.equal(again.replayed,true);
  sql.close();
});

test('Debugger pausa el módulo, conserva permisos y se reactiva una vez con corrección verificada',async()=>{
  const {call,sql}=setup({reservations:[],dispatch_intents:{prior:{state:'issued',order_effect_key:'demo-city:queue_construction:7:2'}}});
  const base={module_id:'operativo-orquestador'};
  const review=args=>call('review_turn_module',{...base,...args});
  const parameters={operation:'inspect_queue',parameters:{city:'demo-city'},material_revisions:{'city:demo-city':1},error_code:'view_missing'};
  assert.equal((await review({operation:'debug',parameters,expected_revision:0})).status,'ready');
  assert.equal((await review({operation:'debug',parameters,expected_revision:1})).status,'paused');
  await call('open_turn',{turn_id:'t1'});
  // Debugger changes before the first turn must not skip the import.
  assert.equal((await call('get_turn_context',{turn_id:'t1'})).earlier_pending.length,1);
  const imp=input('a',100,1);
  imp.request.proposals[0].data.alternatives[0].order_effect={target_id:'8',parameters:{level:2}};
  await call('arbitrate',{turn_id:'t1',expected_revision:1,...imp});
  const args={turn_id:'t1',action_id:'build-a',expected_revision:2,authorization_ref:'Solicitud manual'};
  assert.equal((await call('preflight',args)).verdict,'module_paused');
  const learning=await review({operation:'learn',expected_revision:0,parameters:{incident:'Vista de cola',error_code:'view_missing',
    question:'¿Usar la vista por ciudad?',rule_kind:'procedure',proposed_rule:'Consultar la cola visible de la ciudad.'}});
  const record_id=learning.record_id;
  assert.equal((await review({operation:'mark_asked',expected_revision:1,record_id})).revision,2);
  assert.equal((await review({operation:'answer',expected_revision:2,record_id,parameters:{answer:'Sí',accepted:true}})).status,'answered');
  assert.equal((await review({operation:'apply',expected_revision:3,record_id})).status,'applied');
  assert.equal((await review({operation:'resume',expected_revision:2,parameters:{case_id:record_id}})).status,'ready');
  assert.equal((await call('preflight',args)).verdict,'ready');
  sql.close();
});

test('Clave de efecto antigua conserva los detalles necesarios y bloquea sólo la construcción equivalente',async()=>{
  const {call,sql}=setup({dispatch_intents:{old:{state:'issued',order_effect_key:'demo-city:queue_construction:7:2',receipt_entry_id:'prior-receipt'}}});
  await call('open_turn',{turn_id:'t1'});
  const imp=input('a',10,1);
  imp.request.proposals[0].data.alternatives[0].order_effect={target_id:'7',parameters:{level:2}};
  await call('arbitrate',{turn_id:'t1',expected_revision:1,...imp});
  const args={turn_id:'t1',action_id:'build-a',expected_revision:2,authorization_ref:'Solicitud manual'};
  const result=await call('record_attempt',args);
  assert.equal(result.verdict,'reconcile');
  assert.equal((await call('get_turn_context',{turn_id:'legacy-v1',action_id:'legacy-1'})).details.history[0].record.order_effect_key,'demo-city:queue_construction:7:2');
  await call('record_receipt',{turn_id:'legacy-v1',action_id:'legacy-1',expected_revision:1,status:'confirmed',evidence_ref:'Observación nivel 2'});
  assert.equal((await call('preflight',args)).verdict,'stale_snapshot');
  sql.close();
});

test('Los mercantes ocupados en un turno reducen el mismo presupuesto bajo todos sus alias posteriores',async()=>{
  const {call,sql}=setup();
  const first=input('a');
  first.request.proposals[0].data.alternatives[0].claims={'global:ships:merchant':3};
  first.snapshot.data.budgets={'account:merchant_ships':{observed_quantity:5,reserved_quantity:0,floor_quantity:0,
    observed_at:first.snapshot.created_at,source_ref:'fleet-visible'}};
  await call('open_turn',{turn_id:'t1'});
  assert.deepEqual((await call('arbitrate',{turn_id:'t1',expected_revision:1,...first})).selected,['build-a']);
  assert.equal((await call('record_attempt',{turn_id:'t1',expected_revision:2,action_id:'build-a',authorization_ref:'Entrega manual'})).status,'manual_pending');
  await call('close_turn',{turn_id:'t1',expected_revision:3});
  await call('open_turn',{turn_id:'t2'});
  const second=input('b');
  second.request.proposals[0].data.alternatives[0].claims={'account:merchant_ships':3};
  second.snapshot.data.budgets={'account:merchant-ships':first.snapshot.data.budgets['account:merchant_ships']};
  const decision=await call('arbitrate',{turn_id:'t2',expected_revision:1,...second});
  assert.deepEqual(decision.selected,[]);
  assert.match(decision.rejected[0].reason,/budget_conflict/);
  sql.close();
});

test('El siguiente paso respeta dependencias y rescata una selección cerrada antes de la entrega',async()=>{
  const {call,sql}=setup();
  const work=input('z',1), first=work.request.proposals[0].data.alternatives[0];
  const second={...first,id:'a-finish',idempotency_key:'finish-work',depends_on:[first.id]};
  work.request.proposals[0].data.alternatives.push(second);
  work.request.assessments[second.id]={...work.request.assessments[first.id]};
  for(const turn_id of ['t1','t2']) {
    await call('open_turn',{turn_id});
    const result=await call('arbitrate',{turn_id,expected_revision:1,...work});
    assert.deepEqual(result.selected,[first.id,second.id]);
    assert.equal((await call('get_turn_context',{turn_id,limit:1})).guidance.arguments.action_id,first.id);
    if(turn_id==='t1')await call('close_turn',{turn_id,expected_revision:2});
  }
  sql.close();
});

test('Una autorización limitada a turnos programados sólo rige en ese contexto',async()=>{
  const config={account_id:'demo-account',world:'demo-world',account_preferences:{turn_execution:{
    account_id:'demo-account',world:'demo-world',mode:'authorized_adapter',adapter_id:'authorized-game',applies_to:['scheduled_turns'],
    authorization:{source:'user_instruction',status:'active',scope:'Operaciones rutinarias programadas',recorded_at:new Date(Date.now()-10000).toISOString()}}}};
  const {call,sql}=setup(null,config);
  for(const [turn_kind,expected] of [['interactive_turns','manual'],['scheduled_turns','authorized']]) {
    const turn_id='test-'+turn_kind;
    await call('open_turn',{turn_id,turn_kind});
    assert.equal((await call('get_turn_context',{turn_id})).policy.execution_mode,expected);
    await call('close_turn',{turn_id,expected_revision:1});
  }
  sql.close();
});
