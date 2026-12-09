import knowledge from '../../data/knowledge.json';
import release from '../../data/ik-release.json';
import atlasSnapshot from '../../data/atlas-map.json';
import combatUnits from '../../data/combat-units.json';
import combatExamples from '../../data/combat-examples.json';
import combatReview from '../../data/combat-catalog-review.json';
import {createWorldMapCatalog} from './atlas-map.mjs';
import {accountPolicy,readPolicyContent,validatePolicyUpdate} from './account-policy.mjs';
import {runTurnTool,withTurnReservations} from './turn-service.mjs';
import {turnToolSchemas} from './turn-inputs.mjs';
import {importObservationPage} from './import-observations-store';
import {simulateCombat} from './combat.mjs';
import { evaluateBarbarianCampaign } from './barbarian-campaign.mjs';
import type { CampaignObservation } from './barbarian-campaign.mjs';
import { configRecordId, contentFields, fields, findBarbarianCampaignRecord, getPlanningRecord, readBarbarianCampaign } from './planning';
import { operationalPlan } from './operational-planning';
import { readDiplomacyResources } from './diplomacy-resources';
import {auditRecords,calculate,containsSecret,mergeData,searchKnowledge,toolDefinitions,validateInput} from './engine.mjs';
import type { Account, City, JournalEntry, LedgerRecord } from './dashboard-types';
import { ToolError } from './tool-error';
import { loadTradeContext } from './trade-context';
import { legacyRecordData, pack, rowColumns, selection, type Row } from './ledger-rows';
import { outstandingTradeOutgoing, readTrade, saveTrade } from './trade-store';
export {toolDefinitions};
export {ToolError};

const kb=knowledge;
const worldMaps = createWorldMapCatalog([atlasSnapshot]);
const atlasMap = worldMaps.get('s74-es')!;
function mapFor(server?: string) {
 const map = server ? worldMaps.get(server) : undefined;
 if (!map) throw new ToolError('map_unavailable', 'Sin cartografía para ese servidor. Disponibles: '+[...worldMaps.keys()].join(', ')+'.');
 return map;
}
const accountLedger = selection + " AND NOT (kind='trade' AND record_id GLOB 'comercio-*')"
 + " AND NOT (kind='note' AND record_id GLOB 'worldlord-jugador-*')"
 + " AND NOT (kind='report' AND record_id GLOB 'diplomat-recursos-hoja-*')";

type LedgerCursor = { updated_at: string; kind: string; record_id: string };
const active = "status IS NOT NULL AND status IN ('proposed','pending','in_progress')";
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
const hotSince = () => new Date(Date.now() - 7 * 86400000).toISOString();
const keyOf = (row: Row) => row.kind + ':' + row.record_id;

const MAX_OPERATIONAL_ROWS = 256;
const MAX_REFERENCED_ROWS = 64;

