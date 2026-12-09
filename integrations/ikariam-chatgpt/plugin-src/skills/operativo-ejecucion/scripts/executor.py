"""Compatibility CLI for the packaged Ikariam 2.0 executor kernel."""
import argparse
import importlib.util
import json
from pathlib import Path
import sys

# Load the shared CLI bridge without mutating module resolution for the process.
bridge_path = Path(__file__).resolve().parents[2] / "operativo-orquestador/scripts/kernel_bridge.py"
spec = importlib.util.spec_from_file_location("ikariam_kernel_bridge", bridge_path)
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def order_effect(action, account_id, world):
    return bridge.call("orderEffect", action, account_id, world)


def preflight(snapshot, decision, context, now, max_age_minutes=None):
    return bridge.call("preflightDecision", snapshot, decision, context, now, max_age_minutes)


def verify_receipt(decision, receipt, previous=None):
    return bridge.call("verifyReceipt", decision, receipt, previous)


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
