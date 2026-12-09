import registry from "../../references/modulos.json" with { type: "json" };
import { canonical, fail, has, instant, mapAmounts, nonempty, record, validateDocument } from "./contracts.mjs";
const diplomaticOperations = {
  military: ["attack", "raid", "blockade", "occupation", "military_support", "defend"], espionage: ["spy"],
  logistics: ["external_transport", "trade"], religion: ["island_religious_coordination"],
  world: ["resolve_counterparty", "observe_island"], city: ["observe_city", "observe_island"],
  piracy: ["piracy_raid"], expansion: ["coordinate_settlement"], diplomacy: ["contact", "negotiate"],
};
export function diplomaticReview(snapshot, action, at) {
  const match = action.diplomacy;
  const blocked = [], uncertain = [];
  if (!match)
    return { status: "clear", reasons: [] };
  const view = snapshot.data.entities.diplomacy;
  try {
    if (view?.schema_version !== "1.0.0" || view.account_id !== snapshot.account_id || view.world !== snapshot.world)
      fail("diplomacy_scope_mismatch");
    if (!["available", "not_configured"].includes(view.status) || !Array.isArray(view.rules))
      fail("diplomacy_unavailable");
    if (!diplomaticOperations[action.domain]?.includes(match.kind))
      fail("diplomacy_action_mismatch");
    for (const rule of view.rules) {
      if (rule.domain !== action.domain || rule.action !== match.kind)
        continue;
      if (at < Math.max(instant(rule.starts_at), instant(rule.observed_at)) || (rule.ends_at != null && at >= instant(rule.ends_at)))
        continue;
      const { kind, value } = rule.scope;
      const observed = match.target[kind];
      if (!nonempty(value) || !["avoid", "inform", "coordinate"].includes(rule.effect))
        fail("invalid_diplomacy_rule");
      if (rule.effect !== "avoid")
        continue;
      if (observed === undefined)
        uncertain.push(rule.record_id + ": falta confirmar " + kind + " del destino");
      else if (["player_alias", "alliance_tag"].includes(kind) ? observed.toUpperCase() === value.toUpperCase() : observed === value)
        blocked.push(rule.record_id + ": " + rule.summary);
    }
  }
  catch (error) {
    return { status: "review", reasons: [error.message] };
  }
  return { status: blocked.length ? "blocked" : uncertain.length ? "review" : "clear", reasons: [...blocked, ...uncertain] };
}
export function allianceIssue(snapshot, action, now) {
  if (action.alliance_request_id == null)
    return null;
  if (!(snapshot.data.revisions["note:ops-module-diplomat-drive-v1"] > 0))
    return "alliance_drive_revision_missing";
  const briefing = snapshot.data.entities.alliance_drive;
  if (briefing?.account_id !== snapshot.account_id || briefing.world !== snapshot.world)
    return "alliance_drive_scope_mismatch";
  if (briefing.mode !== "planning")
    return "alliance_drive_information_only";
  if (!Array.isArray(briefing.requests))
    return "alliance_drive_requests_missing";
  const matches = briefing.requests.filter(row => row?.id === action.alliance_request_id);
  if (matches.length !== 1 || matches[0].status !== "reported" || !matches[0].sources?.length)
    return "alliance_request_requires_review";
  if (matches[0].due_at && instant(matches[0].due_at) <= now)
    return "alliance_request_expired";
  return null;
}
export function actionErrors(snapshot, action, now) {
  const errors = [], data = snapshot.data, owner = action.module_id;
  if (owner && registry.domain_routing[action.domain] !== owner)
    errors.push("wrong_domain_owner");
  if ((owner === "operativo-worldlord" || (owner === "operativo-mayor" && action.domain === "city")) &&
    Object.values(action.claims).some(amount => amount > 0))
    errors.push("collector_cannot_commit");
  if (data.confirmed_action_ids.includes(action.id) || data.issued_idempotency_keys.includes(action.idempotency_key))
    errors.push("reconciliation_required");
  const alliance = allianceIssue(snapshot, action, now);
  if (alliance)
    errors.push(alliance);
  if (action.domain === "espionage" && !action.diplomacy)
    errors.push("diplomacy_context_missing");
  if (action.diplomacy) {
    if (!has(data.revisions, "note:ops-module-diplomat-v1"))
      errors.push("diplomacy_revision_missing");
    else {
      const review = diplomaticReview(snapshot, action, action.diplomacy.planned_at ? instant(action.diplomacy.planned_at) : now);
      if (review.status !== "clear")
        errors.push("diplomacy_" + review.status + ": " + review.reasons.join(", "));
    }
  }
  if (!action.costs_known)
    errors.push("unknown_cost");
  return errors.map(error => error + ": " + action.id);
}
export const spendable = b => b.observed_quantity - b.reserved_quantity - b.floor_quantity;
// These three spellings occur in older snapshots, quota contracts and the Mayor adapter.
export const merchantKeys = ["account:merchant_ships", "account:merchant-ships", "global:ships:merchant"];
export const merchantKey = merchantKeys[0];
export const shipCount = claims => merchantKeys.reduce((n, key) => n + (claims[key] ?? 0), 0);
export function portfolioClaims(claims) {
  const sums = mapAmounts(claims);
  const ships = shipCount(sums);
  for (const key of merchantKeys)
    delete sums[key];
  if (ships)
    sums[merchantKey] = ships;
  return sums;
}
export function budgetErrors(claims, budgets, now, maxAge) {
  const errors = [];
  for (const [resource, amount] of Object.entries(portfolioClaims(claims))) {
    const keys = resource === merchantKey ? merchantKeys.filter(key => has(budgets, key)) : [resource].filter(key => has(budgets, key));
    if (!keys.length) {
      errors.push("unknown_budget: " + resource);
      continue;
    }
    for (const key of keys) {
      const budget = budgets[key];
      const age = (now - instant(budget.observed_at)) / 60000;
      if (age < -5)
        errors.push("future_observation: " + key);
      if (age > maxAge)
        errors.push("stale_budget: " + key);
      if (amount > spendable(budget) + 1e-9)
        errors.push("budget_conflict: " + key);
    }
  }
  return errors;
}
export function checkPlan(snapshot, decision, time, maxAgeMinutes) {
  validateDocument(snapshot);
  validateDocument(decision);
  if (snapshot.kind !== "snapshot" || decision.kind !== "decision")
    fail("wrong_contract_kind");
  const now = instant(time), d = decision.data, s = snapshot.data, errors = [];
  for (const key of ["account_id", "world", "schema_version"])
    if (snapshot[key] !== decision[key])
      errors.push("identity_mismatch: " + key);
  if (d.snapshot_id !== snapshot.id)
    errors.push("snapshot_mismatch");
  if (canonical(d.basis_revisions) !== canonical(s.revisions))
    errors.push("revision_conflict");
  if (d.status !== "selected")
    errors.push("decision_not_selected");
  if (instant(d.expires_at) <= now)
    errors.push("decision_expired");
  if (instant(d.expires_at) <= instant(decision.created_at))
    errors.push("invalid_expiry");
  for (const doc of [snapshot, decision])
    if (instant(doc.created_at) > now + 300000)
      errors.push("future_document: " + doc.id);
  if (instant(decision.created_at) < instant(snapshot.created_at))
    errors.push("decision_predates_snapshot");
  if (maxAgeMinutes != null && (!Number.isFinite(maxAgeMinutes) || maxAgeMinutes <= 0))
    fail("invalid_freshness_limit");
  const seen = new Set(), keys = new Set();
  for (const a of d.actions) {
    errors.push(...actionErrors(snapshot, a, now));
    if (seen.has(a.id))
      errors.push("duplicate_action_id: " + a.id);
    if (keys.has(a.idempotency_key))
      errors.push("duplicate_idempotency_key: " + a.idempotency_key);
    for (const id of a.depends_on)
      if (!seen.has(id) && !s.confirmed_action_ids.includes(id))
        errors.push("dependency_not_ready: " + a.id + ":" + id);
    seen.add(a.id);
    keys.add(a.idempotency_key);
  }
  const claims = mapAmounts(...d.actions.map(action => action.claims));
  errors.push(...budgetErrors(claims, s.budgets, now, Math.min(maxAgeMinutes ?? Infinity, s.max_age_minutes)));
  return { valid: !errors.length, errors, claims, game_action_executed: false };
}
