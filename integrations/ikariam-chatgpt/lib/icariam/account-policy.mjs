import {z} from 'zod';
import {id,operationalRules} from './account-policy-input.mjs';
import {turnPolicy} from './turn-policy.mjs';
import {ToolError} from './tool-error.ts';

// Only values that feed the planner can be written through this tool. Grants, dispatch
// adapters, demolition policies and diplomatic permissions are outside this allowlist.
const preferenceTypes=new Map([
  ['construction.priority_city_id',id.nullable()], ['premium_trader.city_id',id], ['premium_trader.enabled',z.boolean()],
  ['logistics.wine_reserve.target_days',z.number().int().min(1).max(30)],
  ['logistics.wine_reserve.minimum_extra',z.number().int().min(1).max(1e6)],
  ['investment_planning.plan_id',id], ['investment_planning.enabled',z.boolean()],
  ['turn_closing.forecast_record_id',id], ['barbarian_farming.enabled',z.boolean()],
]);
function invalid(message){throw new ToolError('invalid_policy',message);}
function object(value){return value && typeof value==='object' && !Array.isArray(value);}
export function readPolicyContent(value) {
  let config=value;
  if(typeof value==='string') {
    try {config=JSON.parse(value);} catch {invalid('La configuración existente requiere conciliación.');}
  }
  if(!object(config)) invalid('La configuración debe ser un objeto.');
  return config;
}
export function validatePolicyUpdate(config,prior,profile,accountId) {
  if(config.account_id && config.account_id!==accountId) invalid('La configuración pertenece a otra cuenta.');
  const world=profile.world;
  const server=profile.server_settings?.server_code;
  if((config.world && world && ![world,server].includes(config.world)) ||
    (config.server_code && server && config.server_code!==server)) invalid('El mundo de la configuración no coincide.');
  if(config.operational_rules===undefined) return;
  if(prior && JSON.stringify(config.operational_rules)===JSON.stringify(prior.operational_rules)) return;
  if(!operationalRules.safeParse(config.operational_rules).success) invalid('Comprueba ID, tipo, referencia y vigencia de las reglas.');
}

export async function accountPolicy(args,account,row,{write,checkCity,checkRule,unsafe}) {
  const profile=JSON.parse(account.data), accountId=account.account_id;
  const identity={account_id:accountId,world:profile.world ?? profile.server_settings?.server_code};
  const item=row ? JSON.parse(row.data) : {};
  const config=item.content===undefined ? {} : readPolicyContent(item.content);
  if ((config.account_id && config.account_id!==accountId) ||
      (config.world && ![identity.world,profile.server_settings?.server_code].includes(config.world)) ||
      (config.server_code && profile.server_settings?.server_code && config.server_code!==profile.server_settings.server_code)) {
    invalid('La configuración pertenece a otro mundo o cuenta.');
  }
  const now=new Date().toISOString();
  const rules=config.operational_rules ?? [];
  const prefs=config.account_preferences ?? {};
  if(!Array.isArray(rules) || !object(prefs)) invalid('Las reglas o preferencias heredadas requieren conciliación.');
  if(args.operation==='read') {
    const active=turnPolicy(config,now,identity).active_rules;
    const preferences=Object.fromEntries((args.preferences??[]).filter(section=>Object.hasOwn(prefs,section)).map(section=>[section,prefs[section]]));
    const selected=args.rule_id ? rules.find(r=>r?.id===args.rule_id) : undefined;
    if(unsafe(preferences) || (selected && unsafe(selected))) invalid('La sección requiere revisión antes de mostrarla.');
    return {account_id:accountId,revision:row?.revision??0,as_of:now,preferences,
      ...(args.rule_id ? {rule:selected??null,effective:active.some(r=>r.id===args.rule_id)} : {active_rules:active})};
  }

  if((row?.revision??0)!==args.expected_revision) throw new ToolError('revision_conflict','La configuración ha cambiado.');
  if(!identity.world) invalid('Define el mundo de la cuenta antes de guardar sus reglas.');
  // Filling a missing scope must never activate a previously inoperative execution grant.
  if((!config.world || !config.account_id) && prefs.turn_execution) invalid('Concilia el ámbito de la autorización existente antes de cambiar reglas.');
  if(unsafe(config) || unsafe(args.changes)) invalid('La configuración incluye una clave o credencial no permitida.');
  config.account_id ??= accountId;
  config.world ??= identity.world;
  if(!prefs.turn_execution) config.server_code ??= profile.server_settings?.server_code;
  for(const entry of args.changes) {
    if(entry.type==='set_preference') {
      const field=[entry.section,...entry.path].join('.');
      const schema=preferenceTypes.get(field);
      if(!schema?.safeParse(entry.value).success) invalid('Preferencia o valor fuera de los ajustes operativos admitidos.');
      if(field.endsWith('city_id') && entry.value!==null && !await checkCity(entry.value)) invalid('La ciudad debe pertenecer a la cuenta.');
      let target=prefs;
      for(const key of [entry.section,...entry.path.slice(0,-1)]) {
        if(target[key]==null) target[key]={};
        if(!object(target[key])) invalid('El ajuste heredado requiere conciliación.');
        target=target[key];
      }
      target[entry.path.at(-1)]=entry.value;
      config.account_preferences=prefs;
      continue;
    }
    const wanted=entry.type==='upsert_rule' ? entry.rule.id : entry.id;
    const index=rules.findIndex(r=>r?.id===wanted);
    if(entry.type==='remove_rule') {
      if(index!==-1) rules.splice(index,1);
    } else {
      if(!await checkRule(entry.rule.record_id)) invalid('La regla requiere un registro inequívoco de la propia cuenta.');
      if(index<0) rules.push(entry.rule); else rules[index]=entry.rule;
    }
    config.operational_rules=rules;
  }
  if (rules.length>100) invalid('Se admiten hasta 100 reglas por cuenta.');
  config.updated_at=now;
  return write(config,now);
}
