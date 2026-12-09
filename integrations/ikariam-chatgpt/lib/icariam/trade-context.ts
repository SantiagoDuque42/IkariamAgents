import type { Account, City, JournalEntry, LedgerRecord } from './dashboard-types';
import type { TradeAction, TradeQuery } from './trade-types';
import { planRecordId, receiptRecordId, requestRecordId, readConfirmedTradeMovement } from './trade-store';
import { pack, selection, type Row } from './ledger-rows';

export async function loadTradeContext(db: D1Database, owner: string, account: Row, action: TradeAction | null, input: TradeQuery) {
 const conditions: string[] = [];
 const bindings: string[] = [owner, account.account_id];
 function match(condition: string, ...values: string[]) {
  conditions.push('(' + condition + ')');
  bindings.push(...values);
 }
 const profiles = "kind='note' AND record_id GLOB 'worldlord-jugador-*'";
 // Only parse structured notes when the content is valid JSON. Older notes can be ordinary prose.
 const innerContent = "CASE WHEN json_valid(json_extract(data,'$.content')) THEN json_extract(data,'$.content') END";
 const partnerRead = !action && input.view === 'ledger' && input.player_key;
 if (action) {
  const ids = [];
  if (action.type === 'cancel') ids.push(action.plan_id);
  if (action.type === 'request_player') ids.push(await requestRecordId(action.name));
  if (action.type === 'plan' || action.type === 'receipt') {
   match("kind='note' AND record_id='ops-module-diplomat-v1'");
   const name = action.player_key.slice('name:'.length);
   match(profiles + " AND trim(json_extract(" + innerContent + ",'$.name')) IN (?,?)", name.normalize('NFC'), name.normalize('NFD'));
   if (action.own_city_id) match("kind='city' AND record_id=?", action.own_city_id);
   if (action.type === 'plan') ids.push(planRecordId(action.intent_id));
   else {
    ids.push(await receiptRecordId(action.channel, action.reference));
    if (action.plan_id) ids.push(action.plan_id);
   }
  }
  match("kind='trade' AND record_id IN (" + ids.map(() => '?').join(',') + ")", ...ids);
 } else if (input.view === 'ledger') {
  if (partnerRead) match("kind='trade' AND trade_partner=?", String(partnerRead));
  else match("kind='trade' AND (record_id GLOB 'comercio-plan-*' OR record_id GLOB 'comercio-rec-*')");
  if (!input.channel) {
   match("kind='city'");
   const historical = "kind='trade' AND record_id NOT GLOB 'comercio-*' AND status='done'";
   if (partnerRead) {
    const name = String(partnerRead).slice('name:'.length);
    match(historical + " AND (trim(json_extract(" + innerContent + ",'$.origin.owner')) IN (?,?) OR trim(json_extract("
     + innerContent + ",'$.destination.owner')) IN (?,?))", name.normalize('NFC'), name.normalize('NFD'), name.normalize('NFC'), name.normalize('NFD'));
   } else match(historical);
  }
 } else {
  match(profiles);
  match("kind='note' AND record_id='ops-module-diplomat-v1'");
  if (input.view === 'requests') match("kind='trade' AND record_id GLOB 'comercio-ficha-*'");
  if (input.view === 'resources') {
   // Cross-player identity conflicts must remain visible during source reconciliation.
   match("kind='city'");
   match("kind='trade' AND status='done'");
   match("kind='note' AND record_id IN ('ops-module-mayor-v1','ops-alliance-drive-catalog-v1')");
   match("kind='report' AND (record_id GLOB 'transporte-*' OR record_id GLOB 'ops-mayor-noticias-*'"
    + " OR record_id GLOB 'ops-estado-intendente-*' OR record_id GLOB 'diplomat-recursos-hoja-*')");
  }
 }
 const stored = (await db.prepare(selection + ' AND (' + conditions.join(' OR ') + ')').bind(...bindings).all<Row>()).results.map(pack);
 const context = {
  account: pack(account) as LedgerRecord<Account>,
  cities: stored.filter(r => r.kind === 'city') as LedgerRecord<City>[],
  entries: stored.filter(r => r.kind !== 'city') as LedgerRecord<JournalEntry>[],
 };
 if (partnerRead && !input.channel) {
  // A classified receipt wins even if an old transport attributed its partner incorrectly.
  const unclassified = context.entries.filter(r => !r.record_id.startsWith('comercio-'))
   .map(r => readConfirmedTradeMovement(r, context)).filter(r => r !== null);
  const knownIds = new Set(context.entries.map(row => row.record_id));
  const ids = [...new Set(await Promise.all(unclassified.map(r => receiptRecordId('barter', r.reference))))].filter(id => !knownIds.has(id));
  for (let i=0; i<ids.length; i+=50) {
   const group=ids.slice(i,i+50);
   const more=await db.prepare(selection + " AND kind='trade' AND record_id IN ("+group.map(()=>'?').join(',')+")")
    .bind(owner,account.account_id,...group).all<Row>();
   context.entries.push(...more.results.map(pack));
  }
 }
 return context;
}
