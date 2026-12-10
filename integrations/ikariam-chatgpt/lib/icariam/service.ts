import knowledge from '../../data/knowledge.json';
import release from '../../data/ik-release.json';
import atlasSnapshot from '../../data/atlas-map.json';
import combatUnits from '../../data/combat-units.json';
import combatExamples from '../../data/combat-examples.json';
import combatReview from '../../data/combat-catalog-review.json';
import {createAtlasMap} from './atlas-map.mjs';
import {simulateCombat} from './combat.mjs';
import { evaluateBarbarianCampaign } from './barbarian-campaign.mjs';
import type { CampaignObservation } from './barbarian-campaign.mjs';
import { configRecordId, contentFields, fields, findBarbarianCampaignRecord, getPlanningRecord, readBarbarianCampaign } from './planning';
import { operationalPlan } from './operational-planning';
import { readDiplomacyResources } from './diplomacy-resources';
import {auditRecords,calculate,containsSecret,mergeData,searchKnowledge,toolDefinitions,validateInput} from './engine.mjs';
import type { Account, City, JournalEntry, LedgerRecord } from './dashboard-types';
import { ToolError } from './tool-error';
import { outstandingTradeOutgoing, readTrade, saveTrade } from './trade-store';
export {toolDefinitions};
export {ToolError};
type Row={owner_id:string;account_id:string;kind:string;record_id:string;data:string;revision:number;updated_at:string};
const kb=knowledge;
const atlasMap=createAtlasMap(atlasSnapshot);
const pack=(r:Row)=>({account_id:r.account_id,kind:r.kind,record_id:r.record_id,data:JSON.parse(r.data),revision:r.revision,updated_at:r.updated_at});
const selection='SELECT * FROM icariam_records WHERE owner_id = ? AND account_id = ?';
const accountLedger = selection + " AND NOT (kind='trade' AND record_id GLOB 'comercio-*')"
 + " AND NOT (kind='note' AND record_id GLOB 'worldlord-jugador-*')"
 + " AND NOT (kind='report' AND record_id GLOB 'diplomat-recursos-hoja-*')";

type LedgerCursor = { updated_at: string; kind: string; record_id: string };
const active = "COALESCE(json_extract(data, '$.status'), '') IN ('proposed','pending','in_progress')";
const controlNotes = "record_id IN ('ops-config-v1','ops-state-v1','planning-board-v1',"
 + "'ops-planificacion-evidencia-v1','ops-sim-investment-v1','ops-sim-recurring-actions-v1','inventario-excel','ops-diplomat-tienda-v1',"
 + "'ops-sim-expeditions-v1','ops-sim-observation-requests-v1','ops-alliance-drive-catalog-v1')"
 + " OR record_id GLOB 'ops-module-*-v1'";
const hot = "((kind='account' AND record_id=account_id) OR kind='city'"
 + " OR (kind='note' AND (" + controlNotes + "))"
 + " OR (kind='army' AND record_id='general-inventario-tropas-v1')"
 + " OR (kind='fleet' AND record_id='general-inventario-barcos-v1')"
 + " OR (kind IN ('task','plan','research','army','fleet','report','trade') AND (" + active + "))"
 + " OR (kind='report' AND (record_id GLOB 'isla-*' OR record_id GLOB 'general-barbaros-isla-*'"
 + " OR ((record_id GLOB 'transporte-*' OR record_id GLOB 'ops-receipt-*' OR record_id GLOB 'ops-cycle-*')"
 + " AND updated_at >= ?))))";
/** Revisions kept per record in icariam_history; matches the get_history maximum. */
export const HISTORY_KEEP = 50;
const hotSince = () => new Date(Date.now() - 7 * 86400000).toISOString();
const keyOf = (row: Row) => row.kind + ':' + row.record_id;
/** Operational read without per-field observation dates; the record keeps its own observed_at. */
const summaryRecord = (record: ReturnType<typeof pack>) => {
 const { _field_observed_at, ...data } = record.data ?? {};
 return { ...record, data };
};

