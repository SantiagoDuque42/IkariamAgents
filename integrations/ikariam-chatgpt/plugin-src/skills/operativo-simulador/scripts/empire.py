"""Project a dated Ikariam snapshot and reconcile subsequent observations."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

from calibration import calibrate_expeditions
from expeditions import forecast as forecast_expedition, reconcile as reconcile_expeditions
from observations import observation_requests
from planning import construction_plan
from readers import collect
from simulator import _date, _reject_constant, run_model


def field_key(field):
    return field["entity"], field["path"]


def field_time(field):
    return _date(field["observed_at"], "field.observed_at")


def select_fields(rows, until):
    """Keep the most recent dated value per field and expose conflicting ties."""
    selected = {}
    conflicts = set()
    for row in rows:
        at = field_time(row)
        if row["quality"] != "observed" or at > until:
            continue
        key = field_key(row)
        previous = selected.get(key)
        if previous is None or at > field_time(previous):
            selected[key] = row
            conflicts.discard(key)
        elif at == field_time(previous) and (row["value"], row.get("unit")) != (
            previous["value"], previous.get("unit")
        ):
            conflicts.add(key)
    return selected, conflicts


def mirror(request):
    return run_model("mirror", request)


def feedback(request):
    return run_model("feedback", request)


def calibrate(request):
    return run_model("calibrate", request)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    operations = {"collect": collect, "mirror": mirror, "feedback": feedback, "calibrate": calibrate,
                  "construction-plan": lambda value: construction_plan(value, mirror),
                  "observation-requests": lambda value: observation_requests(value, select_fields),
                  "expedition-forecast": forecast_expedition, "expedition-reconcile": reconcile_expeditions,
                  "expedition-calibrate": calibrate_expeditions}
    parser.add_argument("operation", choices=operations)
    parser.add_argument("input", help="JSON request path or - for stdin")
    args = parser.parse_args(argv)
    try:
        body = sys.stdin.read() if args.input == "-" else Path(args.input).read_text(encoding="utf-8")
        data = operations[args.operation](json.loads(body, parse_constant=_reject_constant))
        print(json.dumps(data, ensure_ascii=False, allow_nan=False, indent=2))
    except (OSError, KeyError, TypeError, ValueError, OverflowError) as exc:
        parser.exit(2, f"{parser.prog}: {exc}\n")


if __name__ == "__main__":
    main()
