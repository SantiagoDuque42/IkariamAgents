import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {readDashboardLedger, runTool, savePlanning} from '../outputs/service-test.mjs';
import {prepareDriveResourceReports} from '../plugin-src/skills/operativo-diplomat-drive/scripts/recursos-por-jugador.mjs';
function database(){const sql=new DatabaseSync(':memory:');for (const name of readdirSync(new URL('../drizzle/', import.meta.url)).filter(file => file.endsWith('.sql')).sort()) {
    sql.exec(readFileSync(new URL('../drizzle/' + name, import.meta.url), 'utf8'));
  }
 class Prepared{
  constructor(query,values=[]){this.query=query;this.values=values;}
  bind(...values){return new Prepared(this.query,values);}
  first(){return sql.prepare(this.query).get(...this.values)??null;}
  all(){return {results:sql.prepare(this.query).all(...this.values)};}
  run(){const r=sql.prepare(this.query).run(...this.values);return {meta:{changes:Number(r.changes)}};}
 }
 return {prepare:q=>new Prepared(q),batch:async queries=>{sql.exec('BEGIN');try{const r=queries.map(q=>q.run());sql.exec('COMMIT');return r;}catch(e){sql.exec('ROLLBACK');throw e;}},close:()=>sql.close()};
}
const date=new Date(Date.now()-60000).toISOString();
const reject=code=>e=>e.code===code;

test('Cuenta, plan y cuartel conservan el núcleo operativo con 5.000 registros', async () => {
  const db = database();
  try {
    const insert = db.prepare('INSERT INTO icariam_records (owner_id, account_id, kind, record_id, data, revision, updated_at) VALUES (?,?,?,?,?,1,?)');
    const owner = 'owner-a';
    const account = 'atlas-test';
    const old = '2026-01-01T00:00:00Z';
    const put = (kind, id, data, at = old, who = owner) => insert.bind(who, account, kind, id, JSON.stringify(data), at).run();
    put('account', account, { alias: 'Prueba' });
    put('city', 'capital', { name: 'Capital' });
    put('note', 'ops-config-v1', { content: '{}' });
    put('note', 'ops-state-v1', { content: '{}' });
    put('note', 'ops-module-spy-v1', {});
    put('note', 'ops-planificacion-evidencia-v1', { content: JSON.stringify({ revisions: { 'report:projection-old': 1 } }) });
    put('report', 'projection-old', {});
    put('plan', 'active', { status: 'in_progress' });
    put('report', 'transporte-5', { status: 'in_progress' });
    put('report', 'transporte-6', { status: 'done' }, date);
    put('note', 'another-owner-secret', {}, date, 'owner-b');
    for (let index = 0; index < 5000; index++) put('note', 'old-' + String(index).padStart(4, '0'), {}, date);

    const main = await runTool('get_account', { account_id: account, view: 'ledger', include_history: true, limit: 3 }, owner, db);
    const view = await readDashboardLedger(account, owner, db);
    for (const result of [main, view]) {
      assert.equal(result.coverage.operationalComplete, true);
      assert.equal(result.coverage.historyLimited, true);
      for (const id of [account, 'capital', 'ops-module-spy-v1', 'active', 'transporte-5', 'transporte-6', 'projection-old']) {
        assert.ok(result.records.some((entry) => entry.record_id === id), id);
      }
      assert.ok(!result.records.some(row => row.record_id === 'another-owner-secret'));
    }
    const next = await runTool('get_account', { account_id: account, limit: 3, cursor: main.next_cursor }, owner, db);
    assert.deepEqual(next.records.map(r=>r.record_id), ['old-0003','old-0004','old-0005']);
    const exact = await runTool('get_account', { account_id: account, record: { kind: 'note', record_id: 'old-4999' } }, owner, db);
    assert.equal(exact.records[0].record_id, 'old-4999');
    const audited = await runTool('audit_account', { account_id: account }, owner, db);
    assert.ok(audited.account_loaded);
    assert.equal(audited.coverage.cities, 1);
    const plan = await runTool('get_operational_plan', { account_id: account }, owner, db);
    assert.equal(plan.coverage.operationalComplete, true);
    assert.equal(plan.coverage.historyIncluded, false);
    await assert.rejects(readDashboardLedger(account, 'owner-b', db), reject('not_found'));
  } finally { db.close(); }
});