async function readOperationalRows(accountId: string, owner: string, db: D1Database, since: string) {
 const result: Row[] = [];
 let last: Row | undefined;
 do {
  const page: Row[] = (await db.prepare(accountLedger + " AND " + hot
   + " AND (kind, record_id) > (?, ?) ORDER BY kind, record_id LIMIT 100")
   .bind(owner, accountId, since, last?.kind ?? '', last?.record_id ?? '').all<Row>()).results;
  result.push(...page);
  last = page.length === 100 ? page.at(-1) : undefined;
 } while (last);
 const all = new Map(result.map(row => [keyOf(row), row]));
 const refs = new Set<string>();
 const baseControl = ['note:ops-config-v1', 'note:ops-state-v1'];
 const config = contentFields(all.get(baseControl[0]) ? pack(all.get(baseControl[0])!).data.content : undefined);
 const preferences = fields(config.account_preferences);
 const forecastId = fields(preferences.turn_closing).forecast_record_id;
 if (typeof forecastId === 'string') refs.add('note:' + forecastId);
 const investmentPlan = fields(preferences.investment_planning);
 if (investmentPlan.enabled === true && typeof investmentPlan.plan_id === 'string') refs.add('plan:' + investmentPlan.plan_id);
 for (const id of ['ops-planificacion-evidencia-v1', 'ops-sim-investment-v1']) {
  const row = all.get('note:' + id);
  if (!row) continue;
  const handoff = contentFields(pack(row).data.content);
  for (const reference of Object.keys(fields(handoff.revisions))) refs.add(reference);
  if (typeof handoff.projection_id === 'string') refs.add('report:' + handoff.projection_id);
 }
 const requested = [...refs].filter(key => /^[a-z]+:[a-z0-9][a-z0-9_-]{0,63}$/.test(key) && !all.has(key));
 // Named inputs must not disappear merely because their evidence is older than the history window.
 for (let i = 0; i < requested.length; i += 40) {
  const pairs = requested.slice(i, i + 40).map(key => key.split(':'));
  const query = selection + " AND (kind, record_id) IN (" + pairs.map(() => "(?, ?)").join(",") + ")";
  const rows = (await db.prepare(query).bind(owner, accountId, ...pairs.flat()).all<Row>()).results;
  for (const row of rows) all.set(keyOf(row), row);
 }
 const missing = (baseControl.some(key => all.has(key)) ? baseControl : [])
  .concat(requested).filter(key => !all.has(key));
 return { rows: [...all.values()], missing: [...new Set(missing)] };
}

async function readHistoryPage(accountId: string, owner: string, db: D1Database,
 since: string, limit: number, cursor?: LedgerCursor) {
 const older = cursor ? " AND (updated_at < ? OR (updated_at = ? AND (kind, record_id) > (?, ?)))" : "";
 const rows = (await db.prepare(accountLedger + " AND NOT " + hot + older
  + " ORDER BY updated_at DESC, kind, record_id LIMIT ?")
  .bind(owner, accountId, since, ...(cursor ? [cursor.updated_at, cursor.updated_at, cursor.kind, cursor.record_id] : []), limit + 1)
  .all<Row>()).results;
 const page = rows.slice(0, limit);
 const last = page.at(-1);
 return { rows: page, next: rows.length > limit && last
  ? { updated_at: last.updated_at, kind: last.kind, record_id: last.record_id }
  : null };
}

export async function readDashboardLedger(accountId: string, userId: string, db?: D1Database,
 options: { limit?: number; cursor?: LedgerCursor; history?: boolean; account?: Row } = {}) {
 if (!db) throw new ToolError('storage_unavailable', 'El registro persistente no está disponible.');
 const account = options.account ?? await db.prepare(selection + " AND kind='account' AND record_id=?").bind(userId, accountId, accountId).first<Row>();
 if (!account) throw new ToolError('not_found', 'La cuenta no está registrada para el usuario actual.');
 const since = hotSince();
 const [core, history] = await Promise.all([
  options.cursor ? { rows: [], missing: [] } : readOperationalRows(accountId, userId, db, since),
  options.history === false ? { rows: [], next: null } : readHistoryPage(accountId, userId, db, since, options.limit ?? 60, options.cursor),
 ]);
 const unique = new Map([...history.rows, ...core.rows].map(row => [keyOf(row), row]));
 if (!options.cursor) unique.set(keyOf(account), account);
 const coverage = {
  operationalComplete: options.cursor ? null : core.missing.length === 0,
  missing: core.missing,
  historyLimited: Boolean(history.next),
  historyReturned: history.rows.length,
  historyIncluded: options.history !== false,
 };
 return {
  records: [...unique.values()].sort((a,b) => a.kind.localeCompare(b.kind) || b.updated_at.localeCompare(a.updated_at) || a.record_id.localeCompare(b.record_id)).map(pack),
  limited: Boolean(history.next), coverage, next_cursor: history.next,
 };
}

