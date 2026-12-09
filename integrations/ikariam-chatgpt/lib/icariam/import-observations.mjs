import { z } from 'zod';
import { ledgerBuildingIds } from './building-ids.mjs';

// Mirror the consumed fields of IkariamAgents' envelope, mayor.snapshot and spymaster.reports v1.
// Extensions in the bookmarklet (diagnostics, new island facts) are allowed and never written verbatim.
const id = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/);
const sourceKey = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/)
  .refine(value => !['constructor','prototype'].includes(value));
const amount = z.number().finite().min(0).max(1e15);
const level = z.number().int().min(1).max(10000);
const name = z.string().min(1).max(100);
const stamp = z.string().datetime({offset:true}).refine(value => Date.parse(value) <= Date.now() + 300000);
const nullableName = name.nullish();
const resourceIds = ['wood','wine','marble','glass','sulfur'];
const luxury = z.enum(['wine','marble','glass','sulfur']).nullable();
const resourceShape = z.object(Object.fromEntries(resourceIds.map(key => [key,amount])));
const coordinate = z.number().int().min(0).max(1000);
const shared = {producedAt:stamp, producer:z.string().regex(/^[a-z-]+@\d+\.\d+\.\d+$/),
  server:z.string().min(1).max(100), player:nullableName};
const mayor = z.object({...shared, schema:z.literal('mayor.snapshot.v1'), payload:z.object({
  cities:z.array(z.object({id, name, coords:z.string().regex(/^\d{1,4}:\d{1,4}$/), islandId:z.string(),
    capital:z.boolean(), lux:luxury, b:z.record(sourceKey,z.union([level,z.array(level).max(100)])),
    freeSlots:z.number().int().nonnegative(), freeCitizens:amount, population:amount, stock:resourceShape,
    capacity:amount, wineSpendings:amount, prodPerHour:z.object({wood:amount,lux:amount}),
  })).min(1), islands:z.record(z.unknown()), gold:z.number().finite(),
})});
const spymaster = z.object({...shared, schema:z.literal('spymaster.reports.v1'), payload:z.object({
  reports:z.array(z.object({id:nullableName, date:stamp.nullish(), dateText:z.string().max(120).nullish(),
    mission:z.enum(['warehouse','garrison','other']), target:z.object({city:name, cityId:nullableName,
      x:coordinate.nullish(), y:coordinate.nullish(), player:nullableName}), resources:resourceShape.partial().optional(),
    units:z.record(sourceKey,amount).optional(), text:z.string().max(8000).optional(), spiedBy:nullableName})),
  targets:z.record(z.object({islandId:nullableName,tradegood:luxury.optional(),warehouseLevels:z.array(level).optional(),
    warehouseTotal:amount.optional(),wall:amount.nullish(),alliance:nullableName,state:nullableName,
    townLevel:amount.nullish(),inactive:z.boolean().optional(),safe:amount.optional()})),
})});
const sourceEnvelope = z.discriminatedUnion('schema',[mayor,spymaster]);
// Keep tools/list small. Full source-contract validation happens once the tool is called.
export const importObservationsInput = z.object({account_id:id,envelope:z.record(z.unknown()),
  offset:z.number().int().min(0).optional(), limit:z.number().int().min(1).max(16).optional()}).strict();

function resourceKey(key) { return key === 'glass' ? 'crystal' : key; }
function stock(values) { return Object.fromEntries(Object.entries(values).map(([key,v]) => [resourceKey(key),v])); }

function mayorObservation(city,envelope) {
  const [x,y] = city.coords.split(':').map(n => coordinate.parse(Number(n)));
  const buildings = {};
  for (const [gameKey,value] of Object.entries(city.b)) {
    const key = Object.hasOwn(ledgerBuildingIds,gameKey) ? ledgerBuildingIds[gameKey] : gameKey;
    if (!Array.isArray(value)) { buildings[key] = value; continue; }
    value.forEach((v,i) => { buildings[gameKey === 'shipyard' && i === 0 ? key : `${key}_${i+1}`] = v; });
  }
  const net = {wood:city.prodPerHour.wood};
  if (city.lux !== null) {
    net[resourceKey(city.lux)] = city.prodPerHour.lux;
    net.wine = (net.wine ?? 0) - city.wineSpendings;
  }
  if (Object.values(city.stock).some(value => value > city.capacity)) throw new Error('El inventario supera la capacidad de la ciudad.');
  return {kind:'city', record_id:city.id, observed_at:envelope.producedAt, data:{name:city.name,coordinates:{x,y},
    capital:city.capital, ...(city.lux && {island_resource:resourceKey(city.lux)}), buildings,stocks:stock(city.stock),
    net_per_hour:net,capacity:stock(Object.fromEntries(resourceIds.map(key => [key,city.capacity]))),
    population:city.population, source:`${envelope.producer} (${envelope.server})`}};
}

