import registry from '../../plugin-src/skills/operativo-orquestador/references/modulos.json' with {type:'json'};
import {validateDocument,newDebugger,debuggerStep,newLearningCase,markAsked,answerLearning,applyLearning,resumeAfterLearning} from './operational-kernel.mjs';
import {query,rows,scope,stable,fail,ledger,checkBasis,content,version,transaction} from './turn-storage.mjs';

// Keep v1 notes available until their individual states are first updated under v2 CAS.
async function inherited(db,ids,world,mod,families=['debugger','learner']) {
  const values=new Map(),unparsed=[],basis={};
  for(const name of families) {
    const id='ops-'+name+'-'+mod+'-v1',row=await ledger(db,ids,'note',id);
    basis['note:'+id]=row?.revision??0;
    if(!row) continue;
    try {
      const raw=content(row);
      const docs=raw.kind?[raw]:Object.values(raw.cases??raw.learning_cases??raw);
      if(!docs.length)continue;
      for(const doc of docs) {
        validateDocument(doc);
        if(doc.account_id!==ids[1] || doc.world!==world || doc.data.module_id!==mod
          || doc.kind!==(name==='debugger'?'debugger_state':'learning_case')) throw new Error('module_scope_mismatch');
        values.set(doc.id,{record_id:doc.id,kind:doc.kind,status:doc.data.status,data:stable(doc),revision:0,source_record:id});
      }
    } catch {unparsed.push(id);}
  }
  return {values,unparsed,basis};
}

export async function moduleGate(db,ids,world,action) {
  const mod=action.module_id??registry.domain_routing[action.domain];
  if(!mod)return null;
  const stored=await query(db,'SELECT status FROM icariam_module_states WHERE '+scope+
    ' AND world=? AND module_id=? AND record_id=?',...ids,world,mod,'debugger-'+mod).first();
  const state=stored??(await inherited(db,ids,world,mod,['debugger'])).values.get('debugger-'+mod);
  return state && state.status!=='ready'?{module_id:mod,status:state.status}:null;
}

export async function reviewModule(db,ids,a,world,now) {
  if(!world) fail('world_required','Indica el mundo de la cuenta.');
  const mod=a.module_id, prefix=[...ids,world,mod], where=scope+' AND world=? AND module_id=?';
  const lock=await version(db,ids);
  const oldNotes=await inherited(db,ids,world,mod);
  const stored=id=>query(db,'SELECT * FROM icariam_module_states WHERE '+where+' AND record_id=?',...prefix,id).first();
  const moduleScope=[ids[1],world,mod], p=a.parameters??{}, operation=a.operation;
  if(operation==='list') {
    const after=String(p.after??''),items=await rows(db,'SELECT record_id,kind,status,revision FROM icariam_module_states WHERE '+where+
      ' AND record_id>? ORDER BY record_id LIMIT 51',...prefix,after);
    const available=new Map([...oldNotes.values].filter(([key])=>key>after));
    for(const item of items)available.set(item.record_id,item);
    const sorted=[...available.values()].sort((a,b)=>a.record_id<b.record_id?-1:1);
    return {cases:sorted.slice(0,50).map(({record_id,kind,status,revision})=>({record_id,kind,status,revision})),
      next_after:sorted.length>50?sorted[49].record_id:null,legacy_review:oldNotes.unparsed};
  }
  const id=a.record_id??('debugger-'+mod), current=(await stored(id))??oldNotes.values.get(id);
  const old=current?JSON.parse(current.data):null;
  if(operation==='read') {
    if(!current) fail('not_found','Estado de módulo inexistente.');
    return {state:old,revision:current.revision};
  }
  if(a.expected_revision===undefined) fail('invalid_input','Indica la revisión del estado, cero para crear.');
  const options={scope:moduleScope};
  let doc;
  let basis={...oldNotes.basis};
  if(operation==='debug') {
    // The anti-loop detector only accepts material revisions present in the authenticated ledger.
    const material=p.material_revisions;
    if(!p.operation || typeof p.operation!=='string' || !material || typeof material!=='object' || Array.isArray(material))
      fail('invalid_input','Faltan la operación del módulo o sus revisiones materiales.');
    const [account,state]=await Promise.all([ledger(db,ids,'account',ids[1]),ledger(db,ids,'note','ops-state-v1')]);
    const revisions={['account:'+ids[1]]:account.revision,'note:ops-state-v1':state?.revision??0,...material};
    await checkBasis(db,ids,revisions);
    basis={...basis,...revisions};
    doc=debuggerStep(old??newDebugger(mod,ids[1],world,now),{...options,operation:p.operation,parameters:p.parameters??{},material_revisions:material,
      error_code:p.error_code??'none',outcome_unknown:p.outcome_unknown===true,resolution_evidence:p.resolution_evidence});
  } else if(operation==='learn') {
    doc=newLearningCase(mod,ids[1],world,{incident:p.incident,error_code:p.error_code,question:p.question,proposed_rule:p.proposed_rule,rule_kind:p.rule_kind,now});
  } else {
    if(!old) fail('not_found','Estado de módulo inexistente.');
    if(operation==='mark_asked') doc=markAsked(old,options);
    if(operation==='answer') doc=answerLearning(old,{...options,answer:p.answer,accepted:p.accepted,corrected_rule:p.corrected_rule});
    if(operation==='apply') doc=applyLearning(old,{...options,verification_refs:p.verification_refs});
    if(operation==='resume') {
      const caseId=String(p.case_id??'');
      const prior=await stored(caseId)??oldNotes.values.get(caseId);
      if(!prior) fail('not_found','Caso de aprendizaje inexistente.');
      doc=resumeAfterLearning(old,JSON.parse(prior.data),options);
    }
  }
  if((a.record_id && a.record_id!==doc.id) || doc.account_id!==ids[1] || doc.world!==world || doc.data.module_id!==mod)
    fail('invalid_input','Ámbito o identificador de módulo incompatible.');
  const target=doc.id===id?current:await stored(doc.id)??oldNotes.values.get(doc.id);
  if(operation==='learn'&&target) return {record_id:doc.id,status:target.status,revision:target.revision,replayed:true};
  if((target?.revision??0)!==a.expected_revision) fail('revision_conflict','La revisión del módulo ha cambiado.');
  const data=stable(doc);
  if(data.length>32000) fail('invalid_input','El estado del módulo excede el tamaño admitido.');
  const statement=target?.revision
    ? query(db,'UPDATE icariam_module_states SET data=?,status=?,revision=revision+1,updated_at=? WHERE '+where+' AND record_id=? AND revision=?',
        data,doc.data.status,now,...prefix,doc.id,a.expected_revision)
    : query(db,`INSERT INTO icariam_module_states(owner_id,account_id,world,module_id,record_id,kind,status,revision,data,updated_at)
        VALUES(?,?,?,?,?,?,?,1,?,?)`,...prefix,doc.id,doc.kind,doc.data.status,data,now);
  await transaction(db,ids,lock,[statement],basis);
  return {record_id:doc.id,status:doc.data.status,revision:a.expected_revision+1};
}