test('Registros aislados por usuario, revisiones e historial atómicos',async()=>{
 const db=database();const call=(name,args={},owner='owner-a')=>runTool(name,args,owner,db);
 assert.equal((await call('icariam_status')).module_count,20);
 await assert.rejects(call('list_accounts',{},null),reject('unauthenticated'));
 const a=await call('save_account',{account_id:'test',expected_revision:0,data:{alias:'Prueba local',observed_at:date,treasury:1000,gold_net_per_hour:-20}});assert.equal(a.revision,1);
 await assert.rejects(call('save_account',{account_id:'test',expected_revision:1,data:{treasury:900}}),reject('observation_required'));
 const b=await call('save_city',{account_id:'test',city_id:'capital',expected_revision:0,observed_at:date,data:{name:'Capital',stocks:{wine:100,wood:80},net_per_hour:{wine:-10,wood:5},capacity:{wine:1000,wood:100}}});assert.equal(b.revision,1);
 const patch={account_id:'test',city_id:'capital',expected_revision:1,observed_at:date,data:{stocks:{wood:90}}};
 const concurrent=await Promise.allSettled([call('save_city',patch),call('save_city',patch)]);
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);assert.equal(concurrent.find(x=>x.status==='rejected').reason.code,'revision_conflict');
 const city=(await call('get_account',{account_id:'test'})).records.find(x=>x.kind==='city');assert.equal(city.data.stocks.wine,100);assert.equal(city.revision,2);
 const hist=(await call('get_history',{account_id:'test',kind:'city',record_id:'capital'})).history;assert.equal(hist.length,2);assert.equal(hist[0].data.stocks.wood,90);
 assert.deepEqual((await call('list_accounts',{},'owner-b')).accounts,[]);
 await assert.rejects(call('get_account',{account_id:'test'},'owner-b'),reject('not_found'));
 assert.ok((await call('audit_account',{account_id:'test'})).issues.some(x=>x.type==='depletion'));
 await assert.rejects(call('save_city',{...patch,expected_revision:2,observed_at:'2020-01-01T00:00:00Z'}),reject('stale_observation'));
 db.close();
});

test('El plugin expone el catálogo y comparte las reglas de ambos modos del simulador',async()=>{
 const land=await runTool('combat_catalog',{mode:'land'},'owner-a');
 const sea=await runTool('combat_catalog',{mode:'naval'},'owner-a');
 assert.equal(land.units.land.length,24);
 assert.equal(sea.units.naval.length,21);
 assert.equal(sea.units.naval.find(u=>u.id==='steam_ram').accuracy,0.9);
 assert.ok(sea.units.naval.some(u=>u.faction==='barbarian'&&u.estimated));
 assert.ok(land.examples.some(e=>e.id==='demacia-2026-10-28'));
 const input={mode:'naval',fieldLevel:29,seed:38,maxRounds:2,
  sides:[{army:{steam_ram:40,ram_ship:50}},{army:{fire_ship:42,ram_ship:50}}]};
 const result=await runTool('simulate_battle',input,'owner-a');
 assert.equal(result.field.tier,5);
 assert.ok(result.rounds.length);
 assert.deepEqual(result,await runTool('simulate_battle',input,'owner-a'));
 await assert.rejects(runTool('simulate_battle',{...input,
  sides:[{army:{hoplite:60}},input.sides[1]]},'owner-a'),reject('unknown_unit'));
 const reinforced=await runTool('simulate_battle',{...input,
  reinforcements:[{round:2,side:'attack',army:{rocket_ship:5}}]},'owner-a');
 assert.deepEqual(reinforced.rounds[1].reinforcements,[{rocket_ship:5},{}]);
 await assert.rejects(runTool('simulate_battle',{...input,
  reinforcements:[{round:2,side:'defense',army:{hoplite:8}}]},'owner-a'),reject('unknown_unit'));
});

