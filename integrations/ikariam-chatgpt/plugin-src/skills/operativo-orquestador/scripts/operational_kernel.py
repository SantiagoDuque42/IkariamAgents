"""Validate operational contracts and compare proposals locally. Never talks to the game."""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timedelta
import json
import math
from pathlib import Path
import sys

from diplomacy import CHANNEL_REVISION, assess

BASE = Path(__file__).resolve().parents[1]
ARBITRATION_SEARCH_LIMIT = 50000
ALLIANCE_DRIVE_REVISION = "note:ops-module-diplomat-drive-v1"


def read_json(path):
    def invalid(value):
        raise ValueError("non_finite_json: " + value)
    return json.loads(Path(path).read_text(encoding="utf-8"), parse_constant=invalid)


def date(value):
    if not isinstance(value, str):
        raise ValueError("invalid_datetime")
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None or result.utcoffset() is None:
        raise ValueError("timezone_required")
    return result


def validate_document(document):
    try:
        from jsonschema import Draft202012Validator, FormatChecker
    except ImportError as exc:
        raise ValueError("missing_dependency: jsonschema is required for schema validation") from exc
    schema = read_json(BASE / "references/contratos.schema.json")
    Draft202012Validator.check_schema(schema)
    validator = Draft202012Validator(schema, format_checker=FormatChecker())
    errors = sorted(validator.iter_errors(document), key=lambda error: str(list(error.path)))
    if errors:
        raise ValueError("invalid_contract: " + "; ".join(error.message for error in errors))
    # JSON Schema implementations may accept NaN/Infinity in Python objects.
    def finite(value):
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError("non_finite_number")
        if isinstance(value, dict):
            for child in value.values():
                finite(child)
        if isinstance(value, list):
            for child in value:
                finite(child)
    finite(document)
    if document["kind"] in {"debugger_state", "learning_case"}:
        if document["producer"] != document["data"]["module_id"]:
            raise ValueError("upgrader_owner_mismatch")
    if document["kind"] == "observation_batch":
        sources = document["data"]["sources"]
        ids = [source["id"] for source in sources]
        if len(ids) != len(set(ids)):
            raise ValueError("duplicate_source_id")
        if any(field["source_id"] not in ids for field in document["data"]["fields"]):
            raise ValueError("unknown_source_id")
    return document


def effective_upgraders(registry, module):
    """Registry defaults merged with the module's own overrides and its derived IDs."""
    defaults = registry.get("defaults", {}).get("upgraders", {})
    overrides = module.get("upgraders", {})
    result = {}
    for name in ("debugger", "learner"):
        config = {**defaults.get(name, {}), **overrides.get(name, {})}
        config.setdefault("state_entry_id", "ops-" + name + "-" + module["id"] + "-v1")
        if name == "learner":
            config.setdefault("profile_id", module["id"])
        result[name] = config
    return result


def validate_registry(registry):
    modules = registry["modules"] + registry.get("domain_modules", [])
    by_id = {module["id"]: module for module in modules}
    if len(by_id) != len(modules):
        raise ValueError("duplicate_module_id")
    ordered, visiting, visited = [], set(), set()
    plugin_root = BASE.parents[1]

    def visit(module_id):
        if module_id not in by_id:
            raise ValueError("unknown_dependency: " + module_id)
        if module_id in visiting:
            raise ValueError("cyclic_dependency: " + module_id)
        if module_id in visited:
            return
        visiting.add(module_id)
        module = by_id[module_id]
        required = {"id", "version", "contract_version", "status", "implementation",
                    "skill_path", "stage", "depends_on", "inputs", "outputs", "effects", "tools"}
        if required - module.keys():
            raise ValueError("incomplete_module: " + module_id)
        if module["contract_version"] != registry["schema_version"]:
            raise ValueError("contract_version_mismatch: " + module_id)
        path = (plugin_root / module["skill_path"]).resolve()
        if not path.is_relative_to(plugin_root.resolve()) or not path.is_file():
            raise ValueError("missing_module_source: " + module_id)
        if not module["inputs"] or not module["outputs"]:
            raise ValueError("empty_module_contract: " + module_id)
        upgraders = effective_upgraders(registry, module)
        for name in ("debugger", "learner"):
            config = upgraders.get(name)
            if not config or not config.get("enabled"):
                raise ValueError("missing_upgrader: " + module_id + ":" + name)
            if config.get("scope") != ["account_id", "world", "module_id"]:
                raise ValueError("invalid_upgrader_scope: " + module_id)
            expected = "ops-" + name + "-" + module_id + "-v1"
            if config.get("state_entry_id") != expected:
                raise ValueError("shared_upgrader_state: " + module_id)
        for dependency in module["depends_on"]:
            visit(dependency)
        visiting.remove(module_id)
        visited.add(module_id)
        ordered.append(module_id)

    for module_id in by_id:
        visit(module_id)
    adapter_ids = [adapter["id"] for adapter in registry["adapters"]]
    if len(adapter_ids) != len(set(adapter_ids)):
        raise ValueError("duplicate_adapter_id")
    for domain, module_id in registry.get("domain_routing", {}).items():
        if module_id not in by_id:
            raise ValueError("unknown_domain_owner: " + domain)
    return ordered


