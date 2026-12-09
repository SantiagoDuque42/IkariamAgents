import { canonical, fail, has, instant, mapAmounts, nonempty, record, validateDocument } from "./contracts.mjs";
import { actionErrors, budgetErrors, checkPlan, spendable, merchantKeys, merchantKey, portfolioClaims, shipCount } from "./feasibility.mjs";
const quotaKey = mission => "\u0000quota:" + mission;
const searchLimit = 50000;
function assessmentValue(assessment, now) {
  if (!record(assessment))
    fail("assessment_missing");
  if (!nonempty(assessment.reason) || !Array.isArray(assessment.evidence_refs) || !assessment.evidence_refs.length || !assessment.evidence_refs.every(nonempty))
    fail("assessment_without_evidence");
  const { impact, delay_cost, opportunity_cost, latest_start_at, exclusive_group } = assessment;
  const value = impact + delay_cost - opportunity_cost;
  if (![impact, delay_cost, opportunity_cost].every(n => Number.isFinite(n) && n >= 0) || !Number.isFinite(value))
    fail("assessment_incomparable");
  if (latest_start_at != null && instant(latest_start_at) <= now)
    fail("opportunity_expired");
  if (exclusive_group != null && !nonempty(exclusive_group))
    fail("invalid_exclusive_group");
  return value;
}
function compare(a, b) {
  for (let i = 0; i < a.length; i++)
    if (a[i] !== b[i])
      return a[i] < b[i] ? -1 : 1;
  return 0;
}
function dependencyOrder(candidates) {
  const remaining = new Set(candidates.keys()), ready = new Set(), order = [];
  while (remaining.size) {
    let next;
    for (const id of remaining) {
      const row = candidates.get(id);
      if (row.dependencies.every(dep => ready.has(dep)) && (!next || compare(row.priority, next.priority) < 0))
        next = row;
    }
    if (!next)
      break;
    const id = next.action.id;
    remaining.delete(id);
    ready.add(id);
    order.push(next);
  }
  return { order, remaining };
}
function extend(portfolio, candidate, available) {
  const { action, assessment, dependencies, claims } = candidate;
  if (!dependencies.every(id => portfolio.ids.has(id)) || portfolio.keys.has(action.idempotency_key) ||
    (assessment.exclusive_group && portfolio.groups.has(assessment.exclusive_group)))
    return null;
  const spent = mapAmounts(portfolio.spent, claims);
  if (Object.entries(spent).some(([resource, total]) => total > available[resource] + 1e-9))
    return null;
  return {
    ids: new Set([...portfolio.ids, action.id]), keys: new Set([...portfolio.keys, action.idempotency_key]),
    groups: assessment.exclusive_group ? new Set([...portfolio.groups, assessment.exclusive_group]) : portfolio.groups,
    spent, value: portfolio.value + candidate.value,
  };
}
function selectPortfolio(order, available) {
  const upper = new Array(order.length + 1).fill(0);
  for (let i = order.length - 1; i >= 0; i--)
    upper[i] = upper[i + 1] + Math.max(0, order[i].value);
  let best = { ids: new Set(), keys: new Set(), groups: new Set(), spent: {}, value: 0 };
  const stack = [[0, best]];
  let visited = 0;
  while (stack.length && visited++ < searchLimit) {
    const [i, portfolio] = stack.pop();
    if (portfolio.value > best.value)
      best = portfolio;
    if (i === order.length || portfolio.value + upper[i] <= best.value)
      continue;
    stack.push([i + 1, portfolio]);
    const added = extend(portfolio, order[i], available);
    if (added)
      stack.push([i + 1, added]);
  }
  for (const candidate of order) {
    if (candidate.assessment.local_opportunity === true && !best.ids.has(candidate.action.id) && candidate.value >= 0)
      best = extend(best, candidate, available) ?? best;
  }
  return { best, optimal: stack.length === 0 };
}
export function arbitrate(snapshot, request, time) {
  validateDocument(snapshot);
  const now = instant(time), s = snapshot.data;
  if (snapshot.kind !== "snapshot")
    fail("wrong_contract_kind");
  if (instant(snapshot.created_at) > now)
    fail("future_snapshot");
  if (!record(request) || !Array.isArray(request.proposals) || !record(request.assessments))
    fail("invalid_arbitration_request");
  if (instant(request.expires_at) <= now)
    fail("decision_expired");
  const available = Object.assign(Object.create(null), Object.fromEntries(Object.entries(s.budgets).map(([k, b]) => [k, spendable(b)])));
  const fleet = merchantKeys.filter(k => has(available, k)).map(k => available[k]);
  if (fleet.length)
    available[merchantKey] = Math.min(...fleet);
  const quotas = request.merchant_quotas;
  if (quotas != null) {
    if (!record(quotas) || Object.entries(quotas).some(([k, n]) => !k || !Number.isSafeInteger(n) || n < 0) ||
      Object.values(quotas).reduce((a, b) => a + b, 0) > Math.max(0, fleet.length ? Math.min(...fleet) : 0))
      fail("invalid_merchant_quotas");
    for (const [mission, quota] of Object.entries(quotas))
      available[quotaKey(mission)] = quota;
  }
  const actions = new Map(), rejected = new Map(), ignored = [];
  for (const proposal of request.proposals) {
    try {
      validateDocument(proposal);
      if (proposal.kind !== "proposal")
        fail("wrong_contract_kind");
      if (["account_id", "world", "schema_version"].some(key => proposal[key] !== snapshot[key]) ||
        proposal.data.snapshot_id !== snapshot.id || instant(proposal.created_at) < instant(snapshot.created_at) || instant(proposal.created_at) > now)
        fail("proposal_outside_snapshot");
    }
    catch (error) {
      ignored.push({ proposal_id: proposal?.id ?? null, reason: error.message });
      continue;
    }
    for (const action of proposal.data.alternatives) {
      if (actions.has(action.id) && canonical(actions.get(action.id)) !== canonical(action))
        rejected.set(action.id, "conflicting_proposals: " + action.id);
      actions.set(action.id, action);
    }
  }
  if (actions.size > 256)
    fail("arbitration_candidate_limit");
  const candidates = new Map();
  for (const [id, action] of actions) {
    if (rejected.has(id))
      continue;
    const errors = [...actionErrors(snapshot, action, now), ...budgetErrors(action.claims, s.budgets, now, s.max_age_minutes)];
    const assessment = request.assessments[id], claims = portfolioClaims(action.claims);
    let value;
    try {
      value = assessmentValue(assessment, now);
      const ships = shipCount(claims), mission = assessment.merchant_mission_id;
      if (quotas != null && ships > 0) {
        if (!nonempty(mission) || !has(quotas, mission) || !Number.isInteger(ships) || ships > quotas[mission])
          fail("merchant_quota_exceeded");
        claims[quotaKey(mission)] = ships;
      }
      if (assessment.local_opportunity === true && (action.domain !== "construction" || !action.city_id || !Object.keys(claims).length ||
        Object.keys(claims).some(resource => !resource.startsWith("city:" + action.city_id + ":"))))
        fail("invalid_local_opportunity");
    }
    catch (error) {
      errors.push(error.message);
    }
    if (errors.length) {
      rejected.set(id, errors.join(", "));
      continue;
    }
    candidates.set(id, {
      action, assessment, value, claims, dependencies: action.depends_on.filter(dep => !s.confirmed_action_ids.includes(dep)),
      priority: [-assessment.delay_cost, assessment.latest_start_at ? instant(assessment.latest_start_at) : Infinity, -value, id],
    });
  }
  const { order, remaining } = dependencyOrder(candidates);
  for (const id of remaining)
    rejected.set(id, "dependency_not_ready: " + id);
  const { best, optimal } = selectPortfolio(order, available);
  const chosen = new Map([...candidates].filter(([id]) => best.ids.has(id)));
  for (const candidate of [...order].reverse())
    if (chosen.has(candidate.action.id)) {
      for (const id of candidate.dependencies) {
        const prerequisite = chosen.get(id);
        if (compare(candidate.priority, prerequisite.priority) < 0)
          prerequisite.priority = candidate.priority;
      }
    }
  const prioritized = dependencyOrder(chosen).order;
  const claims = mapAmounts(...prioritized.map(row => row.action.claims));
  const assigned = Object.create(null);
  for (const { action, assessment } of prioritized) {
    const mission = assessment.merchant_mission_id;
    if (typeof mission === "string")
      assigned[mission] = (assigned[mission] ?? 0) + shipCount(action.claims);
  }
  for (const row of order) {
    const { action, assessment } = row;
    if (best.ids.has(action.id))
      continue;
    const mission = assessment.merchant_mission_id;
    let reason;
    if (row.dependencies.some(id => !best.ids.has(id)))
      reason = "dependency_not_selected";
    else if (best.keys.has(action.idempotency_key) || best.groups.has(assessment.exclusive_group))
      reason = "exclusive_alternative_selected";
    else if (quotas && shipCount(action.claims) > 0 && (assigned[mission] ?? 0) + shipCount(action.claims) > quotas[mission])
      reason = "merchant_quota_exceeded";
    else
      reason = budgetErrors(mapAmounts(claims, action.claims), s.budgets, now, s.max_age_minutes).join(", ") || "portfolio_preferred";
    rejected.set(action.id, reason);
  }
  const expires = prioritized.reduce((expiry, row) => {
    const latest = row.assessment.latest_start_at;
    return latest && instant(latest) < instant(expiry) ? latest : expiry;
  }, request.expires_at);
  const decision = {
    kind: "decision", producer: "operativo-arbitraje", id: request.id, created_at: time,
    schema_version: snapshot.schema_version, account_id: snapshot.account_id, world: snapshot.world,
    data: { snapshot_id: snapshot.id, basis_revisions: { ...s.revisions }, objective: request.objective, expires_at: expires,
      status: chosen.size ? "selected" : "blocked", actions: prioritized.map(row => row.action),
      rejected: [...rejected.keys()].sort().map(id => ({ action_id: id, reason: rejected.get(id) })) },
  };
  if (chosen.size) {
    const check = checkPlan(snapshot, decision, time);
    if (!check.valid)
      return check;
  }
  else
    validateDocument(decision);
  return { valid: true, decision, selected_assessments: Object.fromEntries(prioritized.map(row => [row.action.id, row.assessment])),
    ignored_proposals: ignored, next_action_id: prioritized[0]?.action.id ?? null, claims, portfolio_value: best.value,
    optimal_for_estimates: optimal, ...(quotas ? { merchant_assigned: assigned, merchant_quotas: quotas } : {}), game_action_executed: false };
}