// Stable across key order, report reordering and repeat exports of the same anonymous report.
function canonical(value) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonical);
  return Object.fromEntries(Object.keys(value).sort().map(key => [key,canonical(value[key])]));
}
async function spyObservation(report,envelope) {
  const key = report.id ? [envelope.server,report.id] : [envelope.server,canonical(report)];
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(key))));
  const recordId = 'spy-' + Array.from(hash.slice(0,20),b => b.toString(16).padStart(2,'0')).join('');
  const targetFacts = report.target.cityId && Object.hasOwn(envelope.payload.targets,report.target.cityId)
    ? envelope.payload.targets[report.target.cityId] : undefined;
  const observation = {...report, ...(report.resources && {resources:stock(report.resources)}),target_facts:targetFacts};
  const content = JSON.stringify(canonical(observation));
  if (content.length > 16000) throw new Error('El informe de espionaje supera el tamaño admitido.');
  return {kind:'report',record_id:recordId,observed_at:envelope.producedAt,data:{
    title:`SPY · ${report.mission} · ${report.target.city}`,status:'done',content,
    observed_at:envelope.producedAt,source:`${envelope.producer} (${envelope.server})`}};
}

export async function adaptObservations(raw,account) {
  const envelope = sourceEnvelope.parse(raw);
  if (!account.server_settings?.server_code || account.server_settings.server_code !== envelope.server) {
    throw new Error('El servidor de la captura debe coincidir con server_settings.server_code de la cuenta.');
  }
  const player = account.player_name || account.alias;
  if (envelope.player && (!player || player.normalize('NFC') !== envelope.player.normalize('NFC'))) {
    throw new Error('El jugador de la captura y el de la cuenta no coinciden.');
  }
  const projected = envelope.schema === 'mayor.snapshot.v1'
    ? envelope.payload.cities.map(city => mayorObservation(city,envelope))
    : await Promise.all(envelope.payload.reports.map(report => spyObservation(report,envelope)));
  const unique = new Map();
  for (const row of projected) {
    const sameKey = unique.get(row.record_id);
    if (sameKey && JSON.stringify(canonical(sameKey)) !== JSON.stringify(canonical(row))) throw new Error('Hay observaciones distintas para el mismo identificador en la captura.');
    unique.set(row.record_id,row);
  }
  return [...unique.values()];
}

function observedValuesMatch(previous,row) {
  function matches(patch,prior,base='') {
    return Object.entries(patch).every(([key,value]) => {
      if (key === 'observed_at') return true;
      if (value && typeof value === 'object') return matches(value,prior?.[key],base+key+'.');
      const mark = previous._field_observed_at?.[base+key] ?? previous.observed_at;
      return prior?.[key] === value && Date.parse(mark) >= Date.parse(row.observed_at);
    });
  }
  return matches(row.data,previous);
}

// Each row uses the same revision-guarded save and history transaction as a direct ledger edit.
// A conflict or crash can be retried from the first unapplied row, including a lost reply after commit.
export async function persistObservationPage(rows,{account_id,offset=0,limit=8},read,save) {
  if (offset > rows.length) throw new Error('El desplazamiento supera el número de observaciones.');
  const results = [];
  for (const [i,row] of rows.slice(offset,offset+limit).entries()) {
    try {
      const old = await read(row);
      if (old && observedValuesMatch(old.data,row)) {
        results.push({record_id:old.record_id,revision:old.revision,status:'unchanged'});
        continue;
      }
      const recordId = old?.record_id ?? row.record_id;
      const common = {account_id,expected_revision:old?.revision ?? 0,data:row.data};
      const saved = row.kind === 'city'
        ? await save('save_city',{...common,city_id:recordId,observed_at:row.observed_at})
        : await save('save_entry',{...common,entry_id:recordId,kind:row.kind});
      results.push({record_id:recordId,revision:saved.revision,status:'saved'});
    } catch (error) {
      // Preserve the successful prefix, including on an optimistic concurrency conflict.
      if (typeof error?.code !== 'string') throw error;
      return {total:rows.length,results,next_offset:offset+i,blocked:{code:error.code,record_id:row.record_id},complete:false};
    }
  }
  const next = offset + results.length;
  return {total:rows.length,results,next_offset:next < rows.length ? next : null,complete:next === rows.length};
}