async function readOperationalRows(accountId: string, owner: string, db: D1Database, since: string) {
 const result = (await db.prepare(accountLedger + " AND " + hot
  + " ORDER BY kind, record_id LIMIT ?")
  .bind(owner, accountId, since, MAX_OPERATIONAL_ROWS + 1).all<Row>()).results;
 const truncated = result.length > MAX_OPERATIONAL_ROWS;
 const all = new Map(result.slice(0, MAX_OPERATIONAL_ROWS).map(row => [keyOf(row), row]));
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
 const bounded = requested.slice(0, MAX_REFERENCED_ROWS);
 for (let i = 0; i < bounded.length; i += 40) {
  const pairs = bounded.slice(i, i + 40).map(key => key.split(':'));
  const query = selection + " AND (kind, record_id) IN (" + pairs.map(() => "(?, ?)").join(",") + ")";
  const rows = (await db.prepare(query).bind(owner, accountId, ...pairs.flat()).all<Row>()).results;
  for (const row of rows) all.set(keyOf(row), row);
 }
 const missing = (baseControl.some(key => all.has(key)) ? baseControl : [])
  .concat(bounded).filter(key => !all.has(key));
 return { rows: [...all.values()], missing: [...new Set(missing)], truncated: truncated || requested.length > bounded.length };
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
  options.cursor ? { rows: [], missing: [], truncated: false } : readOperationalRows(accountId, userId, db, since),
  options.history === false ? { rows: [], next: null } : readHistoryPage(accountId, userId, db, since, options.limit ?? 60, options.cursor),
 ]);
 const unique = new Map([...history.rows, ...core.rows].map(row => [keyOf(row), row]));
 if (!options.cursor) unique.set(keyOf(account), account);
 const packed = [...unique.values()].sort((a,b) => a.kind.localeCompare(b.kind) || b.updated_at.localeCompare(a.updated_at) || a.record_id.localeCompare(b.record_id)).map(pack);
 const records: ReturnType<typeof pack>[] = options.cursor ? packed : await withTurnReservations(packed,userId,accountId,db);
 const missing = core.missing.filter(key => key !== 'note:ops-state-v1' || !records.some(row => row.kind==='note' && row.record_id==='ops-state-v1'));
 const coverage = {
  operationalComplete: options.cursor ? null : missing.length === 0 && !core.truncated,
  operationalLimited: core.truncated,
  missing,
  historyLimited: Boolean(history.next),
  historyReturned: history.rows.length,
  historyIncluded: options.history !== false,
 };
 return {
  records,
  limited: Boolean(history.next) || core.truncated, coverage, next_cursor: history.next,
 };
}

type Projection = { fields?: string[]; include_metadata?: boolean };
const summaryFields = new Set([
 'alias', 'world', 'player_name', 'treasury', 'merchant_ships_available',
 'name', 'coordinates', 'capital', 'island_resource', 'stocks',
 'title', 'status', 'observed_at', 'priority', 'due_at',
]);

function projectData(record: ReturnType<typeof pack>, projection: Projection, summary: boolean) {
 const selected = projection.fields ? new Set(projection.fields) : summary ? summaryFields : null;
 const data = Object.fromEntries(Object.entries(record.data)
  .filter(([key]) => key !== '_field_observed_at' && (!selected || selected.has(key))));
 if (projection.include_metadata && record.data._field_observed_at) {
  data._field_observed_at = Object.fromEntries(Object.entries(record.data._field_observed_at)
   .filter(([path]) => !selected || selected.has(path.split('.')[0])));
 }
 return { ...record, data };
}

async function readAccountSummary(owner: string, a: Projection & {
 account_id: string; kinds?: string[]; limit?: number; cursor?: LedgerCursor; include_history?: boolean;
}, db: D1Database) {
 const filters: string[] = [];
 const bindings: (string | number)[] = [owner, a.account_id];
 if (!a.include_history) {
  filters.push(hot);
  bindings.push(hotSince());
 }
 if (a.kinds) {
  filters.push('kind IN (' + a.kinds.map(() => '?').join(',') + ')');
  bindings.push(...a.kinds);
 }
 if (a.cursor) {
  filters.push('(updated_at < ? OR (updated_at = ? AND (kind, record_id) > (?, ?)))');
  bindings.push(a.cursor.updated_at, a.cursor.updated_at, a.cursor.kind, a.cursor.record_id);
 }
 const limit = a.limit ?? 30;
 const drop = ['content', 'notes', 'buildings', 'server_settings'].filter(key => !a.fields?.includes(key));
 if (!a.include_metadata) drop.push('_field_observed_at');
 const data = drop.length ? "json_remove(data," + drop.map(key => "'$." + key + "'").join(',') + ")" : 'data';
 const base = accountLedger.replace('SELECT '+rowColumns, 'SELECT account_id,kind,record_id,revision,updated_at,' + data + ' AS data');
 const rows = (await db.prepare(base + filters.map(filter => ' AND ' + filter).join('')
  + ' ORDER BY updated_at DESC, kind, record_id LIMIT ?').bind(...bindings, limit + 1).all<Row>()).results;
 const records = rows.slice(0, limit);
 const last = records.at(-1);
 return {
  view: 'summary',
  records: records.map(row => projectData(pack(row), a, true)),
  limited: rows.length > limit,
  next_cursor: rows.length > limit && last ? { view: 'summary', updated_at: last.updated_at, kind: last.kind, record_id: last.record_id } : null,
  coverage: { historyIncluded: a.include_history === true },
 };
}

