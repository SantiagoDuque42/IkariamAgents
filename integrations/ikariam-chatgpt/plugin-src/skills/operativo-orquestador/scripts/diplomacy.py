"""Project trusted diplomatic records and check their scope without game access."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
from pathlib import Path
import sys

CHANNEL_REVISION = "note:ops-module-diplomat-v1"
OWNER = "operativo-diplomat"
VERSION = "1.0.0"
SCOPE_KEYS = {"player_id", "player_alias", "alliance_id", "alliance_tag", "island", "city_id"}
ACTIONS = {
    "military": {"attack", "raid", "blockade", "occupation", "military_support", "defend"},
    "espionage": {"spy"},
    "logistics": {"external_transport", "trade"},
    "religion": {"island_religious_coordination"},
    "world": {"resolve_counterparty", "observe_island"},
    "city": {"observe_city", "observe_island"},
    "piracy": {"piracy_raid"},
    "expansion": {"coordinate_settlement"},
    "diplomacy": {"contact", "negotiate"},
}
EFFECTS = {"avoid", "coordinate", "inform"}
CONFIRMATIONS = {"game", "accepted_reply", "user_confirmation"}
FOLLOW_UP = {
    "answer_due": (2, "Preparar respuesta"),
    "reconcile": (3, "Comprobar el historial de enviados"),
    "sent": (4, "Revisar mensajes y acuerdos"),
    "ready": (5, "Revisar borrador y destinatario"),
    "draft": (5, "Completar borrador"),
    "contact_due": (6, "Preparar solicitud"),
}


def instant(value):
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.utcoffset() is None:
        raise ValueError("diplomacy_timezone_required")
    return result


def require_text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("invalid_diplomacy_text")
    return value


def project(state, account_id, world, *, world_label=None):
    """Project a channel for its canonical world or the account's verified world label."""
    view = {
        "schema_version": VERSION, "account_id": account_id, "world": world,
        "status": "not_configured", "rules": [],
    }
    if state is None:
        return view
    try:
        if (state["schema_version"], state["module_id"], state["account_id"]) != (VERSION, OWNER, account_id):
            raise ValueError("diplomacy_scope_mismatch")
        if state["world"] != world and not (world_label and state["world"] == world_label):
            raise ValueError("diplomacy_scope_mismatch")
        rules, seen = [], set()
        sources = (
            (state["agreements"], "confirmed", CONFIRMATIONS),
            (state["directives"], "active", {"user_instruction"}),
        )
        for entries, status, evidence_kinds in sources:
            if not isinstance(entries, list):
                raise ValueError("invalid_diplomacy_entries")
            for entry in entries:
                if entry["status"] != status or (status == "confirmed" and entry.get("type") == "cultural"):
                    continue
                record_id = require_text(entry["id"])
                if record_id in seen:
                    raise ValueError("duplicate_diplomacy_id")
                seen.add(record_id)
                if not isinstance(entry["rules"], list):
                    raise ValueError("invalid_diplomacy_rules")
                if not entry["rules"]:
                    continue
                scope = entry["scope"]
                if scope["kind"] not in SCOPE_KEYS:
                    raise ValueError("invalid_diplomacy_scope")
                starts_at, ends_at = entry["starts_at"], entry["ends_at"]
                since = instant(starts_at)
                if ends_at is not None and instant(ends_at) <= since:
                    raise ValueError("invalid_diplomacy_validity")
                evidence = entry["evidence"]
                if evidence["kind"] not in evidence_kinds:
                    raise ValueError("invalid_diplomacy_evidence")
                instant(evidence["observed_at"])
                for rule in entry["rules"]:
                    domain, action, effect = rule["domain"], rule["action"], rule["effect"]
                    if action not in ACTIONS.get(domain, ()) or effect not in EFFECTS:
                        raise ValueError("invalid_diplomacy_rule")
                    rules.append({
                        "record_id": record_id, "scope": {"kind": scope["kind"], "value": require_text(scope["value"])},
                        "starts_at": starts_at, "ends_at": ends_at, "domain": domain,
                        "action": action, "effect": effect, "summary": require_text(rule["summary"]),
                        "source_ref": require_text(evidence["reference"]), "observed_at": evidence["observed_at"],
                    })
        return {**view, "status": "available", "rules": rules}
    except (AttributeError, KeyError, TypeError, ValueError) as exc:
        return {**view, "status": "unavailable", "reason": str(exc)}