def alliance_request_issue(snapshot, action, now):
    request_id = action.get("alliance_request_id")
    if request_id is None:
        return None
    data = snapshot["data"]
    if data["revisions"].get(ALLIANCE_DRIVE_REVISION, 0) <= 0:
        return "alliance_drive_revision_missing"
    briefing = data["entities"].get("alliance_drive", {})
    if not isinstance(briefing, dict) or (briefing.get("account_id"), briefing.get("world")) != (
        snapshot["account_id"], snapshot["world"]
    ):
        return "alliance_drive_scope_mismatch"
    if briefing.get("mode") != "planning":
        return "alliance_drive_information_only"
    requests = briefing.get("requests")
    if not isinstance(requests, list):
        return "alliance_drive_requests_missing"
    matched = [item for item in requests if isinstance(item, dict) and item.get("id") == request_id]
    if len(matched) != 1 or matched[0].get("status") != "reported" or not matched[0].get("sources"):
        return "alliance_request_requires_review"
    due_at = matched[0].get("due_at")
    if due_at and date(due_at) <= now:
        return "alliance_request_expired"
    return None


def action_errors(snapshot, action, now, confirmed, issued, routing):
    aid, key = action["id"], action["idempotency_key"]
    owner = action.get("module_id")
    errors = []
    if owner and routing.get(action["domain"]) != owner:
        errors.append("wrong_domain_owner: " + aid)
    read_only_domain = owner == "operativo-worldlord" or (
        owner == "operativo-mayor" and action["domain"] == "city"
    )
    if read_only_domain and any(action["claims"].values()):
        errors.append("collector_cannot_commit: " + aid)
    if aid in confirmed or key in issued:
        errors.append("reconciliation_required: " + aid)
    if issue := alliance_request_issue(snapshot, action, now):
        errors.append(issue + ": " + aid)
    if action["domain"] == "espionage" and "diplomacy" not in action:
        errors.append("diplomacy_context_missing: " + aid)
    if effect := action.get("diplomacy"):
        s = snapshot["data"]
        if CHANNEL_REVISION not in s["revisions"]:
            errors.append("diplomacy_revision_missing: " + aid)
        else:
            review = assess(s["entities"].get("diplomacy"), action, snapshot["account_id"], snapshot["world"],
                            effect.get("planned_at", now))
            if review["status"] != "clear":
                errors.append("diplomacy_" + review["status"] + ": " + aid + ": " + ", ".join(review["reasons"]))
    if not action["costs_known"]:
        errors.append("unknown_cost: " + aid)
    return errors


def budget_errors(claims, budgets, now, limit):
    # Arrivals and returns may only enter the next observed snapshot.
    errors = []
    for resource, total in claims.items():
        if total <= 0:
            continue
        budget = budgets.get(resource)
        if budget is None:
            errors.append("unknown_budget: " + resource)
            continue
        age = (now - date(budget["observed_at"])).total_seconds() / 60
        if age < -5:
            errors.append("future_observation: " + resource)
        if age > limit:
            errors.append("stale_budget: " + resource)
        available = budget["observed_quantity"] - budget["reserved_quantity"] - budget["floor_quantity"]
        if total > available + 1e-9:
            errors.append("budget_conflict: " + resource)
    return errors


