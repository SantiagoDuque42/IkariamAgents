import test from 'node:test';
import assert from 'node:assert/strict';
import {compactSchema} from '../lib/icariam/discovery-schema.mjs';
import {toolDefinitions} from '../lib/icariam/engine.mjs';
import {createWorldMapCatalog} from '../lib/icariam/atlas-map.mjs';

test('discovery keeps each JSON Schema self-contained and preserves nested unions',()=>{
  const cost={type:'number',minimum:0,maximum:999999999};
  const bag={type:'object',properties:{wood:cost,wine:cost,marble:cost,crystal:cost,sulfur:cost},additionalProperties:false};
  const root={type:'object',properties:{origin:bag,destination:bag,choice:{oneOf:[bag,cost]}}};
  const compact=compactSchema(root);
  function expand(value,defs) {
    if (!value || typeof value!=='object') return value;
    if (Array.isArray(value)) return value.map(item=>expand(item,defs));
    if (value.$ref) {
      assert.match(value.$ref,/^#\/\$defs\//);
      const target=defs[value.$ref.slice('#/$defs/'.length)];
      assert.ok(target);
      return expand(target,defs);
    }
    return Object.fromEntries(Object.entries(value).filter(([k])=>k!=='$defs').map(([k,v])=>[k,expand(v,defs)]));
  }
  assert.deepEqual(expand(compact,compact.$defs),root);
  for (const tool of toolDefinitions) expand(tool.inputSchema,tool.inputSchema.$defs);
});

test('each map reports its own origin, world and observation coverage',()=>{
  const snapshot=(server,world)=>({server,world,community:'Demo',source:'Fixture',islands:[],observedAt:'2026-01-01T00:00:00Z'});
  const maps=createWorldMapCatalog([snapshot('demo-a','A'),snapshot('demo-b','B')]);
  assert.equal(maps.get('demo-b').search({}).world,'B');
  assert.equal(maps.has('missing'),false);
  assert.throws(()=>createWorldMapCatalog([snapshot('demo-a','A'),snapshot('demo-a','B')]));
});