def assess(view, action, account_id, world, at):
    context = action.get("diplomacy")
    matched, reasons = [], []
    if context is None:
        return {"status": "clear", "matched": matched, "reasons": reasons}
    try:
        if (view["schema_version"], view["account_id"], view["world"]) != (VERSION, account_id, world):
            raise ValueError("diplomacy_scope_mismatch")
        if view["status"] not in {"available", "not_configured"}:
            raise ValueError("diplomacy_unavailable")
        domain, action_kind = action["domain"], context["kind"]
        if action_kind not in ACTIONS.get(domain, ()):
            raise ValueError("diplomacy_action_mismatch")
        target = context["target"]
        if not target or any(key not in SCOPE_KEYS or not isinstance(value, str) for key, value in target.items()):
            raise ValueError("invalid_diplomacy_target")
        at = instant(at) if isinstance(at, str) else at
        for rule in view["rules"]:
            if (rule["domain"], rule["action"]) != (domain, action_kind):
                continue
            if at < max(instant(rule["starts_at"]), instant(rule["observed_at"])):
                continue
            ends_at = rule["ends_at"]
            if ends_at is not None and at >= instant(ends_at):
                continue
            scope, record_id = rule["scope"], rule["record_id"]
            key, value = scope["kind"], scope["value"]
            observed = target.get(key)
            if observed is None:
                if rule["effect"] == "avoid":
                    reasons.append(f"{record_id}: falta confirmar {key} del destino")
                continue
            if key in {"player_alias", "alliance_tag"}:
                observed, value = observed.casefold(), value.casefold()
            if observed == value:
                matched.append(rule)
    except (AttributeError, KeyError, TypeError, ValueError) as exc:
        return {"status": "review", "matched": [], "reasons": [str(exc)]}
    blocks = [f"{rule['record_id']}: {rule['summary']}" for rule in matched if rule["effect"] == "avoid"]
    status = "blocked" if blocks else "review" if reasons else "clear"
    return {"status": status, "matched": matched, "reasons": blocks + reasons}


def pending(state):
    """Return private follow-ups ordered by purpose, then due date."""
    items = []
    commitments = [entry for entry in state["agreements"] if entry["status"] in {"confirmed", "expired"}]
    commitments += [entry for entry in state["directives"] if entry["status"] == "active"]
    for entry in commitments:
        follow = entry.get("follow_up")
        if follow and not follow.get("done"):
            items.append({
                "id": entry["id"], "subject": entry["counterparty"],
                "priority": 1 if follow.get("due_at") else 3, "due_at": follow.get("due_at"),
                "action": require_text(follow["action"]), "state": entry["status"],
            })
    for thread in state["threads"]:
        status = thread["state"]
        if status in FOLLOW_UP:
            priority, action = FOLLOW_UP[status]
            items.append({
                "id": thread["id"], "subject": thread["counterparty"],
                "priority": priority, "due_at": thread.get("next_review_at"),
                "action": thread.get("next_action") or action, "state": status,
            })
    never = datetime.max.replace(tzinfo=timezone.utc)
    return sorted(items, key=lambda row: (
        row["priority"], instant(row["due_at"]).astimezone(timezone.utc) if row["due_at"] else never, row["id"],
    ))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("project", "pending"))
    parser.add_argument("state", type=Path)
    parser.add_argument("--world", help="código canónico verificado en la ficha de cuenta")
    parser.add_argument("--world-label", help="nombre de mundo verificado en esa misma ficha")
    args = parser.parse_args()
    try:
        state = json.loads(args.state.read_text(encoding="utf-8"))
        view = project(state, state["account_id"], args.world or state["world"], world_label=args.world_label)
        if view["status"] != "available":
            raise ValueError(view.get("reason", "diplomacy_unavailable"))
        result = view if args.command == "project" else pending(state)
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