def check_plan(snapshot, decision, now, max_age_minutes=None):
    """Check a selected decision against one immutable observation snapshot.

    This is feasibility validation, not a growth optimizer, reservation transaction
    or executor. Re-read revisions and persist reservations with compare-and-swap
    before emitting any action.
    """
    validate_document(snapshot)
    validate_document(decision)
    if snapshot["kind"] != "snapshot" or decision["kind"] != "decision":
        raise ValueError("wrong_contract_kind")
    now = date(now) if isinstance(now, str) else now
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("timezone_required")
    errors = []
    s, d = snapshot["data"], decision["data"]
    for key in ("account_id", "world", "schema_version"):
        if snapshot[key] != decision[key]:
            errors.append("identity_mismatch: " + key)
    if d["snapshot_id"] != snapshot["id"]:
        errors.append("snapshot_mismatch")
    if d["basis_revisions"] != s["revisions"]:
        errors.append("revision_conflict")
    if d["status"] != "selected":
        errors.append("decision_not_selected")
    if date(d["expires_at"]) <= now:
        errors.append("decision_expired")
    if date(d["expires_at"]) <= date(decision["created_at"]):
        errors.append("invalid_expiry")
    for doc in (snapshot, decision):
        if date(doc["created_at"]) > now + timedelta(minutes=5):
            errors.append("future_document: " + doc["id"])
    if date(decision["created_at"]) < date(snapshot["created_at"]):
        errors.append("decision_predates_snapshot")
    limit = s["max_age_minutes"]
    if max_age_minutes is not None:
        if not math.isfinite(max_age_minutes) or max_age_minutes <= 0:
            raise ValueError("invalid_freshness_limit")
        limit = min(limit, max_age_minutes)
    claims = defaultdict(float)
    action_ids, keys = set(), set()
    confirmed = set(s["confirmed_action_ids"])
    issued = set(s["issued_idempotency_keys"])
    routing = read_json(BASE / "references/modulos.json").get("domain_routing", {})
    for action in d["actions"]:
        aid, key = action["id"], action["idempotency_key"]
        errors.extend(action_errors(snapshot, action, now, confirmed, issued, routing))
        if aid in action_ids:
            errors.append("duplicate_action_id: " + aid)
        if key in keys:
            errors.append("duplicate_idempotency_key: " + key)
        for dependency in action["depends_on"]:
            if dependency not in action_ids and dependency not in confirmed:
                errors.append("dependency_not_ready: " + aid + ":" + dependency)
        action_ids.add(aid)
        keys.add(key)
        for resource, amount in action["claims"].items():
            if amount > 0:
                claims[resource] += amount
    errors.extend(budget_errors(claims, s["budgets"], now, limit))
    return {"valid": not errors, "errors": errors,
            "claims": dict(claims), "game_action_executed": False}


def assessment_value(assessment, now):
    if not isinstance(assessment, dict):
        raise ValueError("assessment_missing")
    reason, evidence = assessment.get("reason"), assessment.get("evidence_refs")
    if (not isinstance(reason, str) or not reason.strip() or not isinstance(evidence, list)
            or not evidence or any(not isinstance(ref, str) or not ref.strip() for ref in evidence)):
        raise ValueError("assessment_without_evidence")
    impact, delay, opportunity = (assessment.get(key) for key in ("impact", "delay_cost", "opportunity_cost"))
    if any(type(value) not in (int, float) or not math.isfinite(value) or value < 0
           for value in (impact, delay, opportunity)):
        raise ValueError("assessment_incomparable")
    value = impact + delay - opportunity
    if not math.isfinite(value):
        raise ValueError("assessment_incomparable")
    latest = assessment.get("latest_start_at")
    if latest is not None and date(latest) <= now:
        raise ValueError("opportunity_expired")
    group = assessment.get("exclusive_group")
    if group is not None and (not isinstance(group, str) or not group.strip()):
        raise ValueError("invalid_exclusive_group")
    return value


def dependency_order(candidates, confirmed, precedence):
    remaining = set(candidates)
    available = set(confirmed)
    order = []
    while True:
        ready = [aid for aid in remaining if set(candidates[aid]["action"]["depends_on"]) <= available]
        if not ready:
            return order, remaining
        aid = min(ready, key=lambda identifier: (precedence[identifier], identifier))
        order.append(aid)
        remaining.remove(aid)
        available.add(aid)