const forwardStates: Record<string, readonly string[]> = {
 proposed: ['pending','in_progress','done','cancelled'],
 pending: ['in_progress','done','cancelled'],
 in_progress: ['pending','done','cancelled'],
 done: [], cancelled: [],
};
function allowsLedgerTransition(kind: string, key: string, previous: Record<string, unknown>,
 patch: Record<string, unknown>, managedTrade: boolean) {
 const from = String(previous.status), to = String(patch.status);
 if (forwardStates[from]?.includes(to)) return true;
 if (managedTrade && key.startsWith('comercio-ficha-') && to === 'pending') return true;
 // Inventories and persistent control notes can start a new observation after a completed one.
 return ['note','army','fleet'].includes(kind) && from === 'done' && to === 'in_progress'
  && typeof patch.observed_at === 'string'
  && Date.parse(patch.observed_at) > (typeof previous.observed_at === 'string' ? Date.parse(previous.observed_at) : 0);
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
 if(name==='search_atlas_map'&&!a.account_id)return mapFor(a.server_code ?? atlasMap.metadata.server).search(a);
 if(!db)throw new ToolError('storage_unavailable','El registro persistente no está disponible.');
 const owner=userId;
 if(name==='list_accounts'){const r=await db.prepare("SELECT * FROM icariam_records WHERE owner_id = ? AND kind = 'account' ORDER BY updated_at DESC LIMIT 100").bind(owner).all<Row>();return {accounts:r.results.map(pack)};}
 const account=await db.prepare(selection+" AND kind = 'account' AND record_id = ?").bind(owner,a.account_id,a.account_id).first<Row>();
 if(name!=='save_account'&&!account)throw new ToolError('not_found','La cuenta no está registrada para el usuario actual.');
 if(name==='account_policy'){
  const row=await db.prepare(selection+" AND kind='note' AND record_id=?").bind(owner,a.account_id,configRecordId).first<Row>();
  return accountPolicy(a,account!,row,{
   unsafe:containsSecret,
   checkCity:async(id: string)=>!!await db.prepare("SELECT 1 FROM icariam_records WHERE owner_id=? AND account_id=? AND kind='city' AND record_id=?")
    .bind(owner,a.account_id,id).first(),
   checkRule:async(id: string)=>(await db.prepare("SELECT kind FROM icariam_records WHERE owner_id=? AND account_id=? AND record_id=? AND kind IN ('plan','task','note','report') LIMIT 2")
    .bind(owner,a.account_id,id).all()).results.length===1,
   write:(config: unknown, now: string)=>runTool('save_entry',{account_id:a.account_id,kind:'note',entry_id:configRecordId,expected_revision:a.expected_revision,
    data:{...(!row?{title:'Preferencias operativas',status:'in_progress'}:{}),observed_at:now,content:JSON.stringify(config)}},owner,db),
  });
 }
 if(Object.hasOwn(turnToolSchemas,name))return runTurnTool(name,a,owner,db);
 if(name==='import_observations')return importObservationPage(a,JSON.parse(account!.data),owner,db,(tool,input)=>runTool(tool,input,owner,db));
 if(name==='get_trade'||name==='save_trade'){
  const context = await loadTradeContext(db, owner, account!, name === 'save_trade' ? a.action : null, a);
  const withResources = a.view === 'resources';
  if(name==='get_trade')return withResources?readDiplomacyResources(context,a):readTrade(context,a);
  return saveTrade(context,a.action,async(entryId,revision,data)=>await executeTool(
   'save_entry',{account_id:a.account_id,kind:'trade',entry_id:entryId,expected_revision:revision,data},owner,db,true,
  ) as LedgerRecord<JournalEntry>);
 }
 if(name==='search_atlas_map'){
  const profile=JSON.parse(account!.data);
  const code=profile.server_settings?.server_code;
  if(a.server_code && a.server_code!==code)throw new ToolError('world_mismatch','La cuenta y el mapa pertenecen a servidores distintos.');
  const map=mapFor(code);
  const r=await db.prepare(selection+" AND kind = 'city'").bind(owner,a.account_id).all<Row>();
  return map.search(a,r.results.map(row=>JSON.parse(row.data)),profile.player_name??profile.alias);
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
  const observed = a.observation as CampaignObservation;
  const merchantCapacity = (JSON.parse(account!.data) as Account).merchant_capacity;
  const observation = { ...observed, merchant_capacity: observed.merchant_capacity ?? merchantCapacity };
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
  if (a.preview === true) {
   return { campaign: evaluated, revision: record.revision, preview: true, game_action_executed: false };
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
   const exact = row ? [pack(row)] : [];
   const records = a.record.kind === 'note' && a.record.record_id === 'ops-state-v1'
    ? await withTurnReservations(exact, owner, a.account_id, db) : exact;
   if (!records.length) throw new ToolError('not_found','El registro no existe en la cuenta actual.');
   return { records: [projectData(records[0], a, false)], next_cursor: null, connection:'Datos aportados, no estado en vivo del juego.' };
  }
  // Complete pages issued before the summary view was introduced.
  const legacyDiary = !a.view && a.cursor && !a.cursor.view;
  if (!legacyDiary && a.view !== 'ledger') return readAccountSummary(owner, a, db);
  const page = await readDashboardLedger(a.account_id, owner, db, {
   account: account!, cursor: a.cursor, limit: a.limit, history: a.include_history ?? Boolean(legacyDiary),
  });
  return { ...page, records: page.records.filter(row => !a.kinds || a.kinds.includes(row.kind))
    .map(row => projectData(row, a, false)),
   connection:'Datos aportados, no estado en vivo del juego.' };
 }
 if(name==='audit_account'){
  const cities = (await db.prepare(selection + " AND kind='city' ORDER BY record_id").bind(owner, a.account_id).all<Row>()).results;
  const records = [account!, ...cities].map(pack);
  return { ...auditRecords(records,a.horizon_hours??24), coverage: { account: true, cities: cities.length, historical_records_required: false } };
 }
 if (name === 'get_operational_plan') {
  const { records, coverage } = await readDashboardLedger(a.account_id, owner, db, { history: false, account: account! });
  if (coverage.operationalLimited) throw new ToolError('incomplete_ledger','El conjunto operativo excede el límite. Concilia los registros activos antes de planificar.');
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
 if(name==='get_history'){
  const limit=a.limit??20;
  const r=await db.prepare('SELECT revision,data,saved_at FROM icariam_history WHERE owner_id=? AND account_id=? AND kind=? AND record_id=?'
   + (a.before_revision ? ' AND revision<?' : '') + ' ORDER BY revision DESC LIMIT ?')
   .bind(owner,a.account_id,a.kind,a.record_id,...(a.before_revision ? [a.before_revision] : []),limit+1)
   .all<{revision:number;data:string;saved_at:string}>();
  const history=r.results.slice(0,limit).map(x=>({...x,data:legacyRecordData(a.kind,a.record_id,JSON.parse(x.data))}));
  return {history,next_before_revision:r.results.length>limit ? history.at(-1)?.revision : null};
 }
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
 if (patch.status && previous.status && patch.status !== previous.status && !allowsLedgerTransition(kind,key,previous,patch,managedTrade)) {
  throw new ToolError('invalid_transition','Transición de estado inválida: '+previous.status+' → '+patch.status+'.');
 }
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
 // Store operational config as structured JSON in the same revisioned row. Older clients
 // still submit and receive the full content string when explicitly requesting a record.
 if(kind==='note' && key===configRecordId && data.content!==undefined){
  data.content=readPolicyContent(data.content);
  validatePolicyUpdate(data.content, previous.content ? contentFields(previous.content) : null, JSON.parse(account!.data), a.account_id);
  if(containsSecret(data.content)) throw new ToolError('secret_rejected','La política contiene una clave o credencial no permitida.');
 }
 if(kind==='city')for(const res of ['wood','wine','marble','crystal','sulfur'])if(data.stocks?.[res]!==undefined&&data.capacity?.[res]!==undefined&&data.stocks[res]>data.capacity[res])throw new ToolError('inconsistent_data','El inventario de '+res+' supera la capacidad registrada. Revisa ambos datos.');
 const json=JSON.stringify(data);if(json.length>40000)throw new ToolError('too_large','Registro demasiado grande.');
 const now=new Date().toISOString(),revision=(old?.revision??0)+1,historyId=crypto.randomUUID();
 let mutation:D1PreparedStatement;
 const legacyState = kind === 'note' && key === 'ops-state-v1';
 const turnExists = 'EXISTS (SELECT 1 FROM icariam_turns WHERE owner_id=? AND account_id=?)';
 const ownerScope = legacyState ? [owner,a.account_id] : [];
 if(old)mutation=db.prepare('UPDATE icariam_records SET data=?,revision=?,updated_at=? WHERE owner_id=? AND account_id=? AND kind=? AND record_id=? AND revision=?'
  + (legacyState ? ' AND NOT '+turnExists : '')).bind(json,revision,now,owner,a.account_id,kind,key,old.revision,...ownerScope);
 else mutation=db.prepare('INSERT INTO icariam_records (owner_id,account_id,kind,record_id,data,revision,updated_at) SELECT ?,?,?,?,?,?,? WHERE '
  + (legacyState ? 'NOT '+turnExists : '1') + ' ON CONFLICT DO NOTHING').bind(owner,a.account_id,kind,key,json,revision,now,...ownerScope);
 // History insertion is conditional on this exact update, so concurrent stale writers create no false revision.
 const hist=db.prepare('INSERT INTO icariam_history (id,owner_id,account_id,kind,record_id,revision,data,saved_at,retention_eligible) SELECT ?,?,?,?,?,?,?,?,1 WHERE EXISTS (SELECT 1 FROM icariam_records WHERE owner_id=? AND account_id=? AND kind=? AND record_id=? AND revision=? AND updated_at=?) AND changes()=1').bind(historyId,owner,a.account_id,kind,key,revision,json,now,owner,a.account_id,kind,key,revision,now);
 // Only post-migration revisions participate in rolling retention. The triggering write
 // must succeed; a stale writer never appends or expires any revision.
 const prune=db.prepare('DELETE FROM icariam_history WHERE owner_id=? AND account_id=? AND kind=? AND record_id=? AND retention_eligible=1 AND revision<=? AND changes()=1')
  .bind(owner,a.account_id,kind,key,revision - 50);
 const result=await db.batch(revision > 50 ? [mutation,hist,prune] : [mutation,hist]);
 if (result[0].meta.changes!==1 && legacyState && await db.prepare('SELECT 1 FROM icariam_turns WHERE owner_id=? AND account_id=? LIMIT 1').bind(...ownerScope).first()) {
  throw new ToolError('legacy_state_read_only','El estado del turno se actualiza con las herramientas de turnos 2.0.');
 }
 if(result[0].meta.changes!==1)throw new ToolError('revision_conflict','Otro cambio ha actualizado este registro. Vuelve a leer antes de guardar.');
 return a.return_record
  ? {saved:true,account_id:a.account_id,kind,record_id:key,data:legacyRecordData(kind,key,data),revision,updated_at:now,game_action_executed:false}
  : {record_id:key, revision, updated_at:now};
}