test('El mapa de Atlas conserva cobertura, distingue fichas ausentes y filtra por coordenadas', async()=>{
 const search=(query, user='owner-a')=>runTool('search_atlas_map',query,user);
 await assert.rejects(search({},null),reject('unauthenticated'));
 await assert.rejects(search({x:44}),reject('invalid_input'));
 const world=await search({limit:2});
 assert.equal(world.server,'s74-es');
 assert.equal(world.coverage.islands,3);
 assert.equal(world.coverage.with_wonder,3);
 assert.equal(world.coverage.occupied_slots_listed,1);
 assert.equal(world.coverage.with_city_list,2);
 assert.equal(world.coverage.city_records_listed,1);
 assert.equal(world.matched,3);
 assert.equal(world.next_offset,2);
 assert.equal(world.islands.length,2);
 assert.deepEqual((await search({limit:2,offset:2})).islands,
  (await search({limit:4})).islands.slice(2));
 const {islands:[example]}=await search({x:2,y:2});
 assert.equal(example.wonder,'Templo de Poseidón');
 assert.equal(example.sawmill_level,3);
 assert.equal(example.cities.length,1);
 const db=database();
 await runTool('save_account',{account_id:'test-atlas',data:{
  alias:'Mi cuenta',player_name:'Jugador de prueba',server_settings:{server_code:'s74-es'}
 }},'owner-a',db);
 await runTool('save_city',{account_id:'test-atlas',city_id:'test-city',observed_at:date,data:{
  name:'Marmolin',coordinates:{x:2,y:2}
 }},'owner-a',db);
 const query={account_id:'test-atlas',x:2,y:2};
 const ownerMap=await runTool('search_atlas_map',query,'owner-a',db);
 assert.deepEqual(ownerMap.islands[0].own_cities_absent_from_list,['Marmolin']);
 await assert.rejects(runTool('search_atlas_map',query,'owner-b',db),reject('not_found'));
 db.close();
 assert.equal((await search({x:1,y:2})).islands[0].cities.length,0);
 const detailed=await search({limit:2,include_cities:true});
 assert.equal(detailed.islands[0].cities,null);
 const alliance=await search({alliance:'demo',limit:50});
 assert.equal(alliance.matched,1);
 assert.equal(alliance.islands[0].coordinates,'2:2');
 assert.match((await search({alliance:'sin-ficha'})).notes.at(-1),/exclusivamente/);
 const filtered=await search({x:2,y:2,radius:2,resource:'marmol',wonder:'Poseidon',min_resource_level:2,min_sawmill_level:3,min_free_slots:10});
 assert.equal(filtered.islands[0].coordinates,'2:2');
 assert.ok(filtered.islands.every(island=>island.resource==='Mármol'&&island.distance<=2&&island.free_slots>=10));
});

