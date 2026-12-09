import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { adaptObservations, persistObservationPage } from '../lib/icariam/import-observations.mjs';
import { validateInput } from '../lib/icariam/engine.mjs';

const date = '2026-01-03T08:00:00Z';
const account = {alias:'Jugador',server_settings:{server_code:'s1-es'}};
const envelope = {schema:'mayor.snapshot.v1',producedAt:date,producer:'mayor@0.3.1',server:'s1-es',player:null};
const city = {id:'123',name:'Ciudad',coords:'35:80',islandId:'6',capital:true,lux:'glass',
  b:{townHall:8,warehouse:[5,6],port:[4],shipyard:[3],dump:2},freeSlots:1,freeCitizens:10,population:40,
  stock:{wood:100,wine:30,marble:20,glass:10,sulfur:0},capacity:120,wineSpendings:12,prodPerHour:{wood:8,lux:7}};
const mayor = (...cities) => ({...envelope,payload:{gold:300,islands:{},cities}});
const report = {id:'88',date:'2026-01-01T10:00:00+01:00',mission:'garrison',target:{cityId:'99',city:'Destino'},units:{slinger:4}};
const spy = reports => ({...envelope,schema:'spymaster.reports.v1',producer:'spymaster@0.1.0',player:'Jugador',
  payload:{reports,targets:{'99':{wall:0,warehouseLevels:[3],inactive:false}}}});

test('Mayor v1 yields valid city observations with numbered buildings, stocks, rates and case-sensitive names',async() => {
  const [observation] = await adaptObservations(mayor(city),account);
  assert.equal(observation.record_id,city.id);
  const data = observation.data;
  assert.deepEqual(data.buildings,{intendencia:8,deposito_1:5,deposito_2:6,puerto_comercial_1:4,astillero_guerra:3,almacen:2});
  assert.deepEqual(data.net_per_hour,{wood:8,crystal:7,wine:-12});
  assert.deepEqual(data.stocks,{wood:100,wine:30,marble:20,crystal:10,sulfur:0});
  assert.equal(data.capacity.sulfur,120);
  assert.equal(data.island_resource,'crystal');
  assert.deepEqual(data.coordinates,{x:35,y:80});
  validateInput('save_city',{account_id:'demo',city_id:observation.record_id,data,observed_at:date});
  const [wine] = await adaptObservations(mayor({...city,lux:'wine'}),account);
  assert.equal(wine.data.net_per_hour.wine,-5);
  const [noLux] = await adaptObservations(mayor({...city,lux:null}),account);
  assert.deepEqual(noLux.data.net_per_hour,{wood:8});
});
test('Spymaster imports observations under report IDs, keeps event date and capture distinct, supports ID-less reports', async() => {
  const [row] = await adaptObservations(spy([report,report]),account);
  const facts = JSON.parse(row.data.content);
  assert.equal(facts.date,report.date); assert.equal(facts.target_facts.wall,0); assert.equal(facts.units.slinger,4);
  assert.equal(row.data.observed_at,date); assert.match(row.record_id,/^spy-[a-f0-9]{40}$/);
  validateInput('save_entry',{account_id:'demo',entry_id:row.record_id,kind:'report',data:row.data});
  const anonymous = {...report,id:null,resources:{glass:30,wine:40}};
  const ordered = {...anonymous,resources:{wine:40,glass:30}};
  const anonRows = await adaptObservations(spy([anonymous,ordered]),account);
  assert.equal(anonRows.length,1); assert.equal(JSON.parse(anonRows[0].data.content).resources.crystal,30);
  await assert.rejects(adaptObservations(spy([report,{...report,units:{slinger:5}}]),account),/mismo identificador/);
});
test('wrong account scope, malformed or impossible snapshots are rejected before writes',async()=>{
  await assert.rejects(adaptObservations({...mayor(city),server:'s2-es'},account),/servidor/);
  await assert.rejects(adaptObservations({...mayor(city),player:'Otro'},account),/jugador/);
  await assert.rejects(adaptObservations(mayor({...city,stock:{wood:10}}),account));
  await assert.rejects(adaptObservations(mayor({...city,capacity:4}),account),/capacidad/);
  await assert.rejects(adaptObservations(mayor({...city,coords:'2000:32'}),account));
});
test('page survives interruption and replays without another write or revision',async()=>{
  const rows = await adaptObservations(mayor(city,{...city,id:'456',name:'Puerto'}),account);
  const stored = new Map(), writes = [];
  const read = row => stored.get(row.record_id);
  const save = async(name,raw) => {
    validateInput(name,raw); assert.equal(raw.expected_revision,0);
    if (raw.city_id === '456' && writes.length === 1) { writes.push('conflict'); throw Object.assign(new Error(),{code:'revision_conflict'}); }
    writes.push(raw.city_id);
    stored.set(raw.city_id,{record_id:raw.city_id,revision:1,data:{...raw.data,observed_at:raw.observed_at}});
    return {revision:1};
  };
  const input = {account_id:'demo',limit:2};
  const partial = await persistObservationPage(rows,input,read,save);
  assert.equal(partial.next_offset,1); assert.equal(partial.complete,false); assert.equal(partial.results[0].status,'saved');
  const complete = await persistObservationPage(rows,input,read,save);
  assert.deepEqual(complete.results.map(r=>r.status),['unchanged','saved']); assert.equal(complete.complete,true);
  assert.equal((await persistObservationPage(rows,{...input,limit:1},read,save)).next_offset,1);
  assert.deepEqual(writes,['123','conflict','456']);
});
