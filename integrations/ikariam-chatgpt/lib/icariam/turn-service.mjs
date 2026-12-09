import {ambiguousPredecessor,evidencePage,evidenceStored,insertEvidence,proofKey} from "./turn-evidence.mjs";
import {savedSnapshot} from './turn-sources.mjs';
import {merchantKey,merchantKeys,budgetErrors} from '../../plugin-src/skills/operativo-orquestador/scripts/kernel/feasibility.mjs';
import {arbitrate,preflight,orderEffect,verifyReceipt,validateDocument} from './operational-kernel.mjs';
import {turnPolicy} from './turn-policy.mjs';
import {turnGuidance} from './turn-guidance.mjs';
import {turnToolSchemas} from './turn-inputs.mjs';
import {reviewModule,moduleGate} from './turn-modules.mjs';
import {fail,OPEN,PENDING,query,rows,scope,byTurn,byAction,stable,ledger,content,version,transaction,checkBasis,normalizeLegacy,overlapsLegacy,insertActions,insertHolds,checkTurnInput} from './turn-storage.mjs';

const active = "status IN ('open','arbitrated','awaiting_execution')";
const pending = "status IN ('manual_pending','dispatch_pending','issued','unknown')";
const retainedIdentity = "(status<>'cancelled_without_effect' OR json_type(payload,'$.attempt') IS NOT NULL OR json_type(payload,'$.history') IS NOT NULL)";
const next = {open:'arbitrate',arbitrated:'preflight',awaiting_execution:'get_turn_context',partial:'get_turn_context',reconciled:'open_turn'};
const stamp = () => new Date().toISOString();
const header = t => ({turn_id:t.turn_id,world:t.world,turn_kind:t.turn_kind??null,status:t.status,revision:t.revision,next_step:next[t.status]});
const readTurn = (db,ids,id) => query(db,'SELECT * FROM icariam_turns WHERE '+byTurn,...ids,id).first();
const readAction = (db,ids,turn,id) => query(db,'SELECT * FROM icariam_turn_actions WHERE '+byAction,...ids,turn,id).first();
const compact = row => ({turn_id:row.turn_id,action_id:row.action_id,status:row.status});
const getActive = (db,ids) => query(db,'SELECT * FROM icariam_turns WHERE '+scope+' AND '+active,...ids).first();
const policyFor = (cfg, now, profile, account_id, turn_kind) => turnPolicy(cfg,now,{account_id,turn_kind,world:profile.world,server_code:profile.server_settings?.server_code});
function unique(value) {return [...new Set(value)];}

async function openTurn(db,ids,a,profile,lock,accountRevision) {
  const prior = await readTurn(db,ids,a.turn_id) ?? await getActive(db,ids);
  if (prior) {
    if (a.turn_kind && prior.turn_kind && a.turn_kind!==prior.turn_kind && OPEN.includes(prior.status))
      fail('turn_scope_mismatch','El turno abierto pertenece a otra modalidad. Recupera su contexto y concilia el cierre.');
    return {...header(prior),resumed:true};
  }
  if(a.turn_id==='legacy-v1') fail('invalid_input','ID de turno reservado a la migración.');
  const world = profile.world ?? profile.server_settings?.server_code;
  if (!world) fail('world_required','Indica el mundo en la ficha de cuenta.');
  const now=stamp(), writes=[], revisions={['account:'+ids[1]]:accountRevision};
  if (!await query(db,'SELECT 1 FROM icariam_turns WHERE '+scope+' LIMIT 1',...ids).first()) {
    const row=await ledger(db,ids,'note','ops-state-v1');
    revisions['note:ops-state-v1']=row?.revision ?? 0;
    const state=content(row);
    if ((state.account_id && state.account_id!==ids[1]) || (state.world && ![world,profile.server_settings?.server_code].includes(state.world)))
      fail('world_mismatch','El estado heredado identifica otra cuenta o mundo.');
    const imported=normalizeLegacy(state,ids[1],world);
    if (imported.length) {
      writes.push(query(db,`INSERT INTO icariam_turns(owner_id,account_id,turn_id,world,status,created_at,updated_at)
        VALUES(?,?,'legacy-v1',?,'partial',?,?)`,...ids,world,now,now),
        insertActions(db,ids,'legacy-v1',imported,now),insertHolds(db,ids,'legacy-v1',imported,now));
    }
  }
  writes.push(query(db,`INSERT INTO icariam_turns(owner_id,account_id,turn_id,world,turn_kind,status,created_at,updated_at)
    VALUES(?,?,?,?,?,'open',?,?)`,...ids,a.turn_id,world,a.turn_kind??null,now,now));
  try {await transaction(db,ids,lock,writes,revisions);}
  catch (e) {
    if(e.code!=='revision_conflict') throw e;
    const won=await readTurn(db,ids,a.turn_id) ?? await getActive(db,ids);
    if(!won) throw e;
    return {...header(won),resumed:true};
  }
  return {...header({turn_id:a.turn_id,turn_kind:a.turn_kind,revision:1,world,status:'open'}),resumed:false};
}