test('2.0 devuelve recibos y resúmenes pequeños, con proyección, paginación y metadatos explícitos', async () => {
 const db=database();
 const call=(name,args)=>runTool(name,{account_id:'resumen',...args},'owner',db);
 try {
  await call('save_account',{data:{alias:'Prueba'}});
  const first=await call('save_city',{city_id:'capital',observed_at:date,data:{name:'Capital',stocks:{wine:12},capacity:{wine:50}}});
  assert.deepEqual(Object.keys(first).sort(),['record_id','revision','updated_at']);
  await call('save_entry',{entry_id:'activa',kind:'plan',data:{title:'En curso',content:'x'.repeat(8000),status:'pending'}});
  await call('save_entry',{entry_id:'archivada',kind:'plan',data:{title:'Terminada',status:'done'}});
  const summary=await call('get_account',{limit:1,kinds:['plan']});
  assert.equal(summary.view,'summary');
  assert.equal(summary.coverage.historyIncluded,false);
  assert.deepEqual(summary.records.map(row=>row.record_id),['activa']);
  assert.equal(summary.records[0].data.content,undefined);
  const city=await call('get_account',{record:{kind:'city',record_id:'capital'},fields:['stocks'],include_metadata:true});
  assert.deepEqual(city.records[0].data,{stocks:{wine:12},_field_observed_at:{'stocks.wine':date}});
  const pages=await call('get_account',{kinds:['plan'],include_history:true,limit:1,fields:['title']});
  const continuation=await call('get_account',{kinds:['plan'],include_history:true,limit:1,fields:['title'],cursor:pages.next_cursor});
  assert.notEqual(pages.records[0].record_id,continuation.records[0].record_id);
  assert.equal(continuation.next_cursor,null);
  assert.deepEqual(Object.keys(continuation.records[0].data),['title']);
  await assert.rejects(call('save_entry',{entry_id:'archivada',kind:'plan',expected_revision:1,data:{status:'proposed'}}),reject('invalid_transition'));
  const detail=await call('save_entry',{entry_id:'activa',kind:'plan',expected_revision:1,return_record:true,data:{status:'in_progress'}});
  assert.equal(detail.data.content.length,8000);
 } finally {db.close();}
});

test('la retención por revisión preserva las revisiones anteriores a la migración y el aislamiento de cuenta',async()=>{
 const db=database();
 try {
  const write=(account_id,expected_revision)=>runTool('save_account',{account_id,expected_revision,data:{alias:'C'+expected_revision}},'owner',db);
  await write('retencion',0);
  db.prepare('UPDATE icariam_history SET retention_eligible=0 WHERE account_id=?').bind('retencion').run();
  await write('otra',0);
  for(let i=1;i<=53;i++) await write('retencion',i);
  const revisions=db.prepare('SELECT revision FROM icariam_history WHERE account_id=? ORDER BY revision').bind('retencion').all().results.map(r=>r.revision);
  assert.deepEqual(revisions,[1,...Array.from({length:50},(_,i)=>i+5)]);
  assert.equal(db.prepare('SELECT count(*) AS n FROM icariam_history WHERE account_id=?').bind('otra').first().n,1);
 } finally {db.close();}
});

test('el límite operativo se comunica y bloquea un plan con cartera de compromisos incompleta',async()=>{
 const db=database();
 const call=(name,args={})=>runTool(name,{account_id:'tope',...args},'owner',db);
 try {
  await call('save_account',{data:{alias:'Prueba'}});
  const insert=db.prepare("INSERT INTO icariam_records(owner_id,account_id,kind,record_id,data,revision,updated_at) VALUES ('owner','tope','plan',?,?,1,?)");
  for (let i=0;i<350;i++) insert.bind('p-'+i,'{"status":"pending"}',date).run();
  const ledger=await call('get_account',{view:'ledger'});
  assert.equal(ledger.coverage.operationalLimited,true);
  assert.equal(ledger.coverage.operationalComplete,false);
  assert.ok(ledger.records.length<=257);
  await assert.rejects(call('get_operational_plan'),reject('incomplete_ledger'));
  const first=await call('get_account',{view:'summary',kinds:['plan'],limit:40});
  const second=await call('get_account',{kinds:['plan'],limit:40,cursor:first.next_cursor});
  assert.equal(second.records.length,40);
  assert.ok(!second.records.some(row=>first.records.some(other=>other.record_id===row.record_id)));
 } finally {db.close();}
});

