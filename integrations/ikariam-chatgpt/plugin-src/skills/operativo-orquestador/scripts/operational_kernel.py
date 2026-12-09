"""Validate operational contracts and compare proposals locally. Never talks to the game."""
from __future__ import annotations

import argparse
from datetime import datetime
import json
from pathlib import Path
import sys
from kernel_bridge import call

BASE = Path(__file__).resolve().parents[1]


def read_json(path):
    def invalid(value):
        raise ValueError("non_finite_json: " + value)
    data = json.loads(Path(path).read_text(encoding="utf-8"), parse_constant=invalid)
    if Path(path).name == "modulos.json" and isinstance(data, dict):
        defaults = data.get("defaults", {}).get("upgraders", {})
        for module in data.get("modules", []) + data.get("domain_modules", []):
            overrides = module.get("upgraders", {})
            module["upgraders"] = {}
            for name in ("debugger", "learner"):
                config = {**defaults.get(name, {}), **overrides.get(name, {})}
                for key in ("state_entry_id", "profile_id"):
                    if isinstance(config.get(key), str):
                        config[key] = config[key].replace("{module_id}", module["id"])
                module["upgraders"][name] = config
    return data


def date(value):
    if not isinstance(value, str):
        raise ValueError("invalid_datetime")
    result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if result.tzinfo is None or result.utcoffset() is None:
        raise ValueError("timezone_required")
    return result


def validate_document(document):
    return call("validateDocument", document)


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
        upgraders = module.get("upgraders", {})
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


def check_plan(snapshot, decision, now, max_age_minutes=None):
    return call("checkPlan", snapshot, decision, now, max_age_minutes)


def arbitrate(snapshot, request, now):
    return call("arbitrate", snapshot, request, now)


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
