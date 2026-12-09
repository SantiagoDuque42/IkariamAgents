import {orderEffect} from './operational-kernel.mjs';
import {portfolioClaims} from '../../plugin-src/skills/operativo-orquestador/scripts/kernel/feasibility.mjs';
import {ToolError} from './tool-error.ts';

export const fail = (code, message) => { throw new ToolError(code, message); };
export const OPEN = ['open','arbitrated','awaiting_execution'];
export const PENDING = ['manual_pending','dispatch_pending','issued','unknown'];
export const query = (db, sql, ...values) => db.prepare(sql).bind(...values);
export const rows = async (db, sql, ...values) => (await query(db, sql, ...values).all()).results;
export const scope = 'owner_id=? AND account_id=?';
export const byTurn = scope+' AND turn_id=?';
export const byAction = byTurn+' AND action_id=?';
export const stable = value => JSON.stringify(value);
export const ledger = async (db, ids, kind, id) => query(db,
  'SELECT data,revision,updated_at FROM icariam_records WHERE '+scope+' AND kind=? AND record_id=?', ...ids,kind,id).first();
export function content(row) {
  if (!row) return {};
  const data = JSON.parse(row.data);
  const value = typeof data.content === 'string' ? JSON.parse(data.content) : data.content;
  if (!value || Array.isArray(value) || typeof value !== 'object') fail('invalid_legacy_state','El registro de control necesita conciliación.');
  return value;
}
export function checkTurnInput(value,depth=0) {
  if(depth>48) fail('invalid_input','El documento supera la profundidad admitida.');
  if(typeof value==='string') {
    if(/(?:password|contraseña|cookie|sessionid|authorization|access[_ -]?token)\s*[:=]\s*\S+/i.test(value))
      fail('secret_rejected','La evidencia no debe contener credenciales.');
    return;
  }
  if(value && typeof value==='object')for(const [key,child] of Object.entries(value)) {
    if(['constructor','prototype','__proto__'].includes(key))fail('invalid_input','Clave de documento no admitida.');
    if(/^(?:password|contraseña|cookie|sessionid|access[_-]?token|refresh[_-]?token|secret|api[_-]?key)$/i.test(key))
      fail('secret_rejected','La evidencia no debe contener credenciales.');
    checkTurnInput(child,depth+1);
  }
}
export async function version(db, ids) {
  return (await query(db,'SELECT revision FROM icariam_turn_control WHERE '+scope,...ids).first())?.revision ?? 0;
}
const currentVersion = '(SELECT COALESCE((SELECT revision FROM icariam_turn_control WHERE '+scope+'),0))';
const matchLedger = `NOT EXISTS (SELECT 1 FROM json_each(?) j WHERE j.value != COALESCE((
  SELECT r.revision FROM icariam_records r WHERE r.owner_id=? AND r.account_id=?
  AND (r.kind || ':' || r.record_id)=j.key),0))`;
