import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {applyMigrations} from './migrations.mjs';
import {readDashboardLedger, runTool, savePlanning} from '../outputs/service-test.mjs';
import {prepareDriveResourceReports} from '../plugin-src/skills/operativo-diplomat-drive/scripts/recursos-por-jugador.mjs';
function database(){const sql=new DatabaseSync(':memory:');applyMigrations(sql);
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

test('Diplomacia suma entregas por jugador y concilia el Intendente, Excel y Comercio', async () => {
  const db = database();
  const owner = 'owner-resources';
  const accountId = 'atlas-resources';
  const world = 'Atlas';
  const server = 's74-es';
  const sheetId = 'test-spreadsheet-for-mayor';
  const censusId = 'test-spreadsheet-for-atlas';
  const localTime = '24/11/2026 18:07';
  const instant = '2026-11-24T17:07:00.000Z';
  const outside = { city_id: '74433', name: 'Isla', coordinates: '44:90', owner: 'Viajero' };
  const verified = 'a'.repeat(20);
  const byCensus = 'b'.repeat(20);
  const unknown = 'c'.repeat(20);
  const internal = 'd'.repeat(20);
  const sameMinute = 'e'.repeat(20);
  const otherCase = 'f'.repeat(20);
  const outsideConfirmedCut = '1'.repeat(20);
  const occupation = '2'.repeat(20);
  const local = { city_id: '6049', name: 'Capital' };
  const add = (kind, entry_id, content) => runTool('save_entry', {
    account_id: accountId, kind, entry_id, expected_revision: 0,
    data: { title: entry_id, status: 'done', observed_at: instant, content: JSON.stringify(content) },
  }, owner, db);
  const view = (player_key, limit = 12) => runTool('get_trade', {
    account_id: accountId, view: 'resources', player_key, limit,
  }, owner, db);

  function row(key, other, incoming = false) {
    const origin = incoming ? other : local.name;
    const dest = incoming ? local.name : other;
    const message = incoming
      ? 'Tu flota mercante proveniente de ' + origin + ' regresa a tu ciudad ' + dest + ' y descarga'
      : 'Tu flota mercante de ' + origin + ' ha llegado a ' + dest + ' y ha traído los siguientes bienes:';
    return [localTime, local.name, 'Mercancías', message, origin, dest, 'Madera', '5.000', null, null, null, null, local.city_id, null, key];
  }
  const log = ['', '', '', '', '', '', '', '', '', '', '', '', '', '', 'Clave del evento'];
  const detail = ['', '', '', '', '', '', '', '', 'Clave del evento'];
  function line(key, other, id, inbound = false) {
    return [localTime, 'Llegada', 'Material', 'Madera', '5.000',
      inbound ? other : local.name, inbound ? local.name : other, local.name, key, '1',
      inbound ? id : local.city_id, inbound ? local.city_id : id, null, null, 'Mercancías'];
  }

  try {
    await runTool('save_account', { account_id: accountId, data: { alias: 'Mía', world, server_settings: { server_code: server } } }, owner, db);
    for (const [city_id, name] of [[local.city_id, local.name], ['6002', 'Almacén propio']]) {
      await runTool('save_city', { account_id: accountId, city_id, observed_at: instant, data: { name } }, owner, db);
    }
    await add('note', 'ops-module-mayor-v1', { city_news: { drive: { spreadsheet_id: sheetId } } });
    await add('note', 'ops-alliance-drive-catalog-v1', { files: [{ id: censusId, kind: 'censo de Atlas' }] });
    await add('report', 'diplomat-recursos-hoja-censo-v1', {
      type: 'diplomacy_resource_city_index', accountId, server, sheetId: censusId,
      cities: [
        { city: 'Puerto Especial', player: 'Viajero', alliance: 'PAX', unique: true, observedAt: instant, row: 233, eventKeys: [byCensus] },
        { city: 'PUERTO ESPECIAL', player: 'Otro', unique: true, observedAt: instant, row: 234 },
        { city: 'Nombre dudoso', player: 'Otro', unique: true, observedAt: instant, row: 235 },
        { city: 'Nombre dudoso', player: 'Homónimo', unique: true, observedAt: instant, row: 500 },
      ],
    });
    await add('report', 'transporte-11142734', {
      game_transport_id: '11142734', origin: local, destination: outside, cargo: { wood: 5000 },
      arrival_observed_at: instant, arrival_evidence: 'ID comprobado en el aviso de llegada',
    });
    await add('report', 'transporte-11142735', {
      game_transport_id: '11142735', origin: local, cargo: { wood: 5000 },
      destination: { city_id: '74434', name: 'Puerto ocupado', owner: 'Dueño', relationship: 'occupied' },
      arrival_observed_at: instant, arrival_evidence: 'ID comprobado en el aviso de llegada',
    });
    await add('report', 'ops-estado-intendente-atlas-test', {
      account_id: accountId, world, server_code: server, movimientos_vinculados: [[verified, '11142734']],
    });
    await add('report', 'ops-mayor-noticias-atlas-test', {
      world, account_id: accountId, filas: [
        { fecha: '24.11.2026 18:07', categorias: ['Mercancías'], asunto: row(verified, 'Isla')[3], clave: verified,
          lugar: local.name, ciudad_id: local.city_id, enlaces: [{ texto: local.name, ciudad_id: local.city_id }, { texto: 'Isla', ciudad_id: '74433' }],
          imagenes: [{ etiqueta: 'Madera', cantidad_visible: '5.000' }] },
      ],
    });
    const imported = prepareDriveResourceReports({
      accountId, world, sheetId, modifiedAt: instant, timeZone: 'Europe/Madrid',
      cities: [{ id: local.city_id, name: local.name }, { id: '6002', name: 'Almacén propio' }],
      logRows: [log, row(verified, 'Isla'), row(sameMinute, 'Isla'), row(byCensus, 'Puerto Especial', true),
        row(unknown, 'Nombre dudoso'), row(internal, 'Almacén propio'), row(otherCase, 'PUERTO ESPECIAL', true),
        row(outsideConfirmedCut, 'Puerto Especial', true), row(occupation, 'Puerto ocupado')],
      detailRows: [detail, line(verified, 'Isla', '74433'), line(sameMinute, 'Isla', '74433'),
        line(byCensus, 'Puerto Especial', null, true), line(unknown, 'Nombre dudoso', null), line(internal, 'Almacén propio', '6002')],
    });
    for (const record of [...imported.records, imported.control]) await runTool('save_entry', record, owner, db);
    const insert = db.prepare('INSERT INTO icariam_records (owner_id, account_id, kind, record_id, data, revision, updated_at) VALUES (?,?,?,?,?,1,?)');
    const receipt = {
      type: 'trade_receipt', channel: 'barter', partner: { key: 'name:Viajero', name: 'Viajero', alliance: 'PAX' },
      partnerCity: { gameCityId: '74433', name: 'Isla' }, ownCity: { id: local.city_id, name: local.name },
      direction: 'outgoing', cargo: { wood: 5000 }, occurredAt: instant, reference: 'Transporte-11142734', evidence: 'Comprobante del mismo envío',
    };
    insert.bind(owner, accountId, 'trade', 'comercio-rec-same', JSON.stringify({ status: 'done', content: JSON.stringify(receipt) }), instant).run();
    insert.bind(owner, accountId, 'trade', 'comercio-rec-pending', JSON.stringify({
      status: 'in_progress', content: JSON.stringify({ ...receipt, reference: '11142738' }),
    }), instant).run();

    const balance = await view('name:viajero');
    assert.deepEqual(balance.given, { wood: 10000 });
    assert.deepEqual(balance.received, { wood: 5000 });
    assert.equal(balance.count, 3);
    assert.equal(balance.coverage.pending, 2);
    assert.equal(balance.coverage.sheetThrough, instant);
    assert.equal(balance.records.filter(record => record.sources.includes('commerce')).length, 1);
    assert.equal(balance.records.filter(record => record.sources.includes('census')).length, 1);
    assert.ok(balance.records.some(record => record.sources.includes('log') && record.sources.includes('sheet')));
    const paged = await view('name:Viajero', 1);
    assert.deepEqual(paged.given, balance.given);
    assert.equal(paged.records.length, 1);
    assert.deepEqual((await view('name:Otro')).received, { wood: 5000 });
    assert.equal((await view('name:Dueño')).count, 0);
    assert.deepEqual((await view(undefined)).partners.map(partner => partner.name), ['Otro', 'Viajero']);
    await assert.rejects(runTool('get_trade', { account_id: accountId, view: 'resources' }, 'another-owner', db), reject('not_found'));
  } finally { db.close(); }
});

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

    const main = await runTool('get_account', { account_id: account, limit: 3 }, owner, db);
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
 await call('save_entry',{account_id:'test',kind:'note',entry_id:'old-note',expected_revision:0,data:{title:'Diario',status:'done'}});
 const summary=await call('get_account',{account_id:'test',view:'summary'});
 const summaryCity=summary.records.find(x=>x.kind==='city');
 assert.equal(summary.view,'summary');assert.equal(summary.next_cursor,null);assert.equal(summary.coverage.historyIncluded,false);
 assert.equal(summaryCity.data.stocks.wood,90);assert.equal(summaryCity.data.observed_at,date);assert.equal('_field_observed_at' in summaryCity.data,false);
 assert.equal(summary.records.some(x=>x.record_id==='old-note'),false);
 assert.equal((await call('get_account',{account_id:'test'})).records.some(x=>x.record_id==='old-note'),true);
 await assert.rejects(call('get_account',{account_id:'test',view:'summary',cursor:{updated_at:date,kind:'note',record_id:'x'}}),reject('invalid_input'));
 const hist=(await call('get_history',{account_id:'test',kind:'city',record_id:'capital'})).history;assert.equal(hist.length,2);assert.equal(hist[0].data.stocks.wood,90);
 let note=await call('save_entry',{account_id:'test',kind:'note',entry_id:'retention',expected_revision:0,data:{title:'Retención',content:'0'}});
 for(let i=1;i<52;i++)note=await call('save_entry',{account_id:'test',kind:'note',entry_id:'retention',expected_revision:note.revision,data:{content:String(i)}});
 const kept=(await call('get_history',{account_id:'test',kind:'note',record_id:'retention',limit:50})).history;
 assert.equal(note.revision,52);assert.equal(kept.length,50);assert.equal(kept[0].revision,52);assert.equal(kept.at(-1).revision,3);
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM icariam_history WHERE record_id='retention'").first().n,50);
 assert.deepEqual((await call('list_accounts',{},'owner-b')).accounts,[]);
 await assert.rejects(call('get_account',{account_id:'test'},'owner-b'),reject('not_found'));
 assert.ok((await call('audit_account',{account_id:'test'})).issues.some(x=>x.type==='depletion'));
 await assert.rejects(call('save_city',{...patch,expected_revision:2,observed_at:'2020-01-01T00:00:00Z'}),reject('stale_observation'));
 db.close();
});

