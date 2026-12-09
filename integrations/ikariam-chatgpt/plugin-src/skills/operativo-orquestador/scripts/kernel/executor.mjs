import { createHash } from "node:crypto";
import registry from "../../references/modulos.json" with { type: "json" };
import { canonical, fail, has, instant, nonempty, record, validateDocument } from "./contracts.mjs";
import { allianceIssue, checkPlan, diplomaticReview, merchantKeys } from "./feasibility.mjs";
const openAttempts = new Set(["dispatch_pending", "manual_pending", "issued", "unknown"]);
const finalAttempts = new Set(["confirmed", "failed_no_effect", "cancelled_without_effect", "blocked_authorization"]);
const resources = ["wood", "wine", "marble", "crystal", "sulfur"];
const operationGroups = [
  ["upgrade_building", "queue_construction", "start_construction", "build", "construction"],
  ["transport_goods", "transport", "send_resources"],
];
export function operationAliases(operation) {
  return operationGroups.find(group => group.includes(operation)) ?? [operation];
}
function operationOf(action) {
  return operationAliases(action.action_type ?? action.type)[0];
}
export function orderEffect(action, accountId, world) {
  const operation = operationOf(action), details = action.order_effect;
  let origin = action.city_id ?? "", target, parameters;
  if (!operation)
    return null;
  if (details != null) {
    origin = details.origin_id ?? origin;
    target = details.target_id;
    parameters = details.parameters;
    if (!nonempty(target) || !record(parameters))
      fail("invalid_order_effect");
    if (operation === "upgrade_building" && (!origin || !/^\d+$/.test(target) ||
      Object.keys(parameters).length !== 1 || !Number.isInteger(parameters.level) || parameters.level < 1))
      fail("invalid_construction_effect");
    if (operation === "transport_goods" && (!origin || !Object.keys(parameters).length ||
      Object.entries(parameters).some(([k, n]) => !resources.includes(k) || !Number.isInteger(n) || n <= 0)))
      fail("invalid_transport_effect");
  }
  else if (operation === "upgrade_building") {
    const level = action.target_level ?? action.level;
    if (!origin || !Number.isInteger(action.position) || !Number.isInteger(level))
      return null;
    target = String(action.position);
    parameters = { level };
  }
  else if (operation === "transport_goods") {
    target = action.destination_city_id;
    if (!origin || !target || !record(action.cargo))
      return null;
    parameters = Object.fromEntries(resources.filter(k => Number.isInteger(action.cargo[k]) && action.cargo[k] > 0).map(k => [k, action.cargo[k]]));
    if (!Object.keys(parameters).length)
      return null;
  }
  else
    return null;
  // Match v1's ensure_ascii canonical bytes, including astral characters as surrogate pairs.
  const ascii = canonical([accountId, world, operation, origin, target, parameters])
    .replace(/[\u007f-\uffff]/g, character => "\\u" + character.charCodeAt(0).toString(16).padStart(4, "0"));
  return createHash("sha256").update(ascii).digest("hex");
}
function checkedIds(values, field) {
  if (!Array.isArray(values) || !values.every(nonempty))
    fail("invalid_execution_context: " + field);
  return new Set(values);
}
function priorIndex(attempts, decision) {
  if (attempts == null)
    return null;
  if (!Array.isArray(attempts))
    fail("invalid_execution_context: prior_attempts");
  const index = new Map(), seen = new Set();
  for (const row of attempts) {
    if (!record(row) || !nonempty(row.idempotency_key) || seen.has(row.idempotency_key) ||
      !(openAttempts.has(row.status) || finalAttempts.has(row.status)))
      fail("invalid_execution_context: prior_attempts");
    if ((row.account_id ?? decision.account_id) !== decision.account_id || (row.world ?? decision.world) !== decision.world)
      fail("prior_attempt_scope_mismatch");
    seen.add(row.idempotency_key);
    if (!openAttempts.has(row.status))
      continue;
    let effect = row.order_effect_key;
    if (effect != null && !/^[a-f0-9]{64}$/.test(effect))
      fail("invalid_execution_context: order_effect_key");
    if (row.action) {
      const recovered = orderEffect(row.action, decision.account_id, decision.world);
      if (effect && recovered && effect !== recovered)
        fail("prior_attempt_effect_mismatch");
      effect ??= recovered;
    }
    if (effect)
      index.set(effect, [...(index.get(effect) ?? []), row.idempotency_key]);
  }
  return index;
}
export function storageConstructionIssue(action, ctx, basis, now, maxAge) {
  const effect = action.order_effect;
  const level = effect?.parameters.level ?? action.target_level ?? action.level;
  if (level !== 1)
    return null;
  const building = action.building_key || action.building;
  if (!nonempty(building) || /^\d+$/.test(building.trim()))
    return "construction_building_not_identified";
  const name = building.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  if (!/^(deposito|warehouse)(?:[\s_#-]+\d+)?$/.test(name))
    return null;
  const city = effect?.origin_id ?? action.city_id, position = String(effect?.target_id ?? action.position ?? "");
  const proof = ctx.storage_preflight?.[city];
  if (!/^\d+$/.test(position) || !nonempty(proof?.evidence_ref) || proof.complete !== true ||
    ![proof.built_positions, proof.pending_positions].every(items => Array.isArray(items) && items.every(p => typeof p === "string" && /^\d+$/.test(p))))
    return "storage_inventory_not_verified";
  let observed;
  try {
    observed = instant(proof.observed_at);
  }
  catch {
    return "storage_inventory_not_verified";
  }
  if (observed > now || now - observed > maxAge)
    return "storage_inventory_stale";
  const occupied = new Set([...proof.built_positions, ...proof.pending_positions].map(Number));
  if (occupied.has(Number(position)))
    return "storage_position_already_committed";
  const exception = ctx.storage_policy?.manual_exceptions?.[city];
  const limit = Number.isSafeInteger(exception) && exception > 4 ? exception : 4;
  if (limit > 4 && !has(basis, "note:ops-config-v1"))
    return "storage_exception_not_verified";
  return occupied.size >= limit ? "storage_limit_reached" : null;
}
function sessionIssue(session, decision, id, now, maxAge) {
  if (session?.adapter_id !== id || session.can_dispatch !== true)
    return "interactive_session_unavailable";
  if (session.account_id !== decision.account_id || session.world !== decision.world)
    return "game_session_identity_mismatch";
  if (!nonempty(session.evidence_ref) || !nonempty(session.observed_at))
    return "game_session_evidence_missing";
  let at;
  try {
    at = instant(session.observed_at);
  }
  catch {
    return "invalid_game_session_date";
  }
  return at > now || now - at > maxAge ? "game_session_evidence_stale" : null;
}
export function preflightDecision(snapshot, decision, ctx, time, maxAgeMinutes) {
  if (decision?.kind !== "decision" || decision.producer !== "operativo-arbitraje")
    fail("arbitrated_decision_required");
  const plan = checkPlan(snapshot, decision, decision.created_at);
  if (!plan.valid)
    fail("invalid_decision: " + plan.errors.join(", "));
  const now = instant(time), d = decision.data, s = snapshot.data;
  if (now < instant(decision.created_at))
    fail("decision_not_yet_valid");
  if (now >= instant(d.expires_at))
    fail("decision_expired");
  if (ctx.decision_id !== decision.id || ctx.account_id !== decision.account_id || ctx.world !== decision.world)
    fail("execution_context_mismatch");
  const expected = { ...d.basis_revisions }, stateKey = "note:ops-state-v1";
  if (!record(ctx.current_revisions) || Object.values(ctx.current_revisions).some(n => !Number.isSafeInteger(n) || n < 0))
    fail("invalid_execution_context: current_revisions");
  if (!has(expected, stateKey))
    fail("state_revision_missing");
  if (ctx.expected_state_revision != null) {
    if (!has(expected, stateKey) || !Number.isSafeInteger(ctx.expected_state_revision) || ctx.expected_state_revision <= expected[stateKey])
      fail("invalid_state_revision");
    expected[stateKey] = ctx.expected_state_revision;
  }
  if (Object.entries(expected).some(([k, n]) => ctx.current_revisions[k] !== n))
    fail("revision_conflict");
  const mode = ctx.execution_mode ?? "manual";
  const adapter = registry.adapters.find(a => a.execution_mode === mode);
  if (!adapter || !["available", "conditional"].includes(adapter.status) || !adapter.capabilities.includes("dispatch"))
    fail("unsupported_execution_mode");
  const minutes = maxAgeMinutes ?? registry.defaults.execution_max_age_minutes;
  if (!Number.isFinite(minutes) || minutes <= 0)
    fail("invalid_freshness_limit");
  const maxAge = Math.min(minutes, s.max_age_minutes) * 60000;
  const sessionProblem = adapter.status === "conditional" ? sessionIssue(ctx.game_session, decision, adapter.id, now, maxAge) : null;
  const access = sessionProblem ? { status: "blocked", reason: sessionProblem } : { status: adapter.status === "conditional" ? "verified" : "not_required" };
  const authorized = checkedIds(ctx.authorized_action_ids, "authorized_action_ids"), known = new Set(d.actions.map(a => a.id));
  const confirmed = new Set([...s.confirmed_action_ids, ...checkedIds(ctx.confirmed_action_ids, "confirmed_action_ids")]);
  const issued = new Set([...s.issued_idempotency_keys, ...checkedIds(ctx.dispatched_idempotency_keys, "dispatched_idempotency_keys")]);
  if ([...authorized].some(id => !known.has(id)))
    fail("authorization_outside_decision");
  const checks = ctx.verified_preconditions ?? {}, specific = ctx.specific_authorizations ?? {};
  if (!record(checks) || Object.keys(checks).some(id => !known.has(id)))
    fail("invalid_execution_context: verified_preconditions");
  for (const values of Object.values(checks))
    checkedIds(values, "verified_preconditions");
  if (!record(specific) || Object.entries(specific).some(([id, ref]) => !known.has(id) || !nonempty(ref)))
    fail("invalid_execution_context: specific_authorizations");
  const index = priorIndex(ctx.prior_attempts, decision);
  for (const prior of ctx.prior_attempts ?? [])
    if (openAttempts.has(prior.status))
      issued.add(prior.idempotency_key);
  let next_action = null;
  const actions = d.actions.map(action => {
    const id = action.id, effect = orderEffect(action, decision.account_id, decision.world), matches = index?.get(effect) ?? [];
    const dependencies = action.depends_on.filter(dep => !confirmed.has(dep));
    const observedKeys = Object.keys(action.claims).filter(k => action.claims[k] > 0)
      .flatMap(k => merchantKeys.includes(k) ? merchantKeys.filter(alias => has(s.budgets, alias)) : [k]);
    const stale = [...new Set(observedKeys.filter(k => now - instant(s.budgets[k].observed_at) > maxAge))];
    const unmet = action.preconditions.filter(check => !checks[id]?.includes(check));
    let state, reasons = [];
    if (confirmed.has(id))
      state = "confirmed";
    else if (issued.has(action.idempotency_key)) {
      state = "reconcile";
      reasons = ["previous_handoff_or_dispatch"];
    }
    else if (matches.length) {
      state = "reconcile";
      reasons = ["equivalent_order_pending"];
    }
    else if (action.approval_requirement && (!specific[id] || !authorized.has(id))) {
      state = "awaiting_specific_authorization";
      reasons = [action.approval_requirement];
    }
    else if (!authorized.has(id))
      state = "awaiting_authorization";
    else if (effect && !index) {
      state = "awaiting_evidence";
      reasons = ["prior_attempts_not_loaded"];
    }
    else if (dependencies.length) {
      state = "waiting_dependency";
      reasons = dependencies;
    }
    else if (stale.length) {
      state = "stale_budget";
      reasons = stale;
    }
    else if (unmet.length) {
      state = "awaiting_evidence";
      reasons = unmet;
    }
    else if (sessionProblem) {
      state = "adapter_unavailable";
      reasons = [sessionProblem];
    }
    else {
      const storage = operationOf(action) === "upgrade_building" ? storageConstructionIssue(action, ctx, d.basis_revisions, now, maxAge) : null;
      const review = diplomaticReview(snapshot, action, now);
      const alliance = allianceIssue(snapshot, action, now);
      if (storage) {
        state = "awaiting_evidence";
        reasons = [storage];
      }
      else if (review.status !== "clear") {
        state = "diplomacy_" + review.status;
        reasons = review.reasons;
      }
      else if (alliance) {
        state = "awaiting_evidence";
        reasons = [alliance];
      }
      else {
        state = "ready";
        next_action ??= action;
      }
    }
    return { action_id: id, state, reasons, ...(effect ? { order_effect_key: effect } : {}), ...(matches.length ? { matching_attempt_keys: matches.slice().sort() } : {}),
      ...(state.includes("authorization") ? { claims: action.claims } : {}) };
  });
  return { valid: true, decision_id: decision.id, expected_revision: ctx.current_revisions[stateKey] ?? null, execution_mode: mode, adapter_id: adapter.id,
    game_access: access, next_action, actions, game_action_executed: false };
}
export function preflight(snapshot, decision, actionId, options) {
  const result = preflightDecision(snapshot, decision, options.context, options.now, options.max_age_minutes);
  const review = result.actions.find(row => row.action_id === actionId);
  if (!review)
    fail("action_outside_decision");
  return { verdict: review.state, errors: review.reasons, action: decision.data.actions.find(a => a.id === actionId),
    ...(review.order_effect_key ? { order_effect_key: review.order_effect_key } : {}), game_action_executed: false };
}
export function verifyReceipt(decision, receipt, previous = null) {
  validateDocument(decision);
  if (decision.kind !== "decision" || decision.producer !== "operativo-arbitraje")
    fail("arbitrated_decision_required");
  function bind(doc) {
    validateDocument(doc);
    if (doc.kind !== "receipt" || doc.producer !== "operativo-ejecucion")
      fail("executor_receipt_required");
    const action = decision.data.actions.find(a => a.id === doc.data.action_id && a.idempotency_key === doc.data.idempotency_key);
    if (!action || doc.account_id !== decision.account_id || doc.world !== decision.world || doc.data.decision_id !== decision.id)
      fail("receipt_action_mismatch");
    return action;
  }
  const action = bind(receipt), d = receipt.data, observed = instant(d.observed_at), created = instant(decision.created_at);
  if (observed < created || observed > instant(receipt.created_at))
    fail("invalid_evidence_date");
  if (d.status !== "unknown" && !d.evidence_refs.length)
    fail("evidence_required");
  const stages = d.milestones ?? {};
  if (Object.keys(stages).length) {
    const op = operationOf(action), transport = op === "transport_goods", terminal = transport ? "delivered" : "completed";
    const allowed = transport ? ["loading", "sailing", "delivered", "returned"] : op === "upgrade_building" ? ["queued", "started", "completed"] : ["started", "completed"];
    if (Object.keys(stages).some(key => !allowed.includes(key)))
      fail("milestone_action_mismatch");
    for (const stage of Object.values(stages))
      if (instant(stage.observed_at) < created || instant(stage.observed_at) > observed)
        fail("invalid_milestone_date");
    if (has(stages, terminal) !== (d.status === "confirmed") || d.status === "unknown")
      fail("receipt_milestone_status_mismatch");
  }
  if (previous) {
    bind(previous);
    const old = previous.data;
    if (old.action_id !== d.action_id || old.execution_mode !== d.execution_mode || (old.cycle_id && old.cycle_id !== d.cycle_id))
      fail("receipt_history_mismatch");
    if (observed < instant(old.observed_at))
      fail("older_evidence");
    if ((["confirmed", "failed"].includes(old.status) && old.status !== d.status) || (old.status === "issued" && d.status === "unknown"))
      fail("receipt_regression");
    if (Object.entries(old.milestones ?? {}).some(([k, v]) => canonical(stages[k]) !== canonical(v)))
      fail("receipt_milestone_regression");
  }
  return { valid: true, action_id: d.action_id, status: d.status, changed: !previous || canonical(previous.data) !== canonical(d) };
}