async function turnContext(db,ids,t,a,policy) {
  if(a.action_id) {
    const row=await readAction(db,ids,t.turn_id,a.action_id);
    if(!row) fail('not_found','Acción inexistente.');
    const body=JSON.parse(row.payload);
    const step=row.status==='selected'?'preflight':PENDING.includes(row.status)?'record_receipt':'get_turn_context';
    return {...header(t),action:compact(row),instructions:body.action?.instructions ?? null,details:body,receipt:JSON.parse(row.receipt),
      ...await evidencePage(db,ids,t.turn_id,a),
      next_step:step,guidance:turnGuidance(ids[1],step,body.action,policy)};
  }
  const cap=a.limit??20;
  const actions=await rows(db,'SELECT turn_id,action_id,status FROM icariam_turn_actions WHERE '+byTurn+
    ' AND action_id>? ORDER BY action_id LIMIT ?',...ids,t.turn_id,a.after??'',cap+1);
  const recent=await rows(db,`SELECT a.turn_id,a.action_id,a.status,t.revision FROM icariam_turn_actions a
    JOIN icariam_turns t USING(owner_id,account_id,turn_id) WHERE a.owner_id=? AND a.account_id=?
    AND a.${pending} AND a.turn_id<>? ORDER BY a.updated_at,a.turn_id,a.action_id LIMIT 21`,...ids,t.turn_id);
  const counts=await rows(db,'SELECT status,count(*) AS count FROM icariam_turn_actions WHERE '+byTurn+' GROUP BY status',...ids,t.turn_id);
  const has=status=>counts.some(x=>x.status===status);
  let candidate=null;
  const states=t.decision?await rows(db,'SELECT action_id,status FROM icariam_turn_actions WHERE '+byTurn,...ids,t.turn_id):[];
  if (t.decision && OPEN.includes(t.status)) {
    const status=new Map(states.map(r=>[r.action_id,r.status]));
    const confirmed=new Set([...(JSON.parse(t.snapshot).snapshot.data.confirmed_action_ids??[]),
      ...states.filter(r=>r.status==='confirmed').map(r=>r.action_id)]);
    const order=JSON.parse(t.decision).data.actions;
    const ready=order.find(action=>status.get(action.id)==='selected' && action.depends_on.every(key=>confirmed.has(key)));
    if(ready) candidate={action_id:ready.id,status:'selected'};
  }
  if(!candidate && PENDING.some(has)) candidate=await query(db,'SELECT action_id,status FROM icariam_turn_actions WHERE '+byTurn+
    ' AND '+pending+' ORDER BY updated_at,action_id LIMIT 1',...ids,t.turn_id).first();
  const step=candidate?(candidate.status==='selected'?'preflight':'record_receipt'):
    t.status==='open'?'arbitrate':OPEN.includes(t.status)?'close_turn':next[t.status];
  const guidance=candidate?{tool:'get_turn_context',arguments:{account_id:ids[1],turn_id:t.turn_id,action_id:candidate.action_id}}
    :turnGuidance(ids[1],step,null,policy);
  return {...header(t),next_step:step,guidance,policy,counts,actions:actions.slice(0,cap).map(compact),next_after:actions.length>cap?actions[cap-1].action_id:null,
    earlier_pending:recent.slice(0,20),more_earlier_pending:recent.length>20,
    ...(recent.length>20?{recovery:'Usa get_turn_context con el turn_id anterior para paginar sus acciones.'}:{})};
}

