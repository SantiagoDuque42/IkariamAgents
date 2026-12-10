"""Validate an arbitrated Ikariam order and bind its observed receipt."""
from __future__ import annotations

import argparse
from datetime import timedelta
from hashlib import sha256
import json
import math
from pathlib import Path
import re
import sys

ORCHESTRATOR = Path(__file__).resolve().parents[2] / "operativo-orquestador"
sys.path.insert(0, str(ORCHESTRATOR / "scripts"))

from diplomacy import assess
from storage_construction import storage_construction_issue
from operational_kernel import alliance_request_issue, check_plan, date, read_json, validate_document

STATE_RECORD = "note:ops-state-v1"
ARBITRATION = "operativo-arbitraje"
EXECUTOR = "operativo-ejecucion"
BUILD_OPERATIONS = {"queue_construction", "start_construction", "upgrade_building", "build", "construction"}
TRANSPORT_OPERATIONS = {"transport", "transport_goods", "send_resources"}
OPEN_ATTEMPTS = {"dispatch_pending", "manual_pending", "issued", "unknown"}
RESOLVED_ATTEMPTS = {"confirmed", "failed_no_effect", "cancelled_without_effect", "blocked_authorization"}
RESOURCES = ("wood", "wine", "marble", "crystal", "sulfur")


def identifiers(value, field):
    if not isinstance(value, list) or any(not isinstance(item, str) or not item for item in value):
        raise ValueError("invalid_execution_context: " + field)
    return set(value)


def current_basis(decision, context):
    basis = decision["data"]["basis_revisions"]
    current = context["current_revisions"]
    expected = dict(basis)
    if STATE_RECORD not in basis:
        raise ValueError("state_revision_missing")
    if "expected_state_revision" in context:
        # The caller must obtain this revision from its own confirmed CAS for
        # this decision. A fresh read alone cannot justify this override.
        previous_write = context["expected_state_revision"]
        if type(previous_write) is not int or previous_write <= basis[STATE_RECORD]:
            raise ValueError("invalid_state_revision")
        expected[STATE_RECORD] = previous_write
    if not isinstance(current, dict) or any(type(revision) is not int for revision in current.values()):
        raise ValueError("invalid_execution_context: current_revisions")
    if any(current.get(record) != revision for record, revision in expected.items()):
        raise ValueError("revision_conflict")


def require_arbitrated_decision(decision):
    if decision.get("kind") != "decision" or decision.get("producer") != ARBITRATION:
        raise ValueError("arbitrated_decision_required")


def order_operation(action):
    operation = action.get("action_type", action.get("type"))
    if operation in BUILD_OPERATIONS:
        return "upgrade_building"
    if operation in TRANSPORT_OPERATIONS:
        return "transport_goods"
    return operation


def order_effect(action, account_id, world):
    """Identify the effect without the turn, mutable quote or departure time."""
    operation = order_operation(action)
    if not operation:
        return None
    details = action.get("order_effect")
    origin = action.get("city_id", "")
    if details is not None:
        origin = details.get("origin_id", origin)
        target = details["target_id"]
        parameters = details["parameters"]
        if operation == "upgrade_building" and (
            not origin or not target.isdecimal() or parameters.keys() != {"level"}
            or type(parameters["level"]) is not int or parameters["level"] <= 0
        ):
            raise ValueError("invalid_construction_effect")
        if operation == "transport_goods" and (
            not origin or not parameters or parameters.keys() - set(RESOURCES)
            or any(type(amount) is not int or amount <= 0 for amount in parameters.values())
        ):
            raise ValueError("invalid_transport_effect")
    elif operation == "upgrade_building":
        position = action.get("position")
        level = action.get("target_level", action.get("level"))
        if not origin or type(position) is not int or type(level) is not int:
            return None
        target, parameters = str(position), {"level": level}
    elif operation == "transport_goods":
        target = action.get("destination_city_id")
        cargo = action.get("cargo", {})
        if not origin or not target or not isinstance(cargo, dict):
            return None
        parameters = {key: cargo[key] for key in RESOURCES if type(cargo.get(key)) is int and cargo[key] > 0}
        if not parameters:
            return None
    else:
        return None
    canonical = json.dumps([account_id, world, operation, origin, target, parameters],
                           ensure_ascii=True, separators=(",", ":"), sort_keys=True, allow_nan=False)
    return sha256(canonical.encode("ascii")).hexdigest()


