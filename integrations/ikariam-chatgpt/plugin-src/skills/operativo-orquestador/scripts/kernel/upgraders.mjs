import { createHash } from "node:crypto";
import { canonical, fail, nonempty, record, validateDocument } from "./contracts.mjs";
const transient = new Set(["timestamp", "created_at", "updated_at", "cycle_id", "request_id", "trace_id", "attempt", "retry_count", "idempotency_key", "action_id", "receipt_id", "observed_at", "run_id"]);
const materialKinds = new Set(["account", "city", "army", "fleet", "research", "trade", "message"]);
const defaults = { max_steps_without_progress: 20, same_failure_limit: 2, same_operation_limit: 3, history_window: 6 };
function stable(value) {
  if (Array.isArray(value))
    return value.map(stable);
  if (record(value))
    return Object.fromEntries(Object.entries(value).filter(([k]) => !transient.has(k)).map(([k, v]) => [k, stable(v)]));
  if (typeof value === "number" && !Number.isFinite(value))
    fail("non_finite_number");
  return value;
}
export function fingerprint(value) {
  return createHash("sha256").update(canonical(stable(value))).digest("hex");
}
export function progressKey(revisions) {
  if (!record(revisions))
    fail("invalid_material_revision");
  const material = Object.fromEntries(Object.entries(revisions).filter(([k]) => materialKinds.has(k.split(":")[0])));
  if (Object.values(material).some(n => !Number.isSafeInteger(n) || n < 0))
    fail("invalid_material_revision");
  return fingerprint(material);
}
function scopeOf(doc) { return [doc.account_id, doc.world, doc.data.module_id]; }
function requireDoc(doc, kind, scope) {
  validateDocument(doc);
  if (doc.kind !== kind)
    fail("wrong_upgrader_kind");
  if (canonical(scopeOf(doc)) !== canonical(scope))
    fail("upgrader_scope_mismatch");
}
function envelope(kind, id, module, account, world, now, data) {
  return validateDocument({ schema_version: "1.0.0", kind, id, account_id: account, world, created_at: now, producer: module, data: { module_id: module, ...data } });
}
export function newDebugger(module, account, world, now) {
  return envelope("debugger_state", "debugger-" + module, module, account, world, now, {
    status: "ready", progress_key: "none", steps_without_progress: 0, history: [], reason: "", used_learning_case_ids: [],
  });
}
export function debuggerStep(state, options) {
  requireDoc(state, "debugger_state", options.scope);
  const policy = Object.fromEntries(Object.keys(defaults).map(k => [k, options.policy?.[k] ?? defaults[k]]));
  if (Object.values(policy).some(n => !Number.isSafeInteger(n) || n < 1) || policy.history_window < 3 || policy.history_window > 64)
    fail("invalid_debugger_policy");
  const doc = structuredClone(state), d = doc.data;
  if (d.status === "reconciliation_required" && !(Array.isArray(options.resolution_evidence) && options.resolution_evidence.length && options.resolution_evidence.every(nonempty)))
    return doc;
  const progress = progressKey(options.material_revisions);
  if (d.status === "paused" && progress === d.progress_key)
    return doc;
  if (d.status === "reconciliation_required") {
    d.status = "ready";
    d.reason = "";
  }
  if (progress !== d.progress_key)
    Object.assign(d, { progress_key: progress, steps_without_progress: 0, history: [], status: "ready", reason: "" });
  const op = fingerprint({ operation: options.operation, parameters: options.parameters }), history = d.history, error = options.error_code ?? "none";
  const oscillation = history.length >= 2 && history.at(-2).operation_key === op && history.at(-1).operation_key !== op;
  history.push({ operation_key: op, progress_key: progress, error_code: error });
  d.steps_without_progress++;
  let reason = "";
  if (options.outcome_unknown) {
    d.status = "reconciliation_required";
    reason = "outcome_unknown";
  }
  else if (oscillation)
    reason = "oscillation";
  else if (error !== "none" && history.filter(row => row.operation_key === op && row.error_code === error).length >= policy.same_failure_limit)
    reason = "repeated_error";
  else if (history.filter(row => row.operation_key === op).length >= policy.same_operation_limit)
    reason = "no_progress";
  else if (d.steps_without_progress >= policy.max_steps_without_progress)
    reason = "step_limit";
  if (reason) {
    d.reason = reason;
    if (d.status !== "reconciliation_required")
      d.status = "paused";
  }
  d.history = history.slice(-policy.history_window);
  return validateDocument(doc);
}
export function newLearningCase(module, account, world, { incident, error_code, question, proposed_rule, rule_kind, now }) {
  const key = fingerprint({ module_id: module, account_id: account, world, incident, error_code });
  return envelope("learning_case", "learning-" + key.slice(0, 24), module, account, world, now, {
    incident_key: key, error_code, question, proposed_rule, rule_kind, status: "pending_user", asked: false, user_answer: "", evidence_refs: [],
  });
}
export function resumeAfterLearning(state, caseDoc, { scope }) {
  requireDoc(state, "debugger_state", scope);
  requireDoc(caseDoc, "learning_case", scope);
  if (state.data.status === "reconciliation_required")
    fail("reconciliation_required");
  if (state.data.status !== "paused" || caseDoc.data.status !== "applied")
    fail("applied_correction_required");
  const used = state.data.used_learning_case_ids ?? [];
  if (used.includes(caseDoc.id))
    fail("learning_case_already_used");
  const doc = structuredClone(state);
  Object.assign(doc.data, { status: "ready", reason: "", history: [], steps_without_progress: 0, used_learning_case_ids: [...used, caseDoc.id] });
  return validateDocument(doc);
}
export function shouldAsk(caseDoc, { scope, existing_cases }) {
  requireDoc(caseDoc, "learning_case", scope);
  if (caseDoc.data.status !== "pending_user" || caseDoc.data.asked)
    return false;
  return !existing_cases.some(other => {
    validateDocument(other);
    if (other.kind !== "learning_case")
      fail("wrong_upgrader_kind");
    return canonical(scopeOf(other)) === canonical(scope) && other.data.incident_key === caseDoc.data.incident_key &&
      (other.data.asked || other.data.status !== "pending_user");
  });
}
export function markAsked(caseDoc, { scope }) {
  requireDoc(caseDoc, "learning_case", scope);
  if (caseDoc.data.status !== "pending_user")
    fail("learning_case_not_pending");
  const doc = structuredClone(caseDoc);
  doc.data.asked = true;
  return doc;
}
export function answerLearning(caseDoc, { scope, answer, accepted, corrected_rule }) {
  requireDoc(caseDoc, "learning_case", scope);
  if (caseDoc.data.status !== "pending_user")
    fail("learning_case_not_pending");
  if (!nonempty(answer))
    fail("user_answer_required");
  if (typeof accepted !== "boolean")
    fail("explicit_learning_decision_required");
  if (corrected_rule != null && !nonempty(corrected_rule))
    fail("invalid_corrected_rule");
  const doc = structuredClone(caseDoc);
  doc.data.user_answer = answer;
  doc.data.status = accepted ? "answered" : "rejected";
  if (accepted && corrected_rule != null)
    doc.data.proposed_rule = corrected_rule.trim();
  return validateDocument(doc);
}
export function applyLearning(caseDoc, { scope, verification_refs }) {
  requireDoc(caseDoc, "learning_case", scope);
  if (caseDoc.data.status !== "answered")
    fail("user_answer_required");
  const refs = [...new Set(verification_refs ?? [])];
  if (caseDoc.data.rule_kind === "mechanic" && !refs.length)
    fail("mechanic_verification_required");
  const doc = structuredClone(caseDoc);
  Object.assign(doc.data, { status: "applied", evidence_refs: refs });
  return validateDocument(doc);
}