async function outstanding(db,ids,budgets) {
  // A confirmed expenditure must not become available in a snapshot taken before its receipt.
  // Nonempty held reservations always count, including from earlier or interrupted turns.
  const keys=Object.entries(budgets).map(([name,b])=>({name,resource:merchantKeys.includes(name)?merchantKey:name,at:b.observed_at}));
  const list=await rows(db,`SELECT json_extract(b.value,'$.name') AS resource,SUM(r.quantity) AS quantity FROM icariam_reservations r
    JOIN json_each(?) b ON json_extract(b.value,'$.resource')=r.resource WHERE r.owner_id=? AND r.account_id=?
    AND (r.status='held' OR (r.status='settled' AND julianday(r.updated_at)>=julianday(json_extract(b.value,'$.at'))))
    GROUP BY b.key`, stable(keys),...ids);
  return Object.fromEntries(list.map(r=>[r.resource,r.quantity]));
}
async function knownAttempts(db,ids,actions,snapshotAt) {
  const keys=actions.map(a=>a.idempotency_key);
  const effects=actions.map(a=>a.effect_key).filter(Boolean);
  return rows(db,`SELECT turn_id,action_id,status,idempotency_key,effect_key AS order_effect_key FROM icariam_turn_actions
    WHERE ${scope} AND ${retainedIdentity} AND status<>'selected' AND (idempotency_key IN (SELECT value FROM json_each(?))
    OR (effect_key IN (SELECT value FROM json_each(?)) AND (${pending} OR (status='confirmed' AND updated_at>=?))))`,...ids,stable(keys),stable(effects),snapshotAt);
}
function verifyScope(t,s) {
  if(s?.account_id!==t.account_id || s?.world!==t.world) fail('world_mismatch','El corte debe identificar la cuenta y el mundo del turno.');
}
async function choose(db,ids,t,a,now,lock) {
  if(t.status!=='open') fail('invalid_transition','Sólo se arbitran turnos abiertos sin una decisión.');
  const snapshot=a.snapshot_ref ? await savedSnapshot(db,ids,a.snapshot_ref) : structuredClone(a.snapshot);
  validateDocument(snapshot);
  verifyScope(t,snapshot);
  if (!Array.isArray(a.request.proposals) || a.request.proposals.length>64) fail('invalid_input','Demasiadas propuestas o cartera ilegible.');
  const options=a.request.proposals.flatMap(p=>p?.data?.alternatives ?? []);
  if(options.length>128) fail('invalid_input','La cartera admite hasta 128 acciones por turno.');
  await checkBasis(db,ids,snapshot.data?.revisions);
  const original=structuredClone(snapshot.data.budgets);
  const holds=await outstanding(db,ids,original);
  for(const [key,n] of Object.entries(holds)) snapshot.data.budgets[key].reserved_quantity+=n;
  // Only proposals in this account can collide; do not load unrelated historical receipts.
  const previous = options.length?await rows(db,`SELECT idempotency_key FROM icariam_turn_actions WHERE ${scope} AND ${retainedIdentity}
    AND idempotency_key IN (SELECT value FROM json_each(?))`,...ids,stable(options.map(x=>x.idempotency_key))):[];
  snapshot.data.issued_idempotency_keys=unique([...(snapshot.data.issued_idempotency_keys??[]),...previous.map(r=>r.idempotency_key)]);
  const result=arbitrate(snapshot,a.request,now);
  if(!result.valid) fail('invalid_plan',result.errors?.join(', ') || 'Cartera inválida.');
  const decision=result.decision;
  const selected=await Promise.all(decision.data.actions.map(async action=>({
    action_id:action.id,idempotency_key:action.idempotency_key,status:'selected',effect_key:await orderEffect(action,ids[1],t.world),action
  })));
  const writes=[query(db,`UPDATE icariam_turns SET status='arbitrated',revision=revision+1,snapshot=?,decision=?,updated_at=? WHERE ${byTurn}`,
    stable({snapshot,original}),stable(decision),now,...ids,t.turn_id)];
  if(selected.length)writes.push(insertActions(db,ids,t.turn_id,selected,now));
  await transaction(db,ids,lock,writes,snapshot.data.revisions);
  return {...header({...t,status:'arbitrated',revision:t.revision+1}),decision_id:decision.id,selected:selected.map(x=>x.action_id),
    rejected:decision.data.rejected,ignored_proposals:result.ignored_proposals,optimal_for_estimates:result.optimal_for_estimates,next_step:selected.length?'preflight':'close_turn'};
}
async function checkAction(db,ids,t,row,a,policy,config,now) {
  if(row.status!=='selected') return {verdict:PENDING.includes(row.status)?'reconcile':row.status,errors:['existing_action'],game_action_executed:false};
  if(!OPEN.includes(t.status)) fail('invalid_transition','El turno ya está cerrado.');
  const {snapshot,original}=JSON.parse(t.snapshot), decision=JSON.parse(t.decision), action=JSON.parse(row.payload).action;
  await checkBasis(db,ids,snapshot.data.revisions);
  const quantities=await outstanding(db,ids,original);
  for(const [key,n] of Object.entries(quantities)) original[key].reserved_quantity+=n;
  const conflicts=budgetErrors(action.claims,original,Date.parse(now),snapshot.data.max_age_minutes);
  const result=(verdict,errors)=>({verdict,errors,action_id:action.id,game_action_executed:false});
  if(conflicts.length) return result('stale_budget',conflicts);
  const gate=await moduleGate(db,ids,t.world,action);
  if(gate) return result('module_paused',[gate.module_id,gate.status]);
  const old=await rows(db,"SELECT action_id,status,payload FROM icariam_turn_actions WHERE "+scope+" AND turn_id='legacy-v1' AND effect_key IS NULL AND ("+pending+" OR (status='confirmed' AND updated_at>=?))",...ids,snapshot.created_at);
  const unresolved=old.find(r=>overlapsLegacy(action,JSON.parse(r.payload)));
  if(unresolved)return result(unresolved.status==='confirmed'?'stale_snapshot':'reconcile',['legacy-v1/'+unresolved.action_id]);
  const ambiguous=await ambiguousPredecessor(db,ids,action,row.effect_key,snapshot.created_at);
  if(ambiguous) return result('reconcile',[ambiguous.turn_id+'/'+ambiguous.action_id]);
  const attempts=await knownAttempts(db,ids,[{...action,effect_key:row.effect_key}],snapshot.created_at);
  const completed=attempts.find(r=>r.status==='confirmed'&&r.order_effect_key && r.order_effect_key===row.effect_key);
  if(completed) return result('stale_snapshot',[completed.turn_id+'/'+completed.action_id]);
  const confirmed=await rows(db,`SELECT action_id FROM icariam_turn_actions WHERE ${byTurn} AND status='confirmed'`,...ids,t.turn_id);
  const mode=policy.execution_mode==='authorized'?'authorized_adapter':'manual';
  const allowed=policy.allowed_action_types??[];
  const storedGrant=mode==='authorized_adapter' && policy.authorization_ref && (!allowed.length || allowed.includes(action.action_type));
  // A manual handoff only produces instructions; a live adapter requires a matching account grant.
  if(mode==='authorized_adapter' && (!storedGrant || (a.authorization_ref && a.authorization_ref!==policy.authorization_ref)))
    return result('awaiting_authorization',['account_authorization_required']);
  const specificNeeded=Boolean(action.approval_requirement)
    || ['use_item','activate_item','consume_item','activate_auto_renewal','spend_ambrosia'].includes(action.action_type)
    || Object.entries(action.claims).some(([resource,quantity])=>resource.split(':').includes('ambrosia') && quantity>0);
  if(specificNeeded && (!a.specific_authorization_ref || a.specific_authorization_ref===policy.authorization_ref))
    return result('awaiting_specific_authorization',[action.approval_requirement??'Autorización específica de consumo']);
  const ok=mode==='manual'?Boolean(a.authorization_ref):Boolean(storedGrant);
  const context={...Object.fromEntries(['storage_preflight','game_session'].filter(k=>a[k]).map(k=>[k,a[k]])),
    storage_policy:config.account_preferences?.construction?.storage_buildings ?? {}, execution_mode:mode,account_id:ids[1],world:t.world,decision_id:decision.id,
    current_revisions:snapshot.data.revisions,authorized_action_ids:ok?[action.id]:[],
    confirmed_action_ids:confirmed.map(r=>r.action_id),dispatched_idempotency_keys:attempts.map(r=>r.idempotency_key),
    specific_authorizations:a.specific_authorization_ref?{[action.id]:a.specific_authorization_ref}:{},
    verified_preconditions:{[action.id]:a.verified_preconditions??[]},prior_attempts:attempts};
  return {...await preflight(snapshot,decision,action.id,{now,context}),execution_mode:mode};
}

