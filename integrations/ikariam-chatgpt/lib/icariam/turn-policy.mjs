/** Resolve scoped preferences at the time of a decision without rewriting the account. */
const KEY = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const RULE_KINDS = new Set(['city_priority', 'market_order', 'cultural_outreach', 'module_task']);

function text(value, limit = 200) {
  return typeof value === 'string' && value.trim() && value.length <= limit ? value.trim() : null;
}

function time(value) {
  return typeof value === 'string' && TIMESTAMP.test(value) ? Date.parse(value) : NaN;
}

function effective(value, now, requireEnd = false) {
  if (!value || !Number.isFinite(now)) return false;
  const start = value.starts_at ?? value.recorded_at;
  if (start !== undefined && !(time(start) <= now)) return false;
  if (value.expires_at == null) return !requireEnd;
  return time(value.expires_at) > now;
}

function scopeMatches(value, identity, parent) {
  if (!identity || !text(identity.world) || !text(identity.account_id) || value?.account_id !== identity.account_id) return false;
  if (identity.server_code && parent.server_code && identity.server_code !== parent.server_code) return false;
  const worlds = new Set([parent.world, parent.server_code].filter(v => text(v)));
  return worlds.has(identity.world) && worlds.has(value.world)
    && (!value.server_code || value.server_code === parent.server_code || value.server_code === parent.world);
}

// Rules are references to durable private data. They cannot grant permission to execute.
// The full proposed order and current availability are validated again by preflight.
function currentRules(rules, now) {
  if (!Array.isArray(rules)) return [];
  const seen = new Set();
  const result = [];
  for (const rule of rules.slice(0, 100)) {
    if (!KEY.test(text(rule?.id, 64) ?? '') || !RULE_KINDS.has(rule.kind) ||
        rule.status !== 'active' || !KEY.test(text(rule.record_id, 64) ?? '') ||
        !effective(rule, now, true)) continue;
    if (seen.has(rule.id)) continue;
    seen.add(rule.id);
    result.push({id: rule.id, kind: rule.kind, record_id: rule.record_id, expires_at: rule.expires_at});
  }
  return result;
}

export function turnPolicy(config, nowIso, identity) {
  const policy = {execution_mode: 'manual', authorization_ref: null, allowed_action_types: [],
    active_rules: [], priority_city_id: null, premium_trader: null, read_on_demand: []};
  if (!config || !scopeMatches(config, identity, config)) return policy;
  const prefs = config.account_preferences ?? {};
  const now = time(nowIso);
  if (!Number.isFinite(now)) return policy;
  policy.active_rules = currentRules(config.operational_rules, now);
  policy.priority_city_id = text(prefs.construction?.priority_city_id, 64);
  if (prefs.premium_trader?.enabled === true && text(prefs.premium_trader.city_id, 64)) {
    policy.premium_trader = {city_id: prefs.premium_trader.city_id};
  }
  if (prefs.daily_tasks) policy.read_on_demand.push('operativo-mayor/references/turno-diarias.md');
  if (prefs.barbarian_farming?.enabled) policy.read_on_demand.push('operativo-general/references/campana-barbaros.md');
  if (prefs.logistics) policy.read_on_demand.push('operativo-shipper/SKILL.md');
  if (prefs.turn_closing) policy.read_on_demand.push('operativo-orquestador/references/cierre-turno.md');
  const execution = prefs.turn_execution;
  const grant = execution?.authorization;
  if (execution?.mode !== 'authorized_adapter' || execution.adapter_id !== 'authorized-game' ||
      !scopeMatches(execution, identity, config) || !effective(execution, now) ||
      grant?.source !== 'user_instruction' || grant.status !== 'active' ||
      !text(grant.scope, 500) || !effective(grant, now) || !(time(grant.recorded_at) <= now)) return policy;
  if (grant.action_types !== undefined && (!Array.isArray(grant.action_types) ||
      grant.action_types.length === 0 || grant.action_types.length > 64 ||
      !grant.action_types.every(type => typeof type === 'string' && KEY.test(type)))) return policy;
  const contexts = execution.applies_to;
  if (contexts !== undefined && (!Array.isArray(contexts) || !contexts.length ||
      contexts.some(type => !['interactive_turns', 'scheduled_turns'].includes(type)) ||
      (identity.turn_kind ? !contexts.includes(identity.turn_kind) : new Set(contexts).size < 2))) return policy;
  policy.execution_mode = 'authorized';
  policy.authorization_ref = text(grant.reference) ?? 'note:ops-config-v1/turn_execution';
  policy.allowed_action_types = Array.isArray(grant.action_types)
    ? [...new Set(grant.action_types.filter(type => typeof type === 'string' && KEY.test(type)))].slice(0, 64) : [];
  return policy;
}