test('La mejora de un edificio se guarda por ciudad y puede convivir con una mejora general', async () => {
  const db = database();
  const owner = 'owner-a';
  const accountId = 'imperio-test';
  async function saveCity(city_id, buildings, expected_revision = 0, observed_at = date) {
    return runTool('save_city', { account_id: accountId, city_id, expected_revision, observed_at,
      data: { name: city_id, buildings } }, owner, db);
  }
  const save = (expectedRevision, action) => savePlanning({ accountId, expectedRevision, action }, owner, db);
  const focus = (cityId) => ({ type: 'set_focus', cityId });
  const target = (cityId, building, expectedLevel) =>
    ({ type: 'set_building_upgrade', cityId, upgrade: { building, expectedLevel } });
  try {
    await runTool('save_account', { account_id: accountId, data: { alias: 'Imperio de prueba' } }, owner, db);
    await saveCity('marmoria', { carpinteria: 4 });
    await saveCity('vinaria', { residencia_gobernador: 8, deposito_1: 20, deposito_2: 18 });

    const general = await save('0:0', focus('marmoria'));
    const both = await save(general.revision, target('vinaria', 'residencia_gobernador', 8));
    assert.equal(both.focusCityId, 'marmoria');
    assert.deepEqual(both.specificUpgrades.vinaria,
      { building: 'residencia_gobernador', fromLevel: 8, toLevel: 9 });
    await assert.rejects(save(general.revision, target('vinaria', 'deposito_2', 18)), reject('revision_conflict'));
    await assert.rejects(save(both.revision, target('marmoria', 'residencia_gobernador', 8)), reject('invalid_input'));
    await assert.rejects(save(both.revision, target('vinaria', 'deposito_2', 20)), reject('revision_conflict'));

    const switched = await save(both.revision, target('marmoria', 'carpinteria', 4));
    assert.equal(switched.focusCityId, null);
    assert.equal(switched.specificUpgrades.marmoria.toLevel, 5);
    assert.equal(switched.specificUpgrades.vinaria.toLevel, 9);
    const changed = await save(switched.revision, target('vinaria', 'deposito_2', 18));
    assert.equal(changed.specificUpgrades.vinaria.toLevel, 19);
    assert.equal(changed.specificUpgrades.vinaria.building, 'deposito_2');

    await saveCity('marmoria', { carpinteria: 5 }, 1, new Date().toISOString());
    const generalAgain = await save(changed.revision, focus('vinaria'));
    assert.equal(generalAgain.focusCityId, 'vinaria');
    assert.deepEqual(generalAgain.specificUpgrades, {});
    await assert.rejects(savePlanning({ accountId, expectedRevision: generalAgain.revision,
      action: target('vinaria', 'deposito_2', 18) }, 'owner-b', db), reject('not_found'));
  } finally { db.close(); }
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

test('La mejora específica activa alimenta el plan operativo con fecha persistida y evidencia del corte', async () => {
 const db = database();
 const account_id = 'atlas-plan-test';
 const user = 'owner-a';
 const call = (name, args) => runTool(name, { account_id, ...args }, user, db);
 const observed_at = new Date(Date.now() - 3_600_000).toISOString();
 const dueAt = new Date(Date.now() + 24 * 3_600_000).toISOString();
 const validUntil = new Date(Date.now() + 18 * 3_600_000).toISOString();
 const note = (entry_id, content) => call('save_entry', { kind: 'note', entry_id, expected_revision: 0,
   data: { title: entry_id, content: JSON.stringify(content) } });
 try {
  await call('save_account', { data: { alias: 'Atlas de prueba', world: 'Atlas' } });
  const city = await call('save_city', { city_id: 'novaria', observed_at,
    data: { name: 'Novaria', buildings: { residencia_gobernador: 8 }, stocks: { wood: 1100 },
      capacity: { wood: 3000 }, protected: { wood: 100 }, net_per_hour: { wood: 0 } } });
  const active = await savePlanning({ accountId: account_id, expectedRevision: '0:0',
    action: { type: 'set_building_upgrade', cityId: 'novaria', upgrade: { building: 'residencia_gobernador', expectedLevel: 8 } } }, user, db);
  const plan = await call('get_operational_plan', {});
  const milestoneId = 'obra:novaria:residencia_gobernador:9';
  assert.deepEqual(plan.milestones.map((row) => row.id), [milestoneId]);
  assert.equal(plan.milestones[0].status, 'quote_pending');
  const update = { type: 'set_operational_deadline', milestoneId, dueAt };
  const persisted = await savePlanning({ accountId: account_id, expectedRevision: active.revision, action: update }, user, db);
  assert.notEqual(active.revision, persisted.revision);
  await assert.rejects(savePlanning({ accountId: account_id, expectedRevision: active.revision, action: update }, user, db), reject('revision_conflict'));
  const state = await note('ops-state-v1', { snapshot_id: 'cut-1' });
  await note('ops-planificacion-evidencia-v1', {
   schema_version: '1.0.0', account_id, world: 'Atlas', snapshot_id: 'cut-1', observed_at,
   revisions: { 'note:ops-state-v1': state.revision, 'city:novaria': city.revision },
   quotes: [{ cityId: 'novaria', building: 'residencia_gobernador', level: 9, cost: { wood: 1000 },
     durationSeconds: 3600, source: 'cotización de prueba', validUntil }],
   queues: [{ cityId: 'novaria', observedAt: observed_at, freeAt: observed_at, jobs: [] }],
  });
  const verified = await call('get_operational_plan', { turn_open: true });
  assert.equal(verified.milestones[0].status, 'planned');
  assert.equal(verified.milestones[0].dueAt, dueAt);
  assert.equal(verified.actions[0].kind, 'build');
  assert.equal(verified.actions[0].at, verified.asOf);
  assert.equal(verified.horizons[0].finishIds[0], milestoneId);
  await assert.rejects(runTool('get_operational_plan', { account_id }, 'owner-b', db), reject('not_found'));
  await call('save_city', { city_id: 'novaria', observed_at: new Date().toISOString(), expected_revision: city.revision,
    data: { stocks: { wood: 200 } } });
  const refreshed = await call('get_operational_plan', {});
  assert.equal(refreshed.milestones[0].status, 'quote_pending');
  assert.equal(refreshed.revisions.evidence, null);
 } finally { db.close(); }
});

test('La normalización toma niveles terminados, conserva las copias y compara mejoras como alternativas', async () => {
 const db=database();
 const account_id='atlas-normalization-test';
 const call=(name,args)=>runTool(name,{account_id,...args},'owner-a',db);
 const observed_at=new Date(Date.now()-60000).toISOString();
 const finishAt=new Date(Date.now()+3600000).toISOString();
 const validUntil=new Date(Date.now()+7200000).toISOString();
 const planId='normalizacion-edificios-atlas';
 const put=(kind,entry_id,content)=>call('save_entry',{
  kind,entry_id,expected_revision:0,data:{title:entry_id,status:'in_progress',content:JSON.stringify(content)},
 });
 try {
  await call('save_account',{data:{alias:'Atlas de prueba',world:'Atlas'}});
  const city=await call('save_city',{city_id:'novaria',observed_at,data:{
   name:'Novaria',buildings:{carpinteria:4,oficina_arquitecto:4,deposito_1:2,almacen:6},
   stocks:{wood:1000},capacity:{wood:3000},protected:{wood:100},net_per_hour:{wood:0},
  }});
  await call('save_city',{city_id:'colonia',observed_at,data:{
   name:'Colonia',buildings:{carpinteria:7,oficina_arquitecto:7,deposito_2:4},
  }});
  await call('save_city',{city_id:'capital',observed_at,data:{
   name:'Capital',capital:true,buildings:{carpinteria:12},
  }});
  await put('plan',planId,{plan_type:'recurring_building_standardization'});
  await put('note','ops-config-v1',{account_preferences:{construction:{
   normalization:{enabled:true,plan_id:planId},
  }}});
  const state=await put('note','ops-state-v1',{snapshot_id:'cut-1'});
  await put('note','ops-planificacion-evidencia-v1',{
   schema_version:'1.0.0',account_id,world:'Atlas',snapshot_id:'cut-1',observed_at,
   revisions:{'note:ops-state-v1':state.revision,'city:novaria':city.revision},
   quotes:['carpinteria','oficina_arquitecto'].map(building=>({
    cityId:'novaria',building,level:5,cost:{wood:800},durationSeconds:600,source:'Cotización comprobada',validUntil,
   })),
   queues:[{cityId:'novaria',observedAt:observed_at,freeAt:finishAt,jobs:[{
    building:'deposito_1',level:3,rank:1,phase:'active',cost:{wood:80},startsAt:observed_at,endsAt:finishAt,
   }]}],
  });
  const plan=await call('get_operational_plan',{turn_open:true});
  const novaria=plan.normalization.cities.find(({cityId})=>cityId==='novaria');
  assert.deepEqual(novaria.steps.map(({building,level,next,target,status})=>[building,level,next,target,status]),[
   ['carpinteria',4,5,7,'planned'],
   ['oficina_arquitecto',4,5,7,'planned'],
   ['deposito_1',2,3,4,'queued'],
  ]);
  assert.equal(novaria.steps[0].candidate.startAt,finishAt);
  assert.equal(novaria.steps[1].candidate.budget.available.wood,900);
  assert.deepEqual(plan.milestones.map(({building})=>building),['deposito_1']);
  assert.equal(plan.normalization.cities.find(({cityId})=>cityId==='colonia').steps.length,0);
 } finally { db.close(); }
});

test('SIMULADOR entrega el retorno de inversión con el mismo corte, separa EJEMPLO y protege el saldo', async () => {
 const db=database();
 const account_id='atlas-investment-test';
 const call=(name,args)=>runTool(name,{account_id,...args},'owner-a',db);
 const epoch=Date.now()-3_600_000;
 const at=(hours)=>new Date(epoch+hours*3_600_000).toISOString();
 const put=(kind,entry_id,content,expected_revision=0)=>call('save_entry',{
  kind,entry_id,expected_revision,data:{title:entry_id,status:'in_progress',content:JSON.stringify(content)},
 });
 try {
  await call('save_account',{data:{alias:'Atlas de prueba',world:'Atlas'}});
  const city=await call('save_city',{city_id:'marmoria',observed_at:at(0),data:{
   name:'Marmoria',stocks:{wood:600},capacity:{wood:1000},protected:{wood:100},net_per_hour:{wood:0},
  }});
  const state=await put('note','ops-state-v1',{snapshot_id:'cut-1',reservations:[
   {state:'reserved',claims:{'city:marmoria:wood':100}},
  ]});
  const preferences={investment_planning:{enabled:true,plan_id:'investment',candidates:[
   {id:'population',family:'population',label:'Activar Marmoria',cityId:'marmoria'},
   {id:'island',family:'donation',label:'Aserradero',island:'20:33'},
  ]}};
  const config=await put('note','ops-config-v1',{account_preferences:preferences});
  const plan=await put('plan','investment',{summary:'Probar inversiones'});
  const simulator=await put('note','ops-module-simulador-v1',{});
  const projection=await put('report','projection',{
   account_id,world:'Atlas',snapshot_id:'cut-1',producer:'operativo-simulador',
  });
  const effect=(cost,wood)=>({costs:[{at:at(0),cityId:'marmoria',amount:{wood:cost}}],
   flows:[{from:at(2),until:at(24*182),rampHours:10,netPerHour:{wood}}]});
  const inputs={
   schema_version:'1.0.0', account_id, world:'Atlas', snapshot_id:'cut-1',
   projection_id:'projection', observed_at:at(0), valid_until:at(12),
   revisions:{'note:ops-state-v1':state.revision,'note:ops-config-v1':config.revision,
    'note:ops-module-simulador-v1':simulator.revision,'plan:investment':plan.revision,
    'report:projection':projection.revision,'city:marmoria':city.revision},
   candidates:[
    {id:'population',source:'plantilla verificada',nextStep:'Asignar trabajadores',verified:true,personal:effect(350,20)},
    {id:'island',source:'censo verificado',nextStep:'Evaluar donación',verified:true,personal:effect(150,10),
     alliance:effect(500,40),donation:{pendingWood:500,committedWood:480,workersConfirmed:true}},
   ],
  };
  const pending=await call('get_operational_plan',{turn_open:true});
  assert.equal(pending.investmentPlan.inputStatus,'pending');
  const inputSaved=await put('note','ops-sim-investment-v1',inputs);
  const monthly=(await call('get_operational_plan',{turn_open:true})).investmentPlan;
  assert.equal(monthly.inputStatus,'verified');
  assert.deepEqual(monthly.proposals.nextMonth,['population']);
  assert.equal(monthly.candidates[0].funding.budget[0].free,400);
  assert.ok(Math.abs(monthly.candidates[0].personal[0].woodEquivalent-10)<0.2);
  assert.equal(monthly.candidates[1].status,'evidence_pending');
  assert.ok(monthly.candidates[1].personal[4].woodEquivalent < monthly.candidates[1].alliance[4].woodEquivalent);
  assert.deepEqual(monthly.proposals.alliance,[]);
  inputs.candidates[0].personal.costs[0].amount.wood=401;
  inputs.candidates[1].donation.committedWood=500;
  await put('note','ops-sim-investment-v1',inputs,inputSaved.revision);
  const scoped=(await call('get_operational_plan',{})).investmentPlan;
  assert.equal(scoped.candidates[0].status,'budget_short');
  assert.deepEqual(scoped.proposals.alliance,['island']);
  await put('note','ops-state-v1',{snapshot_id:'cut-2'},state.revision);
  const stale=(await call('get_operational_plan',{})).investmentPlan;
  assert.equal(stale.inputStatus,'refresh');
  assert.deepEqual(stale.proposals.nextMonth,[]);
  assert.deepEqual(stale.proposals.alliance,[]);
  assert.equal(stale.candidates[0].personal,null);
 } finally { db.close(); }
});

test('El plan operativo distingue la construcción naval de la formación de reclutas', async () => {
 const db=database();
 const account_id='atlas-plan-naval';
 const call=(name,args)=>runTool(name,{account_id,...args},'owner-a',db);
 try {
  await call('save_account',{data:{alias:'Prueba Atlas'}});
  await call('save_city',{city_id:'111',observed_at:date,data:{name:'Astillero',buildings:{astillero_guerra:12}}});
  await call('save_city',{city_id:'222',observed_at:date,data:{name:'Base',buildings:{cuartel:9}}});
  await call('save_entry',{kind:'note',entry_id:'ops-config-v1',data:{title:'Objetivos militares',content:JSON.stringify({
   account_preferences:{military_recruitment:{enabled:true}},
  })}});
  for (const [id,orden] of [
   ['refuerzo-flota-prueba',{cuentaId:account_id,origenId:'111',destinoId:'222',modo:'naval',unidades:{submarine:1}}],
   ['refuerzo-reclutas-prueba',{cuentaId:account_id,origenId:'222',unidades:{hoplite:4}}],
  ]) await call('save_entry',{kind:'plan',entry_id:id,data:{title:id,status:'pending',priority:'high',content:JSON.stringify({
   id,project_type:'military_recruit_transport',estado:'en_formacion',orden,
  })}});
  const {militaryTransports}=await call('get_operational_plan',{});
  assert.equal(militaryTransports.enabled,true);
  assert.deepEqual(militaryTransports.lots.map(({mode,stage,destinationId,priority})=>[mode,stage,destinationId,priority]),[
   ['naval','en_formacion','222','high'],['land','en_formacion',null,'high'],
  ]);
 } finally { db.close(); }
});

test('El tablero impide un quinto Depósito, admite un Almacén y respeta las excepciones por ciudad', async () => {
 const db=database();
 const account_id='atlas-test';
 const user='owner-a';
 const call=(name,args)=>runTool(name,{account_id,...args},user,db);
 const buildings={deposito_1:4,deposito_2:6,deposito_3:6,deposito_4:6};
 const store=(cityId,building,fromLevel,expectedRevision)=>savePlanning({
  accountId:account_id,expectedRevision,action:{type:'save_subplan',subplan:{
   cityId,building,fromLevel,toLevel:fromLevel+1,title:'Obra de prueba',status:'pending',
  }},
 },user,db);
 try {
  await call('save_account',{data:{alias:'Prueba Atlas'}});
  await call('save_city',{city_id:'marmoria',observed_at:date,data:{name:'Marmoria',buildings}});
  await call('save_city',{city_id:'novaria',observed_at:date,data:{name:'Novaria',buildings}});
  await assert.rejects(() => store('marmoria','Warehouse 5',0,'0:0'),reject('storage_limit'));
  const warehouse=await store('marmoria','almacen',0,'0:0');
  const upgrade=await store('marmoria','deposito_1',4,warehouse.revision);
  await call('save_entry',{kind:'note',entry_id:'ops-config-v1',data:{title:'Excepción de prueba',content:JSON.stringify({
   account_preferences:{construction:{storage_buildings:{default_max:4,manual_exceptions:{marmoria:5}}}},
  })}});
  const fifth=await store('marmoria','deposito_5',0,'1:'+upgrade.revision.split(':')[1]);
  assert.equal(fifth.subplans.length,3);
  await assert.rejects(() => store('marmoria','deposito_6',0,fifth.revision),reject('storage_limit'));
  await assert.rejects(() => store('novaria','deposito_5',0,fifth.revision),reject('storage_limit'));
 } finally { db.close(); }
});

test('El interruptor del Mercader persiste en la cuenta y activa la próxima obra de un solo Almacén en Novaria', async () => {
 const db=database();
 const account_id='atlas-test';
 const user='owner-a';
 const call=(name,args)=>runTool(name,{account_id,...args},user,db);
 const toggle=(enabled,expectedRevision)=>savePlanning({
  accountId:account_id,expectedRevision,action:{type:'set_premium_trader',enabled},
 },user,db);
 try {
  await call('save_account',{data:{alias:'Prueba Atlas'}});
  await call('save_city',{city_id:'novaria',observed_at:date,data:{name:'Novaria',
   buildings:{deposito_1:20,deposito_2:20,deposito_3:20,deposito_4:20},
  }});
  await call('save_entry',{kind:'note',entry_id:'ops-config-v1',data:{title:'Objetivos',content:JSON.stringify({
   account_preferences:{premium_trader:{enabled:true,city_id:'novaria',building:'almacen',target_fraction:0.8}},
  })}});
  const plan=()=>call('get_operational_plan',{});
  const first=await plan();
  const goal=(result)=>result.milestones.find(row=>row.projectId==='premium-mercader');
  assert.equal(goal(first).id,'obra:novaria:almacen:1');
  assert.equal(goal(first).status,'quote_pending');
  assert.equal(first.premiumTrader.quoteReady,false);
  const paused=await toggle(false,first.revision);
  assert.equal(paused.premiumTrader.enabled,false);
  assert.equal(goal(await plan()),undefined);
  assert.equal((await plan()).premiumTrader.intake,null);
  await toggle(true,paused.revision);
  await call('save_city',{city_id:'novaria',expected_revision:1,observed_at:new Date().toISOString(),data:{buildings:{almacen:1}}});
  assert.equal(goal(await plan()).id,'obra:novaria:almacen:2');
 } finally { db.close(); }
});

test('Planes militares activa, evalúa, pausa y reanuda el mismo plan de una isla propia', async () => {
 const db=database();
 const account_id='atlas-test';
 const user='owner-a';
 const call=(name,args)=>runTool(name,{account_id,...args},user,db);
 const planId='farmeo-barbaros-marmoria';
 const island_key='20:33';
 const actions=(action)=>savePlanning({accountId:account_id,expectedRevision:'1:0',action},user,db);
 try {
  await call('save_account',{data:{alias:'Prueba Atlas'}});
  await call('save_city',{city_id:'marmoria',observed_at:date,data:{name:'Marmoria',coordinates:{x:20,y:33}}});
  await call('save_city',{city_id:'sulfuria',observed_at:date,data:{name:'Sulfuria',coordinates:{x:18,y:30}}});
  await call('save_entry',{kind:'note',entry_id:'ops-config-v1',data:{title:'Objetivos actuales',content:JSON.stringify({
   account_preferences:{barbarian_farming:{island_targets:{
    [island_key]:{enabled:true,origin_city_id:'marmoria'}, '18:30':{enabled:true,origin_city_id:'sulfuria'},
   }}},
  })}});
  await call('save_entry',{kind:'plan',entry_id:planId,data:{title:'Propuesta Marmoria',content:JSON.stringify({
   project_type:'military_plan',target:{target_type:'npc_barbarian_village',coordinates:{x:20,y:33}},
  })}});
  await call('save_entry',{kind:'report',entry_id:'ops-observation-test',data:{title:'Nivel comprobado',
   content:JSON.stringify({target_village:{coord:island_key,level:1,observed_at:date}}),
  }});
  const start={type:'start_barbarian_campaign',islandKey:island_key,baseCityId:'marmoria',expectedCampaignRevision:1};
  await assert.rejects(actions({...start,baseCityId:'sulfuria'}),reject('invalid_input'));
  const village=board=>board.villages.find(item=>item.key===island_key);
  const activated=village(await actions(start));
  assert.equal(activated.campaign.id,planId);
  assert.equal(activated.campaignRevision,2);
  assert.equal(activated.campaign.stage.to,10);
  assert.equal(village(await actions(start)).campaignRevision,2);
  const evaluate=(observation)=>call('evaluate_barbarian_campaign',{island_key,observation});
  const {campaign}=await evaluate({level:1,observed_at:date});
  const result=await evaluate({level:9,observed_at:new Date().toISOString(),base_army:campaign.stage.army});
  assert.equal(result.campaign.upcoming.to,20);
  assert.equal(result.game_action_executed,false);
  const pause={type:'pause_barbarian_campaign',islandKey:island_key,expectedCampaignRevision:result.revision};
  await assert.rejects(actions({...pause,expectedCampaignRevision:2}),reject('revision_conflict'));
  const pausedBoard=await actions(pause);
  const paused=village(pausedBoard);
  assert.equal(paused.enabled,false);
  assert.equal(pausedBoard.villages.find(item=>item.key==='18:30').enabled,true);
  await assert.rejects(evaluate({level:9,observed_at:new Date().toISOString()}),reject('not_found'));
  const resumed=village(await actions({...start,expectedCampaignRevision:paused.campaignRevision}));
  assert.deepEqual(resumed.campaign.order,result.campaign.order);
  assert.equal(resumed.enabled,true);
  const {records}=await call('get_account',{});
  assert.deepEqual(records.filter(row=>row.kind==='plan').map(row=>row.record_id),[planId]);
 } finally { db.close(); }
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

test('Comercio obtiene ciudades de WORLDLORD, concilia cada sentido y evita dobles apuntes', async () => {
  const db = database();
  const call = (name, args, owner = 'owner-a') => runTool(name, { account_id: 'atlas-test', ...args }, owner, db);
  const save = (action) => call('save_trade', { action });
  try {
    await call('save_account', { data: { alias: 'Cuenta de pruebas', server_settings: { server_code: 's74-es' } } });
    await call('save_city', { city_id: 'propia', observed_at: date, data: { name: 'Bodega', coordinates: { x: 41, y: 80 } } });
    await call('save_city', { city_id: 'otra', observed_at: date, data: { name: 'Cantera', coordinates: { x: 42, y: 80 } } });
    await call('save_entry', { kind: 'note', entry_id: 'ops-module-diplomat-v1', data: {
      title: 'Alianza',
      content: JSON.stringify({ config: { alliance: 'EJEMPLO' } }),
    } });

    const request = await save({ type: 'request_player', name: 'Jugador aliado de prueba' });
    assert.equal((await save({ type: 'request_player', name: 'Jugador aliado de prueba' })).record_id, request.record_id);
    assert.equal((await call('get_trade', { view: 'requests' })).requests[0].state, 'pending');
    await call('save_entry', {
      kind: 'note', entry_id: 'worldlord-jugador-poncio-prueba',
      data: { title: 'Jugador de prueba', content: JSON.stringify({
        type: 'worldlord_player', server: 's74-es', name: 'Jugador aliado de prueba', alliance: 'EJEMPLO', observedAt: date,
        cities: [{ name: 'Marmoria', x: 40, y: 80, gameCityId: '200' }, { name: 'Marmoria', x: 40, y: 81, gameCityId: '201' }],
      }) },
    });
    const directory = await call('get_trade', { view: 'directory', search: 'jugador aliado de prueba', allies_only: true });
    const [target] = directory.players;
    assert.equal(target.cities.length, 2);
    assert.equal(directory.complete, false);
    assert.equal(directory.allyCount, 1);
    assert.equal((await call('get_trade', { view: 'requests' })).requests[0].state, 'done');
    await assert.rejects(call('get_trade', { view: 'ledger' }, 'owner-b'), reject('not_found'));

    const planInput = {
      type: 'plan', intent_id: '34265d32-6288-4437-90b0-f8929ebd0ea6', channel: 'barter', player_key: target.key,
      partner_city_key: 'id:201', own_city_id: 'propia', outgoing: { wine: 1000 }, incoming: { crystal: 500 },
    };
    await assert.rejects(save({ ...planInput, partner_city_key: 'id:202' }), reject('invalid_input'));
    const plan = await save(planInput);
    assert.equal(plan.game_action_executed, false);
    assert.equal((await save(planInput)).record_id, plan.record_id);

    const outgoing = {
      type: 'receipt', channel: 'barter', player_key: target.key, plan_id: plan.record_id, direction: 'outgoing',
      cargo: { wine: 1000 }, state: 'in_transit', occurred_at: date, reference: 'Movimiento 5401', evidence: 'Flota en navegación',
    };
    const departure = await save(outgoing);
    let ledger = await call('get_trade', { player_key: target.key });
    assert.deepEqual(ledger.given, {});
    assert.equal(ledger.records.find((row) => row.type === 'trade_plan').state, 'in_transit');
    await assert.rejects(save({ ...outgoing, state: 'confirmed', expected_revision: departure.revision }), reject('invalid_input'));
    const delivered = {
      ...outgoing, state: 'confirmed', evidence: 'Movimiento 5401 en Noticias de la ciudad',
      reference: '5401', expected_revision: departure.revision,
    };
    assert.equal((await save(delivered)).record_id, departure.record_id);
    assert.equal((await save(delivered)).revision, 2);
    await assert.rejects(save({ ...delivered, cargo: { wine: 2000 } }), reject('revision_conflict'));
    ledger = await call('get_trade', { player_key: target.key });
    assert.deepEqual(ledger.given, { wine: 1000 });
    assert.deepEqual(ledger.received, {});
    assert.equal(ledger.records.find((row) => row.type === 'trade_plan').state, 'partial');

    await save({
      ...outgoing, direction: 'incoming', cargo: { crystal: 500 },
      reference: '5402', state: 'confirmed', evidence: 'Entrada observada en Noticias',
    });
    await save({
      type: 'receipt', channel: 'shop', player_key: target.key, direction: 'incoming', cargo: { marble: 200 },
      gold: 1000, occurred_at: date, reference: '5401', state: 'confirmed', evidence: 'Compra registrada por la tienda',
    });
    const shop = await call('get_trade', { player_key: target.key, channel: 'shop' });
    assert.deepEqual(shop.received, { marble: 200 });
    ledger = await call('get_trade', { player_key: target.key, channel: 'barter', limit: 1 });
    assert.deepEqual(ledger.received, { crystal: 500 });
    assert.equal(ledger.nextOffset, 1);
    assert.equal(ledger.openPlans, 0);
    assert.equal((await call('get_trade', { player_key: target.key })).records.find((row) => row.type === 'trade_plan').state, 'completed');
    assert.equal((await call('get_account', {})).records.some((row) => row.record_id === plan.record_id), false);
    await assert.rejects(call('save_entry', {
      kind: 'trade', entry_id: departure.record_id, expected_revision: 2, data: { status: 'pending' },
    }), reject('invalid_input'));
  } finally { db.close(); }
});

test('El historial reconoce un movimiento externo sin clasificar y excluye traslados propios', async () => {
  const db = database();
  const call = (name, args) => runTool(name, { account_id: 'atlas-test', ...args }, 'owner-a', db);
  try {
    await call('save_account', { data: { alias: 'Propietario', server_settings: { server_code: 's74-es' } } });
    for (const id of ['a', 'b']) await call('save_city', { city_id: id, observed_at: date, data: { name: id } });
    async function movement(id, destination) {
      await call('save_entry', { kind: 'trade', entry_id: 'transporte-' + id, data: {
        title: 'Traslado observado', status: 'done',
        content: JSON.stringify({
          game_transport_id: id, origin: { city_id: 'a', owner: 'Propietario' }, destination,
          cargo: { wood: 2000 }, arrival_observed_at: date, delivery_evidence: 'Noticias verificadas',
        }),
      } });
    }
    await movement('301', { city_id: 'b', owner: 'Propietario', name: 'Marmoria', coordinates: '20:33' });
    await movement('302', { city_id: 'externa', owner: 'Thoma', name: 'Marmoria', coordinates: '21:27' });
    const history = await call('get_trade', { view: 'ledger' });
    assert.equal(history.records.length, 1);
    assert.equal(history.records[0].type, 'unclassified');
    assert.equal(history.records[0].partner.name, 'Thoma');
    assert.deepEqual(history.given, {});
    assert.deepEqual((await call('get_trade', { channel: 'barter' })).records, []);
  } finally { db.close(); }
});