async function attempt(db,ids,t,row,a,policy,config,configRevision,now,lock) {
  const review=await checkAction(db,ids,t,row,a,policy,config,now);
  if(a.tool==='preflight'||review.verdict!=='ready')
    return {...header(t),...review,next_step:review.verdict==='ready'?'record_attempt':review.verdict==='reconcile'?'record_receipt':'get_turn_context'};
  const payload=JSON.parse(row.payload);
  const status=review.execution_mode==='manual'?'manual_pending':'dispatch_pending';
  payload.attempt={execution_mode:review.execution_mode,authorization_ref:a.authorization_ref??policy.authorization_ref,
    specific_authorization_ref:a.specific_authorization_ref??null,recorded_at:now};
  const basis=JSON.parse(t.snapshot).snapshot.data.revisions;
  if('note:ops-config-v1' in basis && basis['note:ops-config-v1']!==configRevision) fail('revision_conflict','La autorización de cuenta cambió.');
  await transaction(db,ids,lock,[
    query(db,'UPDATE icariam_turn_actions SET status=?,payload=?,updated_at=? WHERE '+byAction,status,stable(payload),now,...ids,t.turn_id,row.action_id),
    insertHolds(db,ids,t.turn_id,[{action_id:row.action_id,claims:payload.action.claims}],now),
    query(db,"UPDATE icariam_turns SET status='awaiting_execution',revision=revision+1,updated_at=? WHERE "+byTurn,now,...ids,t.turn_id),
  ],{...basis,'note:ops-config-v1':configRevision});
  return {...header({...t,status:'awaiting_execution',revision:t.revision+1}),action_id:row.action_id,status,execution_mode:review.execution_mode,
    instructions:payload.action.instructions,next_step:'record_receipt',game_action_executed:false};
}