test('un turno 2.0 proyecta reservas actuales y protege el estado heredado frente a otro escritor',async()=>{
 const db=database();
 const call=(name,args,owner='owner')=>runTool(name,{account_id:'migrada',...args},owner,db);
 const state={kind:'note',entry_id:'ops-state-v1',expected_revision:0,data:{title:'Estado anterior',content:'{"marker":17,"reservations":[]}'}};
 const exact=()=>call('get_account',{record:{kind:'note',record_id:'ops-state-v1'}});
 try {
  await call('save_account',{data:{alias:'Prueba'}});
  await call('save_account',{data:{alias:'Otra cuenta'}},'other');
  await call('save_entry',state);
  db.prepare("INSERT INTO icariam_turn_control VALUES ('owner','migrada',1)").run();
  db.prepare("INSERT INTO icariam_turns(owner_id,account_id,turn_id,world,status,created_at,updated_at) VALUES ('owner','migrada','test','atlas','open',?,?)").bind(date,date).run();
  db.prepare("INSERT INTO icariam_turn_actions(owner_id,account_id,turn_id,action_id,idempotency_key,status,payload,updated_at) VALUES ('owner','migrada','test','a','key','unknown','{}',?)").bind(date).run();
  db.prepare("INSERT INTO icariam_reservations VALUES ('owner','migrada','test','a','gold',20,'held',?)").bind(date).run();
  const projected=JSON.parse((await exact()).records[0].data.content);
  assert.equal(projected.marker,17);
  assert.deepEqual(projected.reservations.map(r=>r.claims),[{gold:20}]);
  await assert.rejects(call('save_entry',{...state,expected_revision:1}),reject('legacy_state_read_only'));
  assert.equal((await call('get_history',{kind:'note',record_id:'ops-state-v1'})).history.length,1);
  assert.equal((await call('save_entry',state,'other')).revision,1);
 } finally {db.close();}
});

test('account_policy actualiza por clave y revisión la configuración antigua, filtra caducidad y conserva el ámbito de autorización',async()=>{
 const db=database();
 const call=(name,args={},owner='owner')=>runTool(name,{account_id:'politica',...args},owner,db);
 const read=(args={})=>call('account_policy',args);
 const patch=(expected_revision,changes)=>call('account_policy',{operation:'patch',expected_revision,changes});
 try {
  await call('save_account',{data:{alias:'Prueba',world:'Mundo'}});
  await call('save_city',{city_id:'capital',observed_at:date,data:{name:'Capital'}});
  await call('save_entry',{kind:'plan',entry_id:'orden',data:{title:'Pedido'}});
  const base={account_id:'politica',world:'Mundo',legacy:{nested:true},account_preferences:{
   turn_execution:{account_id:'politica',world:'Mundo',mode:'authorized_adapter',adapter_id:'authorized-game',
    authorization:{source:'user_instruction',status:'active',scope:'turnos normales',recorded_at:date}},logistics:{otra:42},
  }};
  // Seed the actual pre-2.0 JSON-string-on-disk representation.
  db.prepare("INSERT INTO icariam_records(owner_id,account_id,kind,record_id,data,revision,updated_at) VALUES ('owner','politica','note','ops-config-v1',?,1,?)")
   .bind(JSON.stringify({title:'Ficha',content:JSON.stringify(base)}),date).run();
  const valid={id:'vigente',kind:'market_order',record_id:'orden',status:'active',expires_at:new Date(Date.now()+36e5).toISOString()};
  const past={...valid,id:'pasada',expires_at:new Date(Date.now()-36e5).toISOString()};
  const first=await patch(1,[
   {type:'set_preference',section:'construction',path:['priority_city_id'],value:'capital'},
   {type:'upsert_rule',rule:valid},{type:'upsert_rule',rule:past},
  ]);
  assert.equal(first.revision,2);
  assert.deepEqual(Object.keys(first).sort(),['record_id','revision','updated_at']);
  assert.deepEqual((await read({preferences:['construction']})).preferences,{construction:{priority_city_id:'capital'}});
  assert.deepEqual((await read()).active_rules.map(r=>r.id),['vigente']);
  assert.equal((await read({rule_id:'pasada'})).effective,false);
  const stored=JSON.parse(db.prepare("SELECT data FROM icariam_records WHERE record_id='ops-config-v1'").first().data);
  assert.equal(typeof stored.content,'object');
  assert.deepEqual(stored.content.legacy,{nested:true});
  assert.deepEqual(stored.content.account_preferences.turn_execution,base.account_preferences.turn_execution);
  assert.equal(typeof (await call('get_account',{record:{kind:'note',record_id:'ops-config-v1'}})).records[0].data.content,'string');
  await assert.rejects(patch(1,[{type:'remove_rule',id:'vigente'}]),reject('revision_conflict'));
  await assert.rejects(patch(2,[{type:'set_preference',section:'construction',path:['authorization'],value:true}]),reject('invalid_policy'));
  await assert.rejects(patch(2,[{type:'set_preference',section:'construction',path:['priority_city_id'],value:'desconocida'}]),reject('invalid_policy'));
  await assert.rejects(call('account_policy',{},'another'),reject('not_found'));
  for(const unsafe of ['{"a":{"__proto__":{"unsafe":1}}}','{"a":[{"access_token":"sensitive"}]}']) {
   await assert.rejects(call('save_entry',{kind:'note',entry_id:'ops-config-v1',expected_revision:2,data:{content:unsafe}}),reject('secret_rejected'));
  }
  await patch(2,[{type:'remove_rule',id:'vigente'}]);
  assert.deepEqual((await read()).active_rules,[]);
 } finally {db.close();}
});