def previous_attempts(context, decision):
    """Index the latest reconciled state of each prior order from this ledger."""
    history = context.get("prior_attempts")
    if history is None:
        return None
    if not isinstance(history, list):
        raise ValueError("invalid_execution_context: prior_attempts")
    account_id, world = decision["account_id"], decision["world"]
    attempts, seen = {}, set()
    for item in history:
        if not isinstance(item, dict):
            raise ValueError("invalid_execution_context: prior_attempts")
        if (item.get("account_id", account_id), item.get("world", world)) != (account_id, world):
            raise ValueError("prior_attempt_scope_mismatch")
        key, status = item.get("idempotency_key"), item.get("status")
        if not isinstance(key, str) or not key or key in seen or status not in OPEN_ATTEMPTS | RESOLVED_ATTEMPTS:
            raise ValueError("invalid_execution_context: prior_attempts")
        seen.add(key)
        if status in OPEN_ATTEMPTS:
            effect = item.get("order_effect_key")
            if effect is not None and (not isinstance(effect, str) or not re.fullmatch(r"[a-f0-9]{64}", effect)):
                raise ValueError("invalid_execution_context: order_effect_key")
            if isinstance(item.get("action"), dict):
                recovered = order_effect(item["action"], account_id, world)
                if recovered and effect and recovered != effect:
                    raise ValueError("prior_attempt_effect_mismatch")
                effect = recovered or effect
            if effect:
                attempts.setdefault(effect, []).append(key)
    return attempts


def specific_approvals(context, action_ids):
    approvals = context.get("specific_authorizations", {})
    if (
        not isinstance(approvals, dict)
        or approvals.keys() - action_ids
        or any(not isinstance(ref, str) or not ref.strip() for ref in approvals.values())
    ):
        raise ValueError("invalid_execution_context: specific_authorizations")
    return approvals


def game_session_issue(context, decision, adapter_id, now, max_age):
    session = context.get("game_session")
    if (
        not isinstance(session, dict)
        or session.get("adapter_id") != adapter_id
        or session.get("can_dispatch") is not True
    ):
        return "interactive_session_unavailable"
    if (session.get("account_id"), session.get("world")) != (decision["account_id"], decision["world"]):
        return "game_session_identity_mismatch"
    evidence = session.get("evidence_ref")
    if not isinstance(evidence, str) or not evidence.strip() or not isinstance(session.get("observed_at"), str):
        return "game_session_evidence_missing"
    try:
        observed_at = date(session["observed_at"])
    except ValueError:
        return "invalid_game_session_date"
    if not now - max_age <= observed_at <= now:
        return "game_session_evidence_stale"
    return None