const transitions={
  selected:['cancelled_without_effect'],
  manual_pending:['issued','unknown','confirmed','failed_no_effect','cancelled_without_effect'],
  dispatch_pending:['issued','unknown','confirmed','failed_no_effect','cancelled_without_effect'],
  unknown:['issued','unknown','confirmed','failed_no_effect','cancelled_without_effect'],
  issued:['issued','confirmed','failed_no_effect'],
  confirmed:['confirmed'],failed_no_effect:[],cancelled_without_effect:[],
};
async function receive(db,ids,t,row,a,now,lock) {
  const prior=JSON.parse(row.receipt), body=JSON.parse(row.payload);
  const key=proofKey(a);
  if (await evidenceStored(db,ids,t.turn_id,row.action_id,key))
    return {...header(t),action:compact(row),replayed:true};
  if(t.revision!==a.expected_revision) fail('revision_conflict','La revisión del turno ha cambiado.');
  if(!transitions[row.status]?.includes(a.status)) fail('invalid_transition','Transición de recibo incompatible con el estado registrado.');
  const observed=new Date(a.observed_at??now).toISOString();
  if (Date.parse(observed)>Date.parse(now) || (prior && Date.parse(observed)<Date.parse(prior.data.observed_at))
    || (body.attempt && Date.parse(observed)<Date.parse(body.attempt.recorded_at)))
    fail('invalid_evidence_date','La fecha del recibo no corresponde al intento.');
  const milestones={...prior?.data.milestones};
  if (a.milestone && !milestones[a.milestone]) milestones[a.milestone]={observed_at:observed,evidence_ref:a.evidence_ref};
  const dec=t.decision?JSON.parse(t.decision):null;
  const receipt={schema_version:'1.0.0',kind:'receipt',id:'receipt-'+crypto.randomUUID(),account_id:ids[1],world:t.world,
    created_at:now,producer:'operativo-ejecucion',data:{
      cycle_id:t.turn_id,decision_id:dec?.id??'legacy-v1',action_id:row.action_id,idempotency_key:row.idempotency_key,
      execution_mode:body.attempt?.execution_mode??prior?.data.execution_mode??'manual',
      status:['cancelled_without_effect','failed_no_effect'].includes(a.status)?'failed':a.status,
      observed_at:observed,evidence_refs:unique([...(prior?.data.evidence_refs??[]).filter(ref=>ref!==a.evidence_ref),a.evidence_ref]).slice(-5),...(Object.keys(milestones).length?{milestones}:{})}};
  if(dec) verifyReceipt(dec,receipt,prior);
  // Source rows migrated from v1 may lack valid envelopes. Their observations still obey the
  // same transition, evidence, and monotonic clock checks above.
  const statements=[
    insertEvidence(db,ids,t,a,key,observed),
    query(db,'UPDATE icariam_turn_actions SET status=?,receipt=?,updated_at=? WHERE '+byAction,a.status,stable(receipt),now,...ids,t.turn_id,row.action_id)
  ];
  if(['confirmed','failed_no_effect','cancelled_without_effect'].includes(a.status)) statements.push(
    query(db,"UPDATE icariam_reservations SET status=?,updated_at=? WHERE "+byAction+" AND status='held'",
      a.status==='confirmed'?'settled':'released',observed,...ids,t.turn_id,row.action_id));
  statements.push(query(db,`UPDATE icariam_turns SET revision=revision+1,updated_at=?,status=CASE WHEN status='partial'
    AND NOT EXISTS(SELECT 1 FROM icariam_turn_actions WHERE ${byTurn} AND ${pending}) THEN 'reconciled' ELSE status END
    WHERE ${byTurn}`,now,...ids,t.turn_id,...ids,t.turn_id));
  await transaction(db,ids,lock,statements);
  return {...header(await readTurn(db,ids,t.turn_id)),action:{action_id:row.action_id,status:a.status},replayed:false};
}
async function closeTurn(db,ids,t,lock,now) {
  if(!OPEN.includes(t.status)) return {...header(t),replayed:true};
  const unresolved=await query(db,'SELECT count(*) AS n FROM icariam_turn_actions WHERE '+byTurn+' AND '+pending,...ids,t.turn_id).first();
  const status=unresolved.n?'partial':'reconciled';
  await transaction(db,ids,lock,[
    query(db,"UPDATE icariam_turn_actions SET status='cancelled_without_effect',updated_at=? WHERE "+byTurn+" AND status='selected'",now,...ids,t.turn_id),
    query(db,'UPDATE icariam_turns SET status=?,revision=revision+1,updated_at=? WHERE '+byTurn,status,now,...ids,t.turn_id),
  ]);
  return {...header({...t,status,revision:t.revision+1}),unresolved:unresolved.n};
}

