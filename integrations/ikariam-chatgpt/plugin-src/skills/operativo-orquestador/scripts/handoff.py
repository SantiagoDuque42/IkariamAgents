"""Reconcile module outputs against one frozen Ikariam snapshot.

This local helper validates references and checkpoints progress. It does not
persist records, alter budgets, reserve resources, or authorize actions.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys


STATUSES = {"blocked": 0, "partial": 1, "ready": 2}


def canonical_json(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def require_text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("required_text")
    return value


def text_list(value):
    if not isinstance(value, list):
        raise ValueError("required_text_list")
    items = [require_text(item) for item in value]
    if len(set(items)) != len(items):
        raise ValueError("duplicate_list_value")
    return items


def revisions(value):
    if not isinstance(value, dict) or not value:
        raise ValueError("required_revisions")
    for key, revision in value.items():
        require_text(key)
        if type(revision) is not int or revision < 0:
            raise ValueError("invalid_revision")
    return dict(value)


def cut_reference(snapshot, cycle_id):
    if snapshot.get("schema_version") != "1.0.0" or snapshot.get("kind") != "snapshot":
        raise ValueError("unsupported_snapshot")
    return {
        "cycle_id": require_text(cycle_id),
        "account_id": require_text(snapshot["account_id"]),
        "world": require_text(snapshot["world"]),
        "snapshot_id": require_text(snapshot["id"]),
        "basis_revisions": revisions(snapshot["data"]["revisions"]),
        "snapshot_digest": hashlib.sha256(canonical_json(snapshot).encode()).hexdigest(),
    }


def result_for_cut(result, cut, expected):
    module = result.get("module_id")
    if module not in expected:
        raise ValueError("unexpected_module")
    for key in ("cycle_id", "account_id", "world", "snapshot_id"):
        if result.get(key) != cut[key]:
            raise ValueError("scope_mismatch:" + key)
    if result.get("snapshot_digest", cut["snapshot_digest"]) != cut["snapshot_digest"]:
        raise ValueError("snapshot_digest_mismatch")
    if revisions(result.get("basis_revisions")) != cut["basis_revisions"]:
        raise ValueError("stale_revisions")
    status = result.get("status")
    if status not in STATUSES:
        raise ValueError("invalid_status")
    outputs = result.get("output_ids")
    if not isinstance(outputs, dict):
        raise ValueError("invalid_output_ids")
    # Kind and ID order are irrelevant when comparing retransmissions.
    return {
        **cut,
        "module_id": module,
        "status": status,
        "output_ids": {require_text(kind): sorted(text_list(ids)) for kind, ids in outputs.items()},
        "issues": sorted(text_list(result.get("issues", []))),
    }


def outputs_contain(new, old):
    return all(set(ids).issubset(new.get(kind, [])) for kind, ids in old.items())


def restore(previous, cut, expected):
    """Resume checked references only when the previous checkpoint uses this cut."""
    if not isinstance(previous, dict) or previous.get("hand_off_version") != "1.0.0":
        raise ValueError("invalid_checkpoint")
    prior_cut = previous.get("cut")
    same_snapshot = isinstance(prior_cut, dict) and all(
        prior_cut.get(key) == cut[key] for key in ("account_id", "world", "snapshot_id")
    )
    if same_snapshot and (previous.get("requires_new_snapshot") or
                          prior_cut.get("snapshot_digest") != cut["snapshot_digest"]):
        raise ValueError("checkpoint_snapshot_superseded")
    if prior_cut != cut:
        raise ValueError("checkpoint_cut_changed")
    results = {}
    for module, raw in previous["module_results"].items():
        if module not in expected:
            continue
        result = result_for_cut(raw, cut, expected)
        if result["module_id"] != module:
            raise ValueError("invalid_checkpoint_module")
        results[module] = result
    quarantined = set(text_list(previous["quarantined_modules"])) & set(expected)
    return results, quarantined


def reconcile(snapshot, request):
    cut = cut_reference(snapshot, request["cycle_id"])
    expected = text_list(request["expected_modules"])
    incoming = request.get("results", [])
    if not isinstance(incoming, list):
        raise ValueError("invalid_results")

    issues = []
    results, quarantined = {}, set()
    requires_new_snapshot = (
        "current_revisions" in request
        and revisions(request["current_revisions"]) != cut["basis_revisions"]
    )
    if "previous" in request:
        try:
            results, quarantined = restore(request["previous"], cut, expected)
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            issues.append(str(error) if isinstance(error, ValueError) else "invalid_checkpoint")
            if str(error) == "checkpoint_snapshot_superseded":
                requires_new_snapshot = True

    if requires_new_snapshot:
        issues.append("snapshot_superseded")
    else:
        for raw in incoming:
            try:
                result = result_for_cut(raw, cut, expected)
            except (AttributeError, TypeError, ValueError) as error:
                module = raw.get("module_id") if isinstance(raw, dict) else None
                code = str(error) if isinstance(error, ValueError) else "invalid_result"
                issues.append(f"{module}:{code}" if module in expected else code)
                continue
            module = result["module_id"]
            if module in quarantined:
                continue
            earlier = results.get(module)
            if earlier is None:
                results[module] = result
                continue
            # A ready result is immutable. A partial can add verified IDs and
            # resolve its issues. Replaying a subset has no effect.
            more = outputs_contain(result["output_ids"], earlier["output_ids"])
            less = outputs_contain(earlier["output_ids"], result["output_ids"])
            new_rank = STATUSES[result["status"]]
            old_rank = STATUSES[earlier["status"]]
            if earlier == result or (new_rank < old_rank and less):
                continue
            if old_rank < STATUSES["ready"]:
                if new_rank > old_rank and more:
                    results[module] = result
                    continue
                if new_rank == old_rank:
                    if more and (not less or set(result["issues"]) < set(earlier["issues"])):
                        results[module] = result
                        continue
                    if less and (not more or set(earlier["issues"]) <= set(result["issues"])):
                        continue
            quarantined.add(module)

    output_ids = {}
    retry = []
    if not requires_new_snapshot:
        for module in expected:
            if module in quarantined:
                issues.append(f"{module}:conflicting_result")
                continue
            result = results.get(module)
            if result is None:
                retry.append(module)
                continue
            if result["status"] != "ready":
                retry.append(module)
            for kind, ids in result["output_ids"].items():
                output_ids.setdefault(kind, set()).update(ids)

    return {
        "hand_off_version": "1.0.0",
        "cut": cut,
        "module_results": results,
        "output_ids": {kind: sorted(ids) for kind, ids in output_ids.items()},
        "retry_modules": retry,
        "quarantined_modules": sorted(quarantined),
        "requires_new_snapshot": requires_new_snapshot,
        "issues": list(dict.fromkeys(issues)),
    }


def read_json(path):
    def reject_constant(token):
        raise ValueError("non_finite_json:" + token)

    if path == "-":
        return json.load(sys.stdin, parse_constant=reject_constant)
    return json.loads(Path(path).read_text(encoding="utf-8"), parse_constant=reject_constant)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", help="validated snapshot JSON")
    parser.add_argument("handoff", help="handoff JSON file, or - for stdin")
    args = parser.parse_args()
    try:
        output = reconcile(read_json(args.snapshot), read_json(args.handoff))
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as error:
        parser.exit(2, f"invalid_handoff: {error}\n")
    print(json.dumps(output, ensure_ascii=False, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