def preflight(snapshot, decision, context, now, max_age_minutes=None):
    """Evaluate an immutable decision using the latest trusted ledger and evidence.

    Return the next eligible action. The caller must win the central CAS before
    dispatching it. This function does not persist, dispatch or grant authority.
    """
    require_arbitrated_decision(decision)
    plan = check_plan(snapshot, decision, decision["created_at"])
    if not plan["valid"]:
        raise ValueError("invalid_decision: " + ", ".join(plan["errors"]))
    now = date(now)
    if now < date(decision["created_at"]):
        raise ValueError("decision_not_yet_valid")
    if now >= date(decision["data"]["expires_at"]):
        raise ValueError("decision_expired")
    if (context.get("decision_id"), context.get("account_id"), context.get("world")) != (
        decision["id"], decision["account_id"], decision["world"]
    ):
        raise ValueError("execution_context_mismatch")
    current_basis(decision, context)

    registry = read_json(ORCHESTRATOR / "references/modulos.json")
    mode = context.get("execution_mode", registry["defaults"]["execution_mode"])
    adapter = next(
        (item for item in registry["adapters"] if "execution_mode" in item and item["execution_mode"] == mode),
        None,
    )
    if adapter is None or adapter["status"] not in {"available", "conditional"} or "dispatch" not in adapter["capabilities"]:
        raise ValueError("unsupported_execution_mode")
    if max_age_minutes is None:
        max_age_minutes = registry["defaults"]["execution_max_age_minutes"]
    if not math.isfinite(max_age_minutes) or max_age_minutes <= 0:
        raise ValueError("invalid_freshness_limit")
    current_snapshot = snapshot["data"]
    max_age = timedelta(minutes=min(max_age_minutes, current_snapshot["max_age_minutes"]))
    adapter_issue = None
    access = {"status": "not_required"}
    if adapter["status"] == "conditional":
        adapter_issue = game_session_issue(context, decision, adapter["id"], now, max_age)
        access = {"status": "blocked", "reason": adapter_issue} if adapter_issue else {"status": "verified"}
    actions = decision["data"]["actions"]
    action_ids = {action["id"] for action in actions}
    authorized = identifiers(context["authorized_action_ids"], "authorized_action_ids")
    if authorized - action_ids:
        raise ValueError("authorization_outside_decision")
    confirmed = set(current_snapshot["confirmed_action_ids"]) | identifiers(
        context["confirmed_action_ids"], "confirmed_action_ids"
    )
    previous_keys = set(current_snapshot["issued_idempotency_keys"]) | identifiers(
        context["dispatched_idempotency_keys"], "dispatched_idempotency_keys"
    )
    checks = context.get("verified_preconditions", {})
    if not isinstance(checks, dict) or checks.keys() - action_ids:
        raise ValueError("invalid_execution_context: verified_preconditions")
    verified = {key: identifiers(value, "verified_preconditions") for key, value in checks.items()}
    specific = specific_approvals(context, action_ids)
    attempts = previous_attempts(context, decision)

    results, next_action = [], None
    for action in actions:
        action_id = action["id"]
        effect = order_effect(action, decision["account_id"], decision["world"])
        equivalent = (attempts or {}).get(effect, [])
        approval_reason = action.get("approval_requirement")
        missing_dependencies = [aid for aid in action["depends_on"] if aid not in confirmed]
        stale = [
            resource for resource, amount in action["claims"].items()
            if amount and now - date(current_snapshot["budgets"][resource]["observed_at"]) > max_age
        ]
        unmet = [condition for condition in action["preconditions"] if condition not in verified.get(action_id, ())]
        if action_id in confirmed:
            state, reasons = "confirmed", []
        elif action["idempotency_key"] in previous_keys:
            state, reasons = "reconcile", ["previous_handoff_or_dispatch"]
        elif equivalent:
            state, reasons = "reconcile", ["equivalent_order_pending"]
        elif approval_reason and (action_id not in specific or action_id not in authorized):
            state, reasons = "awaiting_specific_authorization", [approval_reason]
        elif action_id not in authorized:
            state, reasons = "awaiting_authorization", []
        elif effect and attempts is None:
            state, reasons = "awaiting_evidence", ["prior_attempts_not_loaded"]
        elif missing_dependencies:
            state, reasons = "waiting_dependency", missing_dependencies
        elif stale:
            state, reasons = "stale_budget", stale
        elif unmet:
            state, reasons = "awaiting_evidence", unmet
        elif adapter_issue:
            state, reasons = "adapter_unavailable", [adapter_issue]
        else:
            review = assess(
                current_snapshot["entities"].get("diplomacy"), action, decision["account_id"], decision["world"], now,
            )
            alliance_issue = alliance_request_issue(snapshot, action, now)
            storage_issue = (
                storage_construction_issue(action, context, decision["data"]["basis_revisions"], now, max_age)
                if order_operation(action) == "upgrade_building" else None
            )
            if storage_issue:
                state, reasons = "awaiting_evidence", [storage_issue]
            elif review["status"] != "clear":
                state, reasons = "diplomacy_" + review["status"], review["reasons"]
            elif alliance_issue:
                state, reasons = "awaiting_evidence", [alliance_issue]
            else:
                state, reasons = "ready", []
                if next_action is None:
                    next_action = action
        review = {"action_id": action_id, "state": state, "reasons": reasons}
        if effect:
            review["order_effect_key"] = effect
        if equivalent:
            review["matching_attempt_keys"] = sorted(equivalent)
        if state in {"awaiting_authorization", "awaiting_specific_authorization"}:
            review["claims"] = action["claims"]
        results.append(review)
    return {
        "valid": True,
        "decision_id": decision["id"],
        "expected_revision": context["current_revisions"][STATE_RECORD],
        "execution_mode": mode,
        "adapter_id": adapter["id"],
        "game_access": access,
        "next_action": next_action,
        "actions": results,
        "game_action_executed": False,
    }