export async function runTurnTool(name,raw,owner,db) {
  if(!owner) fail('unauthenticated','Identifica la cuenta antes de abrir un turno.');
  if(!db) fail('storage_unavailable','Registro operativo no disponible.');
  if(!Object.hasOwn(turnToolSchemas,name)) fail('not_found','Operación de turno desconocida.');
  const a=turnToolSchemas[name].parse(raw), ids=[owner,a.account_id];
  if(stable(a).length>95000) fail('invalid_input','El corte excede el presupuesto de tamaño.');
  checkTurnInput(a);
  const [account,lock]=await Promise.all([ledger(db,ids,'account',a.account_id),version(db,ids)]);
  if(!account) fail('not_found','La cuenta no pertenece al usuario.');
  const profile=JSON.parse(account.data),now=stamp();
  if(name==='open_turn') return openTurn(db,ids,a,profile,lock,account.revision);
  if(name==='review_turn_module') return reviewModule(db,ids,a,profile.world??profile.server_settings?.server_code,now);
  const t=a.turn_id?await readTurn(db,ids,a.turn_id):await getActive(db,ids)??await query(db,
    'SELECT * FROM icariam_turns WHERE '+scope+' ORDER BY updated_at DESC,turn_id DESC LIMIT 1',...ids).first();
  if(!t) fail('not_found','Abre primero un turno en esta cuenta.');
  if(name==='get_turn_context'||name==='preflight'||name==='record_attempt') {
    const row=await ledger(db,ids,'note','ops-config-v1'), config=content(row), policy=policyFor(config,now,profile,a.account_id,t.turn_kind);
    if(name==='get_turn_context') return turnContext(db,ids,t,a,policy);
    const action=await readAction(db,ids,t.turn_id,a.action_id);
    if(!action) fail('not_found','Acción inexistente.');
    if(action.status==='selected' && t.revision!==a.expected_revision) fail('revision_conflict','La revisión del turno ha cambiado.');
    return attempt(db,ids,t,action,{...a,tool:name},policy,config,row?.revision??0,now,lock);
  }
  if(name==='record_receipt') {
    const action=await readAction(db,ids,t.turn_id,a.action_id);
    if(!action) fail('not_found','Acción inexistente.');
    return receive(db,ids,t,action,a,now,lock);
  }
  if(t.revision!==a.expected_revision && !(name==='close_turn'&&!OPEN.includes(t.status))) fail('revision_conflict','La revisión del turno ha cambiado.');
  if(name==='arbitrate') return choose(db,ids,t,a,now,lock);
  return closeTurn(db,ids,t,lock,now);
}