def best_portfolio(order, candidates, available):
    # An upper bound that ignores dependencies and contention is safe to prune.
    bound = [0] * (len(order) + 1)
    for index in range(len(order) - 1, -1, -1):
        bound[index] = bound[index + 1] + max(0, candidates[order[index]]["value"])
    stack = [(0, set(), set(), set(), {}, 0)]
    best, best_value = set(), 0
    visited = 0
    while stack and visited < ARBITRATION_SEARCH_LIMIT:
        index, picked, keys, groups, spent, value = stack.pop()
        visited += 1
        if value > best_value:
            best, best_value = picked, value
        if index == len(order) or value + bound[index] <= best_value:
            continue
        aid = order[index]
        candidate = candidates[aid]
        action, group = candidate["action"], candidate["assessment"].get("exclusive_group")
        key = action["idempotency_key"]
        stack.append((index + 1, picked, keys, groups, spent, value))
        if key in keys or group in groups or not candidate["dependencies"] <= picked:
            continue
        charges = {resource: spent.get(resource, 0) + amount
                   for resource, amount in action["claims"].items() if amount > 0}
        if any(total > available[resource] + 1e-9 for resource, total in charges.items()):
            continue
        stack.append((index + 1, picked | {aid}, keys | {key}, groups | ({group} if group else set()),
                      spent | charges, value + candidate["value"]))
    return best, best_value, not stack