def verify_receipt(decision, receipt, previous=None):
    """Bind new evidence to the original action, including after order expiry."""
    validate_document(decision)
    require_arbitrated_decision(decision)

    def check_identity(document):
        validate_document(document)
        if document["kind"] != "receipt" or document["producer"] != EXECUTOR:
            raise ValueError("executor_receipt_required")
        data = document["data"]
        action = next((
            item for item in decision["data"]["actions"]
            if (item["id"], item["idempotency_key"]) == (data["action_id"], data["idempotency_key"])
        ), None)
        if (
            document["account_id"] != decision["account_id"]
            or document["world"] != decision["world"]
            or data["decision_id"] != decision["id"]
            or action is None
        ):
            raise ValueError("receipt_action_mismatch")
        return data, action

    data, action = check_identity(receipt)
    created = date(decision["created_at"])
    observed = date(data["observed_at"])
    if not created <= observed <= date(receipt["created_at"]):
        raise ValueError("invalid_evidence_date")
    if data["status"] in {"issued", "confirmed", "failed"} and not data["evidence_refs"]:
        raise ValueError("evidence_required")
    milestones = data.get("milestones", {})
    if milestones:
        operation = order_operation(action)
        stages, terminal = {
            "upgrade_building": ({"queued", "started", "completed"}, "completed"),
            "transport_goods": ({"loading", "sailing", "delivered", "returned"}, "delivered"),
        }.get(operation, ({"started", "completed"}, "completed"))
        if milestones.keys() - stages:
            raise ValueError("milestone_action_mismatch")
        if any(not created <= date(proof["observed_at"]) <= observed for proof in milestones.values()):
            raise ValueError("invalid_milestone_date")
        if (terminal in milestones) != (data["status"] == "confirmed") or data["status"] == "unknown":
            raise ValueError("receipt_milestone_status_mismatch")
    if previous is not None:
        old, _ = check_identity(previous)
        if (old["action_id"], old["execution_mode"]) != (data["action_id"], data["execution_mode"]) or (
            old.get("cycle_id") and old["cycle_id"] != data.get("cycle_id")
        ):
            raise ValueError("receipt_history_mismatch")
        if observed < date(old["observed_at"]):
            raise ValueError("older_evidence")
        if (old["status"] in {"confirmed", "failed"} and old["status"] != data["status"]) or (
            old["status"] == "issued" and data["status"] == "unknown"
        ):
            raise ValueError("receipt_regression")
        if any(milestones.get(step) != proof for step, proof in old.get("milestones", {}).items()):
            raise ValueError("receipt_milestone_regression")

    return {
        "valid": True,
        "action_id": data["action_id"],
        "status": data["status"],
        "changed": previous is None or data != previous["data"],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    prepare = commands.add_parser("preflight")
    prepare.add_argument("snapshot")
    prepare.add_argument("decision")
    prepare.add_argument("context")
    prepare.add_argument("--now", required=True)
    prepare.add_argument("--max-age-minutes", type=float)
    check = commands.add_parser("receipt")
    check.add_argument("decision")
    check.add_argument("receipt")
    check.add_argument("--previous")
    args = parser.parse_args()
    try:
        decision = read_json(args.decision)
        if args.command == "preflight":
            result = preflight(read_json(args.snapshot), decision, read_json(args.context), args.now, args.max_age_minutes)
        else:
            previous = read_json(args.previous) if args.previous else None
            result = verify_receipt(decision, read_json(args.receipt), previous)
    except (ValueError, KeyError, OSError, AttributeError, TypeError) as exc:
        result = {"valid": False, "errors": [str(exc)]}
    print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
    return 0 if result["valid"] else 1


if __name__ == "__main__":
    sys.exit(main())