export async function withTurnReservations(records,owner,accountId,db) {
  const ids=[owner,accountId];
  if(!await query(db,'SELECT 1 FROM icariam_turns WHERE '+scope+' LIMIT 1',...ids).first()) return records;
  const held=await rows(db,`SELECT a.idempotency_key,r.action_id,r.turn_id,r.resource,r.quantity FROM icariam_reservations r
    JOIN icariam_turn_actions a USING(owner_id,account_id,turn_id,action_id)
    WHERE r.owner_id=? AND r.account_id=? AND r.status='held' ORDER BY r.turn_id,r.action_id,r.resource`,...ids);
  const byKey=new Map();
  for(const r of held) {
    if(!byKey.has(r.idempotency_key)) byKey.set(r.idempotency_key,{action_id:r.action_id,turn_id:r.turn_id,idempotency_key:r.idempotency_key,state:'held',claims:{}});
    byKey.get(r.idempotency_key).claims[r.resource]=r.quantity;
  }
  const note=records.find(r=>r.kind==='note'&&r.record_id==='ops-state-v1');
  const current=note?content({data:stable(note.data)}):{};
  const projected={...(note??{kind:'note',record_id:'ops-state-v1',account_id:accountId,revision:0,updated_at:records[0]?.updated_at??null}),
    data:{...note?.data,content:stable({...current,reservations:[...byKey.values()]})}};
  return note?records.map(r=>r===note?projected:r):[...records,projected];
}
