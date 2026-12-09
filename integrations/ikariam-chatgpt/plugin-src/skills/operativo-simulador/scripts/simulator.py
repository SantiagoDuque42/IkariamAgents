"""Project Ikariam stock and compare retained predictions with observations."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import math
import subprocess
from pathlib import Path
import sys


VERSION = "1.0.0"


def _text(value, label):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{label}: expected nonempty string")
    return value


def _number(value, label, *, minimum=None, nullable=False):
    if nullable and value is None:
        return None
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError(f"{label}: expected finite number")
    if minimum is not None and value < minimum:
        raise ValueError(f"{label}: value must be at least {minimum}")
    return value


def _date(value, label):
    value = _text(value, label)
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError as exc:
        raise ValueError(f"{label}: invalid timestamp") from exc
    if parsed.utcoffset() is None:
        raise ValueError(f"{label}: explicit timezone required")
    return parsed.astimezone(timezone.utc)


def _timestamp(value):
    return value.isoformat().replace("+00:00", "Z") if value is not None else None


def _scope(document):
    return {key: _text(document[key], key) for key in ("account_id", "world")}


def run_model(operation, request):
    """Run the same JavaScript implementation used by the Worker and planner."""
    result = subprocess.run(
        ["node", str(Path(__file__).with_name("simulator-cli.mjs")), operation, "-"],
        input=json.dumps(request, allow_nan=False), capture_output=True, text=True, check=False,
    )
    if result.returncode:
        raise ValueError(result.stderr.strip() or "Simulation failed")
    return json.loads(result.stdout)


def project(request):
    return run_model("project", request)


def compare(request):
    return run_model("compare", request)


def _reject_constant(value):
    raise ValueError(f"invalid JSON number {value}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("project", "compare"))
    parser.add_argument("input", help="Path to a JSON request, or - for stdin")
    args = parser.parse_args(argv)
    try:
        body = sys.stdin.read() if args.input == "-" else Path(args.input).read_text(encoding="utf-8")
        request = json.loads(body, parse_constant=_reject_constant)
        operation = project if args.operation == "project" else compare
        print(json.dumps(operation(request), ensure_ascii=False, allow_nan=False, indent=2))
    except (OSError, KeyError, TypeError, ValueError, OverflowError) as exc:
        parser.exit(2, f"{parser.prog}: {exc}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