export async function transaction(db, ids, controlRevision, statements, revisions={}) {
  const nonce = crypto.randomUUID();
  const guard = query(db, 'INSERT INTO icariam_turn_guards(nonce,ok) SELECT ?, ('+currentVersion+'=? AND '+matchLedger+')',
    nonce,...ids,controlRevision,stable(revisions),...ids);
  try {
    await db.batch([guard,...statements, query(db,`INSERT INTO icariam_turn_control(owner_id,account_id,revision) VALUES(?,?,1)
      ON CONFLICT(owner_id,account_id) DO UPDATE SET revision=revision+1`,...ids),
      query(db,'DELETE FROM icariam_turn_guards WHERE nonce=?',nonce)]);
  } catch (error) {
    if (/turn_compare_and_swap|UNIQUE constraint failed/i.test(String(error?.cause ?? error)+' '+String(error)))
      fail('revision_conflict','La cuenta cambió durante el turno. Recupera el contexto antes de continuar.');
    throw error;
  }
}
export async function checkBasis(db, ids, basis) {
  if (!basis || typeof basis !== 'object' || !(('account:'+ids[1]) in basis) || !('note:ops-state-v1' in basis)
    || Object.keys(basis).length > 256 || Object.entries(basis).some(([k,v])=>!/^\w+:[\w.-]+$/.test(k)||!Number.isSafeInteger(v)||v<0))
    fail('invalid_basis','El corte debe identificar la revisión de la cuenta, ops-state-v1 y los registros materiales.');
  const result = await query(db,'SELECT '+matchLedger+' AS matches',stable(basis),...ids).first();
  if (!result.matches) fail('revision_conflict','El corte usa revisiones distintas de las guardadas.');
}
export function normalizeLegacy(state,accountId,world) {
  const actions = new Map(), aliases = new Map();
  function entries(v) {
    if (v == null) return [];
    if (typeof v !== 'object') fail('invalid_legacy_state','Colección operativa antigua ilegible.');
    return Object.entries(v).map(([key,row])=>{
      if (!row || typeof row !== 'object' || Array.isArray(row)) fail('invalid_legacy_state','Fila operativa antigua ilegible.');
      return [Array.isArray(v)?null:key,row];
    });
  }
  function add(row, explicit, origin) {
    const links = [row.receipt_entry_id,row.action_id].filter(v=>typeof v==='string' && v);
    const key = row.idempotency_key || explicit || links.map(link=>aliases.get(link)).find(Boolean) || 'legacy:'+origin+':'+actions.size;
    if (typeof key!=='string') fail('invalid_legacy_state','Clave de acción antigua ilegible.');
    let action=actions.get(key);
    if (!action) {
      action={action_id:'legacy-'+(actions.size+1),idempotency_key:key,status:'unknown',claims:{},refs:[],source_state:[],history:[]};
      actions.set(key,action);
    }
    for (const link of links) {aliases.set(link,key); if (!action.refs.includes(link)) action.refs.push(link);}
    action.history.push({source:origin,record:row});
    if (row.order_effect?.operation && typeof row.order_effect.parameters==='object') {
      const effect=row.order_effect;
      const shape={action_type:effect.operation,city_id:effect.origin_id??effect.city_id,
        order_effect:{origin_id:effect.origin_id??effect.city_id,target_id:effect.target_id,parameters:effect.parameters}};
      try {action.effect_key=orderEffect(shape,accountId,world);}catch { /* Older records sometimes identify a building by name instead of its slot. */ }
    }
    if (/^[0-9a-f]{64}$/.test(row.order_effect_key)) action.effect_key=row.order_effect_key;
    const state=row.state ?? row.status;
    action.source_state.push(state ?? origin);
    const terminal = ['released','cancelled','cancelled_without_effect','failed_no_effect','confirmed','settled'];
    if (['dispatch_intents','issued_actions'].includes(origin)) {
      if (['issued','manual_pending','dispatch_pending','confirmed','failed_no_effect','cancelled_without_effect'].includes(state)) action.status=state;
    }
    if (origin === 'reservations') {
      if (!terminal.includes(state)) {
        if (row.claims != null && (!row.claims || typeof row.claims!=='object' || Array.isArray(row.claims))) fail('invalid_legacy_state','Reservas antiguas ilegibles.');
        for (const [resource,qty] of Object.entries(row.claims||{})) {
          if (!Number.isFinite(qty) || qty < 0) fail('invalid_legacy_state','Cantidad reservada antigua ilegible.');
          if (qty) action.claims[resource]=(action.claims[resource]||0)+qty;
        }
      } else if (action.source_state.length===1) action.status=state==='confirmed'?'confirmed':'cancelled_without_effect';
    }
    if (row.action && typeof row.action==='object') action.original_action=row.action;
  }
  for(const name of ['dispatch_intents','issued_actions','reservations','pending_reconciliations']) {
    for(const [key,row] of entries(state[name])) add(row,key,name);
  }
  for (const action of actions.values()) if (Object.keys(action.claims).length && !PENDING.includes(action.status)) {
    action.status='unknown'; // Conflicting old facts must remain discoverable for reconciliation.
  }
  return [...actions.values()];
}
// Ambiguous v1 attempts hold their own matching work. Other cities and kinds can proceed.
export function overlapsLegacy(action,old) {
  const operation=action.action_type, city=action.order_effect?.origin_id??action.city_id;
  const isBuild=['queue_construction','start_construction','upgrade_building','build','construction'].includes(operation);
  const isPiracy=action.domain==='piracy';
  for(const entry of old.history??[]) {
    const row=entry.record, effect=row.order_effect, raw=String(row.order_effect_key??''), original=row.action;
    if(original?.city_id===city && (original.action_type===operation || (isPiracy && original.domain==='piracy'))) return true;
    if(isBuild && effect?.operation==='upgrade_building' && (effect.city_id??effect.origin_id)===city) {
      const requested=action.order_effect?.parameters?.level??action.target_level;
      if(requested===undefined || requested===effect.parameters?.level)return true;
    }
    if(isBuild && raw.startsWith(city+':queue_construction:')) {
      const [,,oldPosition,oldLevel]=raw.split(':');
      const target=action.order_effect?.target_id??action.position,level=action.order_effect?.parameters?.level??action.target_level;
      if ((target==null||String(target)===oldPosition)&&(level==null||String(level)===oldLevel))return true;
    }
    if(isPiracy && raw.startsWith('piracy:'+city+':'))return true;
    if(raw.startsWith(city+':'+operation+':')||raw.startsWith('account:'+operation+':')) return true;
    if(isBuild && !raw && !effect && !original && old.claims?.['city:'+city+':construction_queue']>0)return true;
  }
  return false;
}
export const insertActions = (db,ids,turnId,actions,now) => query(db,`INSERT INTO icariam_turn_actions
 (owner_id,account_id,turn_id,action_id,idempotency_key,effect_key,status,payload,updated_at)
 SELECT ?,?,?,json_extract(value,'$.action_id'),json_extract(value,'$.idempotency_key'),json_extract(value,'$.effect_key'),
 json_extract(value,'$.status'),value,? FROM json_each(?)`,...ids,turnId,now,stable(actions));
export const insertHolds = (db,ids,turnId,claims,now) => query(db,`INSERT INTO icariam_reservations
 (owner_id,account_id,turn_id,action_id,resource,quantity,status,updated_at)
 SELECT ?,?,?,json_extract(a.value,'$.action_id'),c.key,c.value,'held',? FROM json_each(?) a, json_each(a.value,'$.claims') c WHERE c.value>0`,
 ...ids,turnId,now,stable(claims.map(({action_id,claims})=>({action_id,claims:portfolioClaims(claims)}))));