def arbitrate(snapshot, request, now):
    """Choose a feasible portfolio using assessments on a shared goal scale."""
    validate_document(snapshot)
    if snapshot["kind"] != "snapshot":
        raise ValueError("wrong_contract_kind")
    now = date(now) if isinstance(now, str) else now
    if now.tzinfo is None or now.utcoffset() is None:
        raise ValueError("timezone_required")
    if date(snapshot["created_at"]) > now:
        raise ValueError("future_snapshot")
    if (not isinstance(request, dict) or not isinstance(request.get("proposals"), list)
            or not isinstance(request.get("assessments"), dict)):
        raise ValueError("invalid_arbitration_request")
    if date(request["expires_at"]) <= now:
        raise ValueError("decision_expired")

    s = snapshot["data"]
    confirmed, issued = set(s["confirmed_action_ids"]), set(s["issued_idempotency_keys"])
    routing = read_json(BASE / "references/modulos.json").get("domain_routing", {})
    assessments, actions, rejected = request["assessments"], {}, {}
    ignored_proposals = []
    for proposal in request["proposals"]:
        try:
            validate_document(proposal)
            if proposal["kind"] != "proposal":
                raise ValueError("wrong_contract_kind")
            if (any(proposal[field] != snapshot[field] for field in ("account_id", "world", "schema_version"))
                    or proposal["data"]["snapshot_id"] != snapshot["id"]
                    or not date(snapshot["created_at"]) <= date(proposal["created_at"]) <= now):
                raise ValueError("proposal_outside_snapshot")
        except ValueError as exc:
            ignored_proposals.append({
                "proposal_id": proposal.get("id") if isinstance(proposal, dict) else None,
                "reason": str(exc),
            })
            continue
        for action in proposal["data"]["alternatives"]:
            aid = action["id"]
            if aid in actions and actions[aid] != action:
                rejected[aid] = "conflicting_proposals: " + aid
            actions[aid] = action

    candidates, precedence = {}, {}
    for aid, action in actions.items():
        if aid in rejected:
            continue
        errors = action_errors(snapshot, action, now, confirmed, issued, routing)
        errors.extend(budget_errors(action["claims"], s["budgets"], now, s["max_age_minutes"]))
        try:
            assessment = assessments.get(aid)
            value = assessment_value(assessment, now)
        except (ValueError, TypeError, AttributeError, OverflowError) as exc:
            errors.append(str(exc))
        if errors:
            rejected[aid] = ", ".join(errors)
            continue
        latest = assessment.get("latest_start_at")
        precedence[aid] = (-assessment["delay_cost"], date(latest) if latest else datetime.max.replace(tzinfo=now.tzinfo), -value, aid)
        candidates[aid] = {
            "action": action, "assessment": assessment, "value": value,
            "dependencies": set(action["depends_on"]) - confirmed,
        }

    order, unresolved = dependency_order(candidates, confirmed, precedence)
    for aid in unresolved:
        rejected[aid] = "dependency_not_ready: " + aid
    available = {name: b["observed_quantity"] - b["reserved_quantity"] - b["floor_quantity"]
                 for name, b in s["budgets"].items()}
    selected, value, optimal = best_portfolio(order, candidates, available)
    chosen = {aid: candidates[aid] for aid in selected}
    # A prerequisite inherits the urgency of work it unlocks in this portfolio.
    for aid in reversed(order):
        if aid in chosen:
            for dependency in chosen[aid]["dependencies"]:
                precedence[dependency] = min(precedence[dependency], precedence[aid])
    prioritized, _ = dependency_order(chosen, confirmed, precedence)

    claims = defaultdict(float)
    for aid in prioritized:
        for resource, quantity in actions[aid]["claims"].items():
            if quantity > 0:
                claims[resource] += quantity
    selected_keys = {actions[aid]["idempotency_key"] for aid in selected}
    groups = {assessments[aid].get("exclusive_group") for aid in selected} - {None}
    for aid in order:
        if aid in selected:
            continue
        action, assessment = actions[aid], assessments[aid]
        costs_with_selected = {resource: claims.get(resource, 0) + amount
                               for resource, amount in action["claims"].items() if amount > 0}
        conflicts = budget_errors(costs_with_selected, s["budgets"], now, s["max_age_minutes"])
        if not candidates[aid]["dependencies"] <= selected:
            reason = "dependency_not_selected"
        elif action["idempotency_key"] in selected_keys or assessment.get("exclusive_group") in groups:
            reason = "exclusive_alternative_selected"
        else:
            reason = ", ".join(conflicts) or "portfolio_preferred"
        rejected[aid] = reason

    expiry = min([date(request["expires_at"])] + [
        date(assessments[aid]["latest_start_at"]) for aid in selected if assessments[aid].get("latest_start_at")
    ])
    decision = {
        "kind": "decision", "producer": "operativo-arbitraje", "id": request["id"],
        "created_at": now.isoformat(),
        **{field: snapshot[field] for field in ("schema_version", "account_id", "world")},
        "data": {
            "snapshot_id": snapshot["id"], "basis_revisions": s["revisions"],
            "objective": request["objective"], "expires_at": expiry.isoformat(),
            "status": "selected" if selected else "blocked",
            "actions": [actions[aid] for aid in prioritized],
            "rejected": [{"action_id": aid, "reason": rejected[aid]} for aid in sorted(rejected)],
        },
    }
    if selected:
        result = check_plan(snapshot, decision, now)
        if not result["valid"]:
            return result
    else:
        validate_document(decision)
    return {
        "valid": True, "decision": decision,
        "selected_assessments": {aid: assessments[aid] for aid in prioritized},
        "ignored_proposals": ignored_proposals,
        "next_action_id": prioritized[0] if prioritized else None,
        "claims": dict(claims), "portfolio_value": value, "optimal_for_estimates": optimal,
        "game_action_executed": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("registry")
    sub.add_parser("example")
    validate = sub.add_parser("validate")
    validate.add_argument("document")
    plan = sub.add_parser("plan")
    plan.add_argument("snapshot")
    plan.add_argument("decision")
    plan.add_argument("--now", required=True, help="ISO datetime including timezone")
    plan.add_argument("--max-age-minutes", type=float)
    arbitration = sub.add_parser("arbitrate")
    arbitration.add_argument("snapshot")
    arbitration.add_argument("request")
    arbitration.add_argument("--now", required=True, help="ISO datetime including timezone")
    args = parser.parse_args()
    try:
        if args.command == "registry":
            result = {"valid": True, "module_order": validate_registry(read_json(BASE / "references/modulos.json"))}
        elif args.command == "validate":
            doc = validate_document(read_json(args.document))
            result = {"valid": True, "kind": doc["kind"], "id": doc["id"]}
        elif args.command == "example":
            example = read_json(BASE / "references/ejemplo-ciclo.json")
            docs = [validate_document(doc) for doc in example["documents"]]
            snapshot = next(doc for doc in docs if doc["kind"] == "snapshot")
            decision = next(doc for doc in docs if doc["kind"] == "decision")
            result = check_plan(snapshot, decision, example["now"])
            result["documents_validated"] = len(docs)
        elif args.command == "arbitrate":
            result = arbitrate(read_json(args.snapshot), read_json(args.request), args.now)
        else:
            result = check_plan(read_json(args.snapshot), read_json(args.decision),
                                args.now, args.max_age_minutes)
    except (ValueError, KeyError, OSError) as exc:
        result = {"valid": False, "errors": [str(exc)], "game_action_executed": False}
    print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
    return 0 if result["valid"] else 1


if __name__ == "__main__":
    sys.exit(main())