test('Mayor and Spymaster imports use the authenticated ledger and preserve revisions on replay', async () => {
  const db = database();
  const owner = 'importer';
  const account_id = 'demo-import';
  const call = (name,args) => runTool(name,{account_id,...args},owner,db);
  try {
    await call('save_account',{data:{alias:'Titular',server_settings:{server_code:'s1-es'}}});
    const env = {server:'s1-es',producedAt:date,player:null,producer:'mayor@0.3.1',schema:'mayor.snapshot.v1'};
    await call('save_city',{city_id:'legacy-city',observed_at:date,data:{name:'Ciudad de prueba',coordinates:{x:1,y:2}}});
    const envelope = {...env,payload:{gold:100,islands:{},cities:[{id:'811',name:'Ciudad de prueba',coords:'1:2',
      islandId:'1',capital:true,lux:'glass',b:{warehouse:[2,1]},freeSlots:1,freeCitizens:2,population:4,
      stock:{wood:7,wine:0,marble:0,glass:2,sulfur:0},capacity:20,wineSpendings:1,prodPerHour:{wood:1,lux:2}}]}};
    const saved = await call('import_observations',{envelope});
    assert.equal(saved.complete,true); assert.equal(saved.results[0].record_id,'legacy-city');
    assert.equal(saved.results[0].revision,2);
    const repeated = await call('import_observations',{envelope});
    assert.deepEqual(repeated.results,[{record_id:'legacy-city',status:'unchanged',revision:2}]);
    const spy = {...env,schema:'spymaster.reports.v1',producer:'spymaster@0.1.0',player:'Titular',
      payload:{targets:{},reports:[{id:'91',mission:'garrison',target:{city:'Ciudad B'},units:{slinger:2}}]}};
    const report = await call('import_observations',{envelope:spy});
    assert.equal(report.results[0].status,'saved');
    const exact = await call('get_account',{record:{kind:'report',record_id:report.results[0].record_id}});
    assert.equal(JSON.parse(exact.records[0].data.content).units.slinger,2);
    await assert.rejects(runTool('import_observations',{account_id,envelope},'another-owner',db),reject('not_found'));
  } finally { db.close(); }
});
