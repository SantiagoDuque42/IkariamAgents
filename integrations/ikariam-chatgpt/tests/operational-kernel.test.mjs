import test from "node:test";
import assert from "node:assert/strict";
import example from "../plugin-src/skills/operativo-orquestador/references/ejemplo-ciclo.json" with { type: "json" };
import { arbitrate, checkPlan, preflight, verifyReceipt, orderEffect, fingerprint, validateDocument } from "../lib/icariam/operational-kernel.mjs";
const doc = kind => structuredClone(example.documents.find(d => d.kind === kind));
function execution() {
  const snapshot = doc("snapshot"), decision = doc("decision"), action = decision.data.actions[0];
  const context = { decision_id: decision.id, account_id: decision.account_id, world: decision.world,
    current_revisions: snapshot.data.revisions, authorized_action_ids: [action.id], confirmed_action_ids: [],
    dispatched_idempotency_keys: [], specific_authorizations: {}, verified_preconditions: { [action.id]: action.preconditions },
    prior_attempts: [], execution_mode: "manual" };
  const evaluate = () => preflight(snapshot, decision, action.id, { now: example.now, context });
  return { snapshot, decision, action, context, evaluate };
}
test("legacy digests remain usable across the Worker and old dispatch ledgers", () => {
  assert.equal(orderEffect({ action_type: "upgrade_building", order_effect: { origin_id: "isla-I", target_id: "9", parameters: { level: 7 } } }, "café", "Mundo😀"), "9323a8f4c333bc78193005d2bafb10b4e857f454fdfeedcd7fa5ee06a0fd89ca");
  assert.equal(fingerprint({ target: { id: "Órbita" }, request_id: "omitted" }), "77832f9b193c52849fe6281232dacd04d89c3c8502960bc33879887ecb5cff7d");
});
test("reopening a decision cannot prepare an equivalent uncertain order under a new ID", () => {
  const { action, decision, context, evaluate } = execution();
  action.order_effect = { target_id: "9", parameters: { level: 7 } };
  assert.equal(evaluate().verdict, "ready");
  context.prior_attempts = [{ idempotency_key: "last-cycle", status: "unknown", order_effect_key: orderEffect(action, decision.account_id, decision.world) }];
  assert.equal(evaluate().verdict, "reconcile");
  context.prior_attempts[0].status = "failed_no_effect";
  assert.equal(evaluate().verdict, "ready");
  context.execution_mode = "authorized_adapter";
  assert.equal(evaluate().verdict, "adapter_unavailable");
});
test("depot preflight demands an observed free parcel and includes queued buildings", () => {
  const { action, context, evaluate } = execution();
  action.order_effect = { target_id: "12", parameters: { level: 1 } };
  action.building_key = "Depósito";
  assert.equal(evaluate().errors[0], "storage_inventory_not_verified");
  context.storage_preflight = { [action.city_id]: { complete: true, built_positions: ["1", "2"], pending_positions: ["3", "4"],
      evidence_ref: "fixture-city-and-queue", observed_at: example.now } };
  assert.equal(evaluate().errors[0], "storage_limit_reached");
  context.storage_preflight[action.city_id].pending_positions.pop();
  assert.equal(evaluate().verdict, "ready");
  context.verified_preconditions = {};
  assert.equal(evaluate().verdict, "awaiting_evidence");
});
test("all historical fleet spellings use a single pool in the portfolio and preflight", () => {
  const { snapshot, decision, action, context } = execution();
  const proposal = doc("proposal"), legacy = "global:ships:merchant", current = "account:merchant_ships";
  const budget = { ...Object.values(snapshot.data.budgets)[0], observed_quantity: 10, reserved_quantity: 0, floor_quantity: 0 };
  snapshot.data.budgets = { "account:merchant-ships": budget };
  const candidate = (id, key) => ({ ...action, id, idempotency_key: id, claims: { [key]: 6 } });
  const assessment = { reason: "Fixture de flota", evidence_refs: ["flota"], impact: 5, delay_cost: 1, opportunity_cost: 0 };
  const [a, b] = [candidate("a", current), candidate("b", legacy)];
  proposal.data.alternatives = [a, b];
  const request = { id: "decision-portfolio", objective: "Comparar", expires_at: decision.data.expires_at, proposals: [proposal], assessments: { a: assessment, b: assessment } };
  const result = arbitrate(snapshot, request, example.now);
  assert.equal(result.optimal_for_estimates, true);
  assert.equal(result.decision.data.actions.length, 1);
  assert.match(result.decision.data.rejected[0].reason, /budget_conflict/);
  decision.data.actions = [a, b];
  assert.ok(checkPlan(snapshot, decision, example.now).errors.some(e => e.startsWith("budget_conflict")));
  context.decision_id = result.decision.id;
  context.authorized_action_ids = ["a"];
  context.verified_preconditions = { a: a.preconditions };
  assert.equal(preflight(snapshot, result.decision, "a", { now: example.now, context }).verdict, "ready");
});
test("receipt progress preserves completed milestones and binds proofs to the original action", () => {
  const { decision } = execution();
  const receipt = doc("receipt"), later = structuredClone(receipt);
  receipt.data.status = "issued";
  receipt.data.evidence_refs = ["queue"];
  receipt.data.milestones = { queued: { evidence_ref: "queue", observed_at: example.now } };
  assert.throws(() => verifyReceipt(decision, later, receipt), /receipt_regression/);
  later.data.status = "confirmed";
  later.data.evidence_refs = ["final"];
  later.data.milestones = { completed: { evidence_ref: "final", observed_at: example.now } };
  assert.throws(() => verifyReceipt(decision, later, receipt), /milestone_regression/);
  Object.assign(later.data.milestones, receipt.data.milestones);
  assert.equal(verifyReceipt(decision, later, receipt).changed, true);
  assert.equal(verifyReceipt(decision, later, later).changed, false);
  later.data.action_id = "another-action";
  assert.throws(() => verifyReceipt(decision, later), /receipt_action_mismatch/);
});
test("schema rejects an invalid calendar date, non-finite quantities, scope and unknown input keys", () => {
  const snapshot = doc("snapshot");
  snapshot.created_at = "2026-02-31T12:00:00Z";
  assert.throws(() => validateDocument(snapshot), /invalid_contract/);
  snapshot.created_at = example.now;
  snapshot.data.budgets.x = { observed_quantity: Infinity };
  assert.throws(() => validateDocument(snapshot), /non_finite/);
  delete snapshot.data.budgets.x;
  snapshot.data.unknown = true;
  assert.throws(() => validateDocument(snapshot), /invalid_contract/);
});