export function runTool(name:string,raw:unknown,userId:string|null,db?:D1Database){
 return executeTool(name,raw,userId,db);
}
async function executeTool(name:string,raw:unknown,userId:string|null,db?:D1Database,managedTrade=false):Promise<unknown>{
 let a:any;try{a=validateInput(name,raw);}catch(e:any){throw new ToolError('invalid_input',e?.issues?.map((x:any)=>x.path.join('.')+': '+x.message).join('; ')??e.message);}
 if(name==='icariam_status')return {name:'Ikariam',version:release.service_release,knowledge_version:kb.version,skill_release_target:release.skill_release_target,shared_digest:release.shared_digest,knowledge_reviewed_at:kb.reviewed_at,module_count:kb.modules.length,source_count:kb.sources.length,connection:'Sin conexión a Gameforge. Registro y cálculo con datos aportados.',authenticated:!!userId,storage_ready:!!db,coverage_note:kb.coverage_note,...(userId?{atlas_map:atlasMap.metadata}:{})};
 if(name==='search_knowledge')return {matches:searchKnowledge(kb,a.query,a.limit??6),coverage_note:kb.coverage_note,reviewed_at:kb.reviewed_at};
 if(name==='read_knowledge'){const module=kb.modules.find(m=>m.id===a.module_id);if(!module)throw new ToolError('not_found','Módulo desconocido. Usa search_knowledge.');return {...module,sources:kb.sources.filter(s=>module.source_ids.includes(s.id)),coverage_note:kb.coverage_note};}
 if(name==='calculate')return calculate(a);
 if(name==='combat_catalog'){
  const mode=a.mode as 'land'|'naval'|undefined;
  return {units:mode?{[mode]:combatUnits[mode]}:combatUnits,examples:combatExamples.filter(e=>!mode||e.mode===mode),reviewed_at:combatReview.reviewed_at,review:combatReview};
 }
 if(name==='simulate_battle'){
  const units=combatUnits[a.mode as 'land'|'naval'];
  const known=new Set(units.map(unit=>unit.id));
  for(const side of [...a.sides,...(a.reinforcements??[])])for(const id of [...Object.keys(side.army),...Object.keys(side.upgrades??{})]){
   if(!known.has(id))throw new ToolError('unknown_unit','Unidad fuera del catálogo de esta modalidad: '+id+'.');
  }
  try{return simulateCombat({...a,units});}
  catch(error){throw new ToolError('invalid_input',error instanceof Error?error.message:'No se puede simular este escenario.');}
 }
 if(!userId)throw new ToolError('unauthenticated','Se necesita la identidad de ChatGPT para acceder a registros.');
 if(name==='search_atlas_map'&&!a.account_id)return atlasMap.search(a);
 if(!db)throw new ToolError('storage_unavailable','El registro persistente no está disponible.');
 const owner=userId;
 if(name==='list_accounts'){const r=await db.prepare("SELECT * FROM icariam_records WHERE owner_id = ? AND kind = 'account' ORDER BY updated_at DESC LIMIT 100").bind(owner).all<Row>();return {accounts:r.results.map(pack)};}
 const account=await db.prepare(selection+" AND kind = 'account' AND record_id = ?").bind(owner,a.account_id,a.account_id).first<Row>();
 if(name!=='save_account'&&!account)throw new ToolError('not_found','La cuenta no está registrada para el usuario actual.');
 if(name==='get_trade'||name==='save_trade'){
  const withTrade=name==='save_trade'||a.view!=='directory';
  const withResources=name==='get_trade'&&a.view==='resources';
  const resourceSources = withResources
   ? " OR (kind='note' AND record_id IN ('ops-module-mayor-v1','ops-alliance-drive-catalog-v1'))"
    + " OR (kind='report' AND (record_id GLOB 'transporte-*' OR record_id GLOB 'ops-mayor-noticias-*'"
    + " OR record_id GLOB 'ops-estado-intendente-*' OR record_id GLOB 'diplomat-recursos-hoja-*'))" : "";
  const query=selection+" AND (kind='city' OR (kind='note' AND (record_id='ops-module-diplomat-v1' OR record_id GLOB 'worldlord-jugador-*'))"
   +(withTrade?" OR kind='trade'":"")+resourceSources+")";
  const stored=(await db.prepare(query).bind(owner,a.account_id).all<Row>()).results.map(pack);
  const context={
   account:pack(account!) as LedgerRecord<Account>,
   cities:stored.filter(record=>record.kind==='city') as LedgerRecord<City>[],
   entries:stored.filter(record=>record.kind!=='city') as LedgerRecord<JournalEntry>[],
  };
  if(name==='get_trade')return withResources?readDiplomacyResources(context,a):readTrade(context,a);
  return saveTrade(context,a.action,async(entryId,revision,data)=>await executeTool(
   'save_entry',{account_id:a.account_id,kind:'trade',entry_id:entryId,expected_revision:revision,data},owner,db,true,
  ) as LedgerRecord<JournalEntry>);
 }
 if(name==='search_atlas_map'){
  const profile=JSON.parse(account!.data);
  if(profile.server_settings?.server_code!=='s74-es')throw new ToolError('world_mismatch','El mapa corresponde a Atlas España (s74-es).');
  const r=await db.prepare(selection+" AND kind = 'city'").bind(owner,a.account_id).all<Row>();
  return atlasMap.search(a,r.results.map(row=>JSON.parse(row.data)),profile.player_name??profile.alias);
 }
 if (name === 'evaluate_barbarian_campaign') {
  const rows = await db.prepare(selection + " AND (kind = 'city' OR kind = 'plan')").bind(owner, a.account_id).all<Row>();
  const entries = rows.results.filter(row => row.kind === 'plan').map(pack) as LedgerRecord<JournalEntry>[];
  const cities = rows.results.filter(row => row.kind === 'city').map(pack) as LedgerRecord<City>[];
  const record = findBarbarianCampaignRecord(entries, a.island_key);
  const campaign = readBarbarianCampaign(record, a.island_key);
  if (!record || !campaign || campaign.status !== 'active') throw new ToolError('not_found', 'Activa primero el plan de esa isla.');
  const cityCoordinates = (id: string) => {
   const point = cities.find(city => city.record_id === id)?.data.coordinates;
   return point && `${point.x}:${point.y}`;
  };
  if (cityCoordinates(campaign.baseCityId) !== a.island_key) throw new ToolError('invalid_input', 'La base no corresponde a la isla de la campaña.');
  const observation = a.observation as CampaignObservation;
  if (campaign.observedAt && Date.parse(observation.observed_at) < Date.parse(campaign.observedAt)) {
   throw new ToolError('stale_observation', 'Usa una lectura del pueblo igual o posterior a la última registrada.');
  }
  const donors = observation.donors ?? [];
  if (new Set(donors.map(donor => donor.city_id)).size !== donors.length
      || donors.some(donor => !cityCoordinates(donor.city_id) || donor.city_id === campaign.baseCityId)) {
   throw new ToolError('invalid_input', 'Indica ciudades de origen propias, distintas y diferentes de la base.');
  }
  let evaluated;
  try {
   evaluated = evaluateBarbarianCampaign(campaign, { ...observation, donors: donors.map(donor => ({
    ...donor, sameIsland: cityCoordinates(donor.city_id) === a.island_key,
   })) });
  } catch (error) {
   throw new ToolError('invalid_input', error instanceof Error ? error.message : 'La observación no se puede evaluar.');
  }
  if (JSON.stringify(evaluated) === JSON.stringify(campaign)) {
   return { campaign, revision: record.revision, game_action_executed: false };
  }
  const saved = await runTool('save_entry', {
   account_id: a.account_id, entry_id: record.record_id, kind: 'plan', expected_revision: record.revision,
   data: { status: evaluated.status === 'done' ? 'done' : 'in_progress',
    content: JSON.stringify({ ...contentFields(record.data.content), status: evaluated.status, barbarian_campaign: evaluated }),
   },
  }, userId, db) as { revision: number };
  return { campaign: evaluated, revision: saved.revision, game_action_executed: false };
 }
 if(name==='get_account'){
  if (a.record) {
   const row = await db.prepare(selection + " AND kind=? AND record_id=?")
    .bind(owner, a.account_id, a.record.kind, a.record.record_id).first<Row>();
   if (!row) throw new ToolError('not_found','El registro no existe en la cuenta actual.');
   return { records: [pack(row)], next_cursor: null, connection:'Datos aportados, no estado en vivo del juego.' };
  }
  if (a.view === 'summary') {
   const { records, coverage } = await readDashboardLedger(a.account_id, owner, db, { account: account!, history: false });
   return { records: records.map(summaryRecord), coverage, next_cursor: null, view: 'summary',
    connection:'Datos aportados, no estado en vivo del juego.' };
  }
  return { ...await readDashboardLedger(a.account_id, owner, db, { account: account!, cursor: a.cursor, limit: a.limit }),
   connection:'Datos aportados, no estado en vivo del juego.' };
 }
 if(name==='audit_account'){
  const cities = (await db.prepare(selection + " AND kind='city' ORDER BY record_id").bind(owner, a.account_id).all<Row>()).results;
  const records = [account!, ...cities].map(pack);
  return { ...auditRecords(records,a.horizon_hours??24), coverage: { account: true, cities: cities.length, historical_records_required: false } };
 }
 if (name === 'get_operational_plan') {
  const { records, coverage } = await readDashboardLedger(a.account_id, owner, db, { history: false, account: account! });
  const context = {
   account: pack(account!) as LedgerRecord<Account>,
   cities: records.filter(record => record.kind === 'city') as LedgerRecord<City>[],
   entries: records.filter(record => record.kind !== 'account' && record.kind !== 'city') as LedgerRecord<JournalEntry>[],
  };
  const config = contentFields(getPlanningRecord(context.entries, configRecordId)?.data.content);
  const preferences = fields(config.account_preferences);
  if (fields(preferences.premium_trader).enabled === true || fields(preferences.investment_planning).enabled === true) {
   const trades = await db.prepare(selection + " AND kind='trade' AND record_id GLOB 'comercio-*'").bind(owner, a.account_id).all<Row>();
   const tradeReserve = outstandingTradeOutgoing({ ...context, entries: trades.results.map(pack) });
   return { ...operationalPlan({ ...context, tradeReserve }, Date.now(), a.turn_open === true), coverage };
  }
  return { ...operationalPlan(context, Date.now(), a.turn_open === true), coverage };
 }
 if(name==='get_history'){const r=await db.prepare('SELECT revision,data,saved_at FROM icariam_history WHERE owner_id=? AND account_id=? AND kind=? AND record_id=? ORDER BY revision DESC LIMIT ?').bind(owner,a.account_id,a.kind,a.record_id,a.limit??20).all<{revision:number;data:string;saved_at:string}>();return {history:r.results.map(x=>({...x,data:JSON.parse(x.data)}))};}
 const kind=name==='save_account'?'account':name==='save_city'?'city':a.kind;
 const key=name==='save_account'?a.account_id:name==='save_city'?a.city_id:a.entry_id;
 if(kind==='trade'&&key.startsWith('comercio-')&&!managedTrade){
  throw new ToolError('invalid_input','Usa save_trade para actualizar los planes y movimientos de Comercio.');
 }
 const old=name==='save_account'?account:await db.prepare(selection+' AND kind=? AND record_id=?').bind(owner,a.account_id,kind,key).first<Row>();
 if(old&&a.expected_revision===undefined)throw new ToolError('revision_required','Lee el registro y aporta expected_revision para actualizarlo.');
 if((a.expected_revision??0)!==(old?.revision??0))throw new ToolError('revision_conflict','El registro ha cambiado. Vuelve a leerlo y concilia los datos.');
 const previous=old?JSON.parse(old.data):{};
 const patch={...a.data};
 if(containsSecret(patch))throw new ToolError('secret_rejected','La ficha no debe contener contraseñas, cookies ni tokens.');
 if(kind==='account'&&['treasury','gold_net_per_hour','research_points','research_per_hour','merchant_ships_available','merchant_capacity','freighters_available','freighter_capacity'].some(k=>k in patch)&&!patch.observed_at)throw new ToolError('observation_required','Incluye observed_at para los datos numéricos de la cuenta.');
 if(kind==='account'&&!old&&!patch.alias)throw new ToolError('required_field','Una cuenta nueva necesita alias.');
 if(kind==='city'&&!old&&!patch.name)throw new ToolError('required_field','Una ciudad nueva necesita nombre.');
 if(kind!=='account'&&kind!=='city'&&!old&&!patch.title)throw new ToolError('required_field','Un registro nuevo necesita título.');
 if(kind!=='account'&&kind!=='city'&&!old&&!patch.status)patch.status='proposed';
 const observedAt=kind==='city'?a.observed_at:patch.observed_at;
 const marks={...previous._field_observed_at};
 if(observedAt){const leaves=(obj:any,prefix=''):string[]=>Object.entries(obj).flatMap(([k,v])=>k==='observed_at'?[]:v&&typeof v==='object'&&!Array.isArray(v)?leaves(v,prefix+k+'.'):[prefix+k]);
 for(const field of leaves(patch)){if(marks[field]&&Date.parse(observedAt)<Date.parse(marks[field]))throw new ToolError('stale_observation','No se puede sustituir un dato con una observación más antigua. Guarda el dato histórico como informe.');marks[field]=observedAt;}
 patch.observed_at=observedAt;patch._field_observed_at=marks;}
 const data=mergeData(previous,patch);
 if(kind==='city')for(const res of ['wood','wine','marble','crystal','sulfur'])if(data.stocks?.[res]!==undefined&&data.capacity?.[res]!==undefined&&data.stocks[res]>data.capacity[res])throw new ToolError('inconsistent_data','El inventario de '+res+' supera la capacidad registrada. Revisa ambos datos.');
 const json=JSON.stringify(data);if(json.length>40000)throw new ToolError('too_large','Registro demasiado grande.');
 const now=new Date().toISOString(),revision=(old?.revision??0)+1,historyId=crypto.randomUUID();
 let mutation:D1PreparedStatement;
 if(old)mutation=db.prepare('UPDATE icariam_records SET data=?,revision=?,updated_at=? WHERE owner_id=? AND account_id=? AND kind=? AND record_id=? AND revision=?').bind(json,revision,now,owner,a.account_id,kind,key,old.revision);
 else mutation=db.prepare('INSERT INTO icariam_records (owner_id,account_id,kind,record_id,data,revision,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').bind(owner,a.account_id,kind,key,json,revision,now);
 // History insertion is conditional on this exact update, so concurrent stale writers create no false revision.
 const hist=db.prepare('INSERT INTO icariam_history (id,owner_id,account_id,kind,record_id,revision,data,saved_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM icariam_records WHERE owner_id=? AND account_id=? AND kind=? AND record_id=? AND revision=? AND updated_at=?) AND changes()=1').bind(historyId,owner,a.account_id,kind,key,revision,json,now,owner,a.account_id,kind,key,revision,now);
 // Keep the revisions get_history can return; the guard deletes only after this writer's own update.
 const prune=db.prepare('DELETE FROM icariam_history WHERE owner_id=? AND account_id=? AND kind=? AND record_id=? AND revision<=? AND EXISTS (SELECT 1 FROM icariam_records WHERE owner_id=? AND account_id=? AND kind=? AND record_id=? AND revision=? AND updated_at=?)').bind(owner,a.account_id,kind,key,revision-HISTORY_KEEP,owner,a.account_id,kind,key,revision,now);
 const result=await db.batch(revision>HISTORY_KEEP?[mutation,hist,prune]:[mutation,hist]);
 if(result[0].meta.changes!==1)throw new ToolError('revision_conflict','Otro cambio ha actualizado este registro. Vuelve a leer antes de guardar.');
 return {saved:true,account_id:a.account_id,kind,record_id:key,data,revision,updated_at:now,game_action_executed:false};
}
