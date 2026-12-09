import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {runTool} from '../../outputs/service-test.mjs';

const fixture=JSON.parse(readFileSync(new URL('../../plugin-src/skills/operativo-orquestador/references/ejemplo-ciclo.json',import.meta.url)));
const directory=new URL('../../drizzle/',import.meta.url);
export function setup(state,config=null) {
  const sql=new DatabaseSync(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  for(const name of readdirSync(directory).filter(n=>n.endsWith('.sql')).sort()) sql.exec(readFileSync(new URL(name,directory),'utf8'));
  const prepare=(query,params=[])=>({
    bind:(...values)=>prepare(query,values),
    first:()=>sql.prepare(query).get(...params)??null,
    all:()=>({results:sql.prepare(query).all(...params)}),
    run:()=>({meta:{changes:Number(sql.prepare(query).run(...params).changes)}}),
  });
  const db={prepare,batch:async stmts=>{
    sql.exec('BEGIN');try{const result=stmts.map(s=>s.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}
  }};
  const owner='turn-test',account_id='demo-account',world='demo-world';
  const insert=(kind,id,data)=>sql.prepare('INSERT INTO icariam_records(owner_id,account_id,kind,record_id,data,revision,updated_at) VALUES(?,?,?,?,?,1,?)')
    .run(owner,account_id,kind,id,JSON.stringify(data),new Date().toISOString());
  insert('account',account_id,{world}); insert('city','demo-city',{name:'Villa'});
  if(state)insert('note','ops-state-v1',{content:JSON.stringify(state)});
  if(config)insert('note','ops-config-v1',{content:JSON.stringify(config)});
  const call=(name,args)=>runTool(name,{account_id,...args},owner,db);
  return {sql,call,db};
}
export function input(suffix='a',quantity=500,legacyRevision=0) {
  const created_at=new Date(Date.now()-10000).toISOString();
  const [,snapshot,proposal]=structuredClone(fixture.documents);
  snapshot.created_at=proposal.created_at=created_at;
  for(const b of Object.values(snapshot.data.budgets)) b.observed_at=created_at;
  snapshot.data.revisions['note:ops-state-v1']=legacyRevision;
  proposal.data.alternatives=proposal.data.alternatives.slice(0,1);
  const a=proposal.data.alternatives[0];
  a.id='build-'+suffix;a.idempotency_key='warehouse-'+suffix;a.preconditions=[];
  a.claims={'city:demo-city:wood':quantity};
  return {snapshot,request:{id:'decision-'+suffix,objective:'Construcción',expires_at:new Date(Date.now()+60*60000).toISOString(),
    proposals:[proposal],assessments:{[a.id]:{impact:8,delay_cost:1,opportunity_cost:2,reason:'Existencias observadas',evidence_refs:['quote']}}}};
}
