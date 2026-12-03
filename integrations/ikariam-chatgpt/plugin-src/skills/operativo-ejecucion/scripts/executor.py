"""Validate an arbitrated Ikariam order and bind its observed receipt."""
from __future__ import annotations

import argparse
from datetime import timedelta
import json
import math
from pathlib import Path
import sys

ORCHESTRATOR = Path(__file__).resolve().parents[2] / "operativo-orquestador"
sys.path.insert(0, str(ORCHESTRATOR / "scripts"))

from diplomacy import assess
from operational_kernel import check_plan, date, read_json, validate_document

STATE_RECORD = "note:ops-state-v1"
ARBITRATION = "operativo-arbitraje"
EXECUTOR = "operativo-ejecucion"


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
    if adapter["status"] == "conditional":
        adapter_issue = game_session_issue(context, decision, adapter["id"], now, max_age)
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

    results, next_action = [], None
    for action in actions:
        action_id = action["id"]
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
        elif action_id not in authorized:
            state, reasons = "awaiting_authorization", []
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
            if review["status"] != "clear":
                state, reasons = "diplomacy_" + review["status"], review["reasons"]
            else:
                state, reasons = "ready", []
                if next_action is None:
                    next_action = action
        results.append({"action_id": action_id, "state": state, "reasons": reasons})
    return {
        "valid": True,
        "decision_id": decision["id"],
        "expected_revision": context["current_revisions"][STATE_RECORD],
        "execution_mode": mode,
        "adapter_id": adapter["id"],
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
        if (
            document["account_id"] != decision["account_id"]
            or document["world"] != decision["world"]
            or data["decision_id"] != decision["id"]
            or not any(
                (action["id"], action["idempotency_key"]) == (data["action_id"], data["idempotency_key"])
                for action in decision["data"]["actions"]
            )
        ):
            raise ValueError("receipt_action_mismatch")
        return data

    data = check_identity(receipt)
    observed = date(data["observed_at"])
    if not date(decision["created_at"]) <= observed <= date(receipt["created_at"]):
        raise ValueError("invalid_evidence_date")
    if data["status"] in {"issued", "confirmed", "failed"} and not data["evidence_refs"]:
        raise ValueError("evidence_required")
    if previous is not None:
        old = check_identity(previous)
        if (old["action_id"], old["execution_mode"]) != (data["action_id"], data["execution_mode"]):
            raise ValueError("receipt_history_mismatch")
        if observed < date(old["observed_at"]):
            raise ValueError("older_evidence")
        if (old["status"] in {"confirmed", "failed"} and old["status"] != data["status"]) or (
            old["status"] == "issued" and data["status"] == "unknown"
        ):
            raise ValueError("receipt_regression")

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
