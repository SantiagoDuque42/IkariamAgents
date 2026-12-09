import {createHash} from "node:crypto";
import {byAction, fail, query, rows, scope} from "./turn-storage.mjs";
import {operationAliases} from "../../plugin-src/skills/operativo-orquestador/scripts/kernel/executor.mjs";

// A proof submitted again after later milestones must not change the now-current action.
export function proofKey(input) {
  const identity = [input.status, input.evidence_ref, input.milestone ?? null,
    input.observed_at ? new Date(input.observed_at).toISOString() : null];
  return createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

export function evidenceStored(db, ids, turnId, actionId, key) {
  return query(db, "SELECT 1 FROM icariam_turn_evidence WHERE "+byAction+" AND proof_key=?",
    ...ids, turnId, actionId, key).first();
}

export function insertEvidence(db, ids, turn, input, key, observed) {
  return query(db, `INSERT INTO icariam_turn_evidence
    (owner_id,account_id,turn_id,action_id,sequence,proof_key,status,evidence_ref,observed_at,milestone)
    VALUES(?,?,?,?,?,?,?,?,?,?)`, ...ids, turn.turn_id, input.action_id, turn.revision+1, key,
    input.status, input.evidence_ref, observed, input.milestone ?? null);
}

export async function evidencePage(db, ids, turnId, input) {
  const cap = input.limit ?? 5;
  if (input.after && !/^[1-9]\d{0,14}$/.test(input.after)) fail("invalid_input", "El cursor de evidencias debe ser la secuencia devuelta.");
  const proofs = await rows(db, `SELECT sequence,status,evidence_ref,observed_at,milestone FROM icariam_turn_evidence
    WHERE ${byAction} AND sequence<? ORDER BY sequence DESC LIMIT ?`, ...ids, turnId,
    input.action_id, input.after ? Number(input.after) : Number.MAX_SAFE_INTEGER, cap+1);
  return {evidence:proofs.slice(0,cap), next_after:proofs.length>cap ? String(proofs[cap-1].sequence) : null};
}

// Old v1 proposals can describe a side effect only in prose. Until its receipt is
// reconciled, the same operation at a compatible origin could be the same dispatch.
export function ambiguousPredecessor(db, ids, action, effectKey, snapshotAt) {
  const origin = action.order_effect?.origin_id ?? action.city_id ?? null;
  const previousOrigin = "COALESCE(json_extract(payload,'$.action.order_effect.origin_id'),json_extract(payload,'$.action.city_id'))";
  return query(db, `SELECT turn_id,action_id,status FROM icariam_turn_actions WHERE ${scope}
    AND (status IN ('manual_pending','dispatch_pending','issued','unknown') OR (status='confirmed' AND updated_at>=?))
    AND (effect_key IS NULL OR ? IS NULL) AND json_extract(payload,'$.action.action_type') IN (SELECT value FROM json_each(?))
    AND (${previousOrigin} IS NULL OR ? IS NULL OR ${previousOrigin}=?) ORDER BY updated_at DESC LIMIT 1`,
    ...ids, snapshotAt, effectKey, JSON.stringify(operationAliases(action.action_type)), origin, origin).first();
}
