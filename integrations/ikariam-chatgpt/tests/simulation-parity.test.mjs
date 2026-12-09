import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { calculate, validateInput } from '../lib/icariam/engine.mjs';
import { project, compare, researchRoute } from '../plugin-src/skills/operativo-simulador/scripts/stock.mjs';
import { constructionPlan, effectiveCost } from '../plugin-src/skills/operativo-simulador/scripts/stock-planning.mjs';
import { mirror } from '../plugin-src/skills/operativo-simulador/scripts/empire.mjs';
import { inspeccionarPuertos } from '../plugin-src/skills/operativo-shipper/scripts/shipper-envios.mjs';

const scope = {account_id:'fixture', world:'s1-es'};
const t0 = '2026-01-01T00:00:00Z', t1 = '2026-01-01T01:00:00Z', t2 = '2026-01-01T02:00:00Z';
const projection = {...scope,snapshot_id:'cut',as_of:t2,series:[
  {key:'wood',unit:'wood',observed_at:t0,stock:95,net_per_hour:10,maximum:100}
],events:[{id:'debit',key:'wood',at:t1,delta:-110}]};
function legacy(command, operation, input) {
  const script = fileURLToPath(new URL('../plugin-src/skills/operativo-simulador/scripts/'+command+'.py',import.meta.url));
  const child = spawnSync('python3',[script,operation,'-'],{input:JSON.stringify(input),encoding:'utf8'});
  assert.equal(child.status,0,child.stderr);
  return JSON.parse(child.stdout);
}

test('la proyección MCP, el modelo y ambas interfaces heredadas comparten el mismo saldo y los mismos hitos', () => {
  const result = project(projection);
  const [stock] = result.series;
  assert.equal(stock.stock,10);
  assert.equal(stock.first_empty_at,t1);
  assert.equal(stock.first_full_at,'2026-01-01T00:30:00Z');
  assert.equal(stock.lost_to_capacity,5);
  assert.equal(stock.unmet_delta,10);
  assert.deepEqual(stock.applied_event_ids,['debit']);
  assert.deepEqual(stock.issues,['event_exceeds_projected_stock']);
  const toolInput = validateInput('calculate',{operation:'series_projection',...projection});
  assert.deepEqual(calculate(toolInput),result);
  assert.deepEqual(legacy('simulator','project',projection),result);
  const compareInput = {...scope,projection:result,observations:[{key:'wood',unit:'wood',observed_at:t2,stock:14}]};
  assert.deepEqual(legacy('simulator','compare',compareInput),compare(compareInput));
  assert.equal(compare(compareInput).observations[0].absolute_error,4);
});

test('la ancla subsume sus eventos, los IDs duplicados son idempotentes y un flujo desconocido no inventa existencias', () => {
  const onAnchor={...projection.events[0],at:t0,id:'already-in-stock'}, event=projection.events[0];
  const p={...projection,events:[onAnchor,event,event]};
  assert.deepEqual(project(p),project(projection));
  assert.throws(()=>project({...p,events:[event,{...event,delta:0}]}),/duplicate/);
  const unknown=project({...p,series:[{...p.series[0],net_per_hour:null}]}).series[0];
  assert.equal(unknown.stock,null);
  assert.deepEqual(unknown.issues,['unknown_net_rate']);
  assert.throws(()=>project({...p,as_of:'2026-02-31T00:00:00Z'}));
});

test('el espejo y la cola conservan la precisión del microsegundo y no reutilizan una entrega en el mismo instante', () => {
  const fields = [['stocks.wood',15],['net_per_hour.wood',0],['capacity.wood',100],['buildings.carpinteria',2],['protected.wood',3]].map(([path,value])=>({
    entity:'city:test', path, value, quality:'observed', observed_at:t0, source_id:'capture',
  }));
  const base={...scope,snapshot_id:'cut',fields,as_of:t0,uncertainty:{events:[]}};
  const sample=mirror(base);
  assert.equal(sample.stock_ranges['city:test:wood'].minimum,15);
  assert.deepEqual(legacy('empire','mirror',base),JSON.parse(JSON.stringify(sample)));
  const job={id:'warehouse-job',status:'waiting',target_level:2,building:'deposito',source_ref:'capture',duration_seconds:60,
    quotes:{wood:[{reducer_level:2,amount:10,source_ref:'observed'}]}};
  const plan={projection:base,queues:[{city_id:'test',jobs:[job,{...job,id:'second'}]}]};
  const result=constructionPlan(plan,mirror), steps=result.queues[0].steps;
  assert.equal(steps[0].starts_at,'2026-01-01T00:00:00.000001Z');
  assert.equal(steps[0].status,'covered');
  assert.equal(steps[1].materials.wood.missing_for_start,5);
  assert.deepEqual(legacy('empire','construction-plan',plan),JSON.parse(JSON.stringify(result)));
});

test('las cotizaciones observadas prevalecen sobre descuentos y el catálogo identifica sus importes como referencia', () => {
  const req={quotes:[],levels:{carpinteria:0},material:'wood',
    model:{base_amount:25,validated:true,other_discount_pct:10,discount_per_level_pct:1,
      local_discount_cap_pct:50,rounding:'nearest',source_ref:'measured'}};
  assert.equal(effectiveCost(req).maximum,23);
  assert.equal(effectiveCost({...req,quotes:[{amount:21,source_ref:'manual',reducer_level:0}]}).maximum,21);
  const lookup = (building,level) => calculate(validateInput('calculate',{operation:'building_base_cost',building,target_level:level}));
  assert.deepEqual(lookup('warehouse',4),lookup('deposito',4));
  assert.deepEqual(lookup('academia',5).cost,{wood:136,wine:0,marble:0,crystal:224,sulfur:0});
  assert.equal(lookup('almacen',1).quality,'reference');
  assert.throws(()=>lookup('unknown-building',1),/referencia/);
});

test('un objetivo de investigación por encima del tope requiere un cambio observable antes de una ETA', () => {
  const request={task:{objetivos:['r'],pasos:[{id:'r',nombre:'R',puntos:20}]},
    at:t0,points:{key:'points',unit:'research',observed_at:t0,stock:0,net_per_hour:10,maximum:10},events:[]};
  assert.equal(researchRoute(request).steps[0].affordable_at,null);
  assert.equal(researchRoute({...request,events:[{id:'unlock',key:'points',at:t1,maximum:20}]}).steps[0].affordable_at,t2);
});

test('SHIPPER exige identidad y mundo de cuenta antes de abrir un puerto', async () => {
  await assert.rejects(inspeccionarPuertos({},{}),/jugador verificado/);
  const tab={url:async()=>'https://s1-es.ikariam.gameforge.com/'};
  await assert.rejects(inspeccionarPuertos(tab,{jugador:'test',mundo:'s2-es'}),/sesión del mundo/);
  tab.playwright={evaluate:async()=>({jugador:'otra cuenta',ciudades:[{}]})};
  await assert.rejects(inspeccionarPuertos(tab,{jugador:'test',mundo:'s1-es'}),/identificado/);
});
