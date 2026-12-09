"""Project a dated Ikariam snapshot and reconcile subsequent observations."""

from __future__ import annotations

import argparse
from collections import defaultdict, deque
from datetime import timedelta
import json
from pathlib import Path
from statistics import median
import sys

from calibration import calibrate_expeditions
from expeditions import forecast as forecast_expedition, reconcile as reconcile_expeditions
from observations import field_coverage, observation_requests
from planning import construction_plan, stock_ranges, timed_events
from readers import collect
from simulator import _Series, _date, _events, _number, _reject_constant, _scope, _timestamp, project


VERSION = "1.3.0"
MATERIALS = ("wood", "wine", "marble", "crystal", "sulfur")
DEITIES = dict(zip(("pan", "dioniso", "tique", "tea", "hefesto", "pluto"), (*MATERIALS, "gold")))
TIMER_PATHS = ("benevolence", "daily_blessing", "barbarians.rebuild")
OBSERVATION_SOURCES = {"capture", "transcription", "registry", "authorized_adapter"}
CATALOGUE_PATH = Path(__file__).resolve().parents[1] / "references/barbaros.json"
BUILDING_FIELDS = {"buildings": "level", "building_positions": "position"}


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


def _building_field(entity, path):
    domain, _, copy_key = path.partition(".")
    field = BUILDING_FIELDS.get(domain)
    if entity.startswith("city:") and field and copy_key and "." not in copy_key:
        return copy_key, field
    return None


def _building_inventory(fields):
    inventory = {}
    for (entity, path), row in sorted(fields.items()):
        building_field = _building_field(entity, path)
        if not building_field or type(row["value"]) is not int or row["value"] < 0:
            continue
        copy_key, field = building_field
        city = inventory.setdefault(entity.removeprefix("city:"), {})
        building = city.setdefault(copy_key, {"field_observed_at": {}, "field_source_ids": {}})
        building[field] = row["value"]
        building["field_observed_at"][field] = row["observed_at"]
        building["field_source_ids"][field] = row["source_id"]
    return inventory


def series_paths(entity, account, extra=()):
    if entity.startswith("city:"):
        yield from ((r, f"stocks.{r}", r, f"net_per_hour.{r}", f"capacity.{r}") for r in MATERIALS)
        yield "population", "population", "citizen", "population_per_hour", "population_capacity"
        yield "construction_slots", "construction.slots_available", "slot", None, "construction.slots_capacity"
    elif entity == "account:" + account:
        yield "gold", "treasury", "gold", "gold_net_per_hour", None
        yield "research_points", "research_points", "research_point", "research_per_hour", None
        yield "merchant_ships", "merchant_ships_available", "ship", None, "merchant_ships_total"
        yield "freighters", "freighters_available", "ship", None, "freighters_total"
        yield "favor", "favor", "favor", None, "favor_capacity"
    for row in extra:
        if row["entity"] == entity:
            rate = row.get("rate_path")
            if not rate and row.get("event_driven") is not True:
                raise ValueError(f"{entity}:{row['suffix']}: specify observed rate or event-driven behavior")
            yield row["suffix"], row["stock_path"], row["unit"], rate, row.get("capacity_path")


def _assemble_series(fields, paths):
    series = []
    changes = []
    for entity, inputs in sorted(paths.items()):
        for suffix, path, unit, rate_path, cap_path in inputs:
            key = f"{entity}:{suffix}"
            stock = fields.get((entity, path))
            if stock is None or stock["value"] is None:
                continue
            if stock.get("unit", unit) != unit:
                raise ValueError(f"{entity}.{path}: expected unit {unit}")
            row = {"key": key, "unit": unit, "observed_at": stock["observed_at"], "stock": stock["value"]}
            if rate_path is None:
                row["net_per_hour"] = 0
            for path, target in ((rate_path, "net_per_hour"), (cap_path, "maximum")):
                reading = fields.get((entity, path))
                if reading is None:
                    continue
                if field_time(reading) <= field_time(stock):
                    row[target] = reading["value"]
                else:
                    changes.append({
                        "id": f"{key}:{target}:observed:{reading['observed_at']}",
                        "key": key, "at": reading["observed_at"], target: reading["value"],
                    })
            series.append(row)
    return series, changes


def _timer_bounds(field):
    value = field["value"]
    if value is None:
        return None
    at = field_time(field)
    if "earliest_at" in value:
        early = _date(value["earliest_at"], "timer.earliest_at")
        late = _date(value["latest_at"], "timer.latest_at")
        if early > late:
            raise ValueError("timer: earliest_at is after latest_at")
        return early, late
    remaining = _number(value["remaining_seconds"], "timer.remaining_seconds", minimum=0)
    precision = _number(value.get("precision_seconds", 1), "timer.precision_seconds", minimum=0)
    return (at + timedelta(seconds=max(0, remaining - precision)), at + timedelta(seconds=remaining + precision))


def _timer_projection(field, at):
    bounds = _timer_bounds(field) if field else None
    if not bounds:
        return None
    early, late = bounds
    return {
        "observed_at": _timestamp(field_time(field)),
        "earliest_at": _timestamp(early), "latest_at": _timestamp(late),
        "remaining_seconds": [max(0, (x - at).total_seconds()) for x in bounds],
        "status": "running" if at < early else "window_open" if at < late else "verify_after_timer",
    }


def _sanctuary(fields, scope, at, series, changes):
    worship = defaultdict(list)
    for (entity, path), row in fields.items():
        if entity.startswith("city:") and path == "worship.deity" and row["value"] in DEITIES:
            worship[row["value"]].append(entity)
    deities = {}
    timers = []
    explicitly_changed = {(e["key"], _date(e["at"], "event.at")) for e in changes if "net_per_hour" in e}
    stocks = {row["key"]: row for row in series}
    for deity, material in DEITIES.items():
        entity = f"deity:{deity}"
        cities = sorted(worship[deity])
        donated = fields.get((entity, "favor_donated"))
        deity_fields = {path: fields.get((entity, path)) for path in TIMER_PATHS[:2]}
        if not cities and not donated and not any(deity_fields.values()):
            continue
        timers_by_path = {path: _timer_projection(field, at) for path, field in deity_fields.items()}
        deities[deity] = {
            "city_ids": [city.removeprefix("city:") for city in cities],
            "favor_donated_last_seen": donated["value"] if donated else None,
            "favor_observed_at": donated["observed_at"] if donated else None,
            "effective_bonus_by_city": {
                city.removeprefix("city:"): fields[(city, "worship.bonus_pct")]["value"]
                for city in cities if (city, "worship.bonus_pct") in fields
                and field_time(fields[(city, "worship.bonus_pct")]) >= field_time(fields[(city, "worship.deity")])
            },
            **timers_by_path,
        }
        for path, field in deity_fields.items():
            bounds = _timer_bounds(field) if field else None
            if bounds is None or not cities:
                continue
            early, late = bounds
            city_keys = [f"{city}:{material}" for city in cities]
            keys = [f"account:{scope['account_id']}:gold"] if material == "gold" else city_keys
            for key in sorted(stocks.keys() & set(keys)):
                target = key.rsplit(":", 1)[0]
                rate_path = "gold_net_per_hour" if material == "gold" else f"net_per_hour.{material}"
                reading = fields.get((target, rate_path))
                if (early == late and (key, early) in explicitly_changed) or (reading and field_time(reading) >= late):
                    continue
                stock = stocks[key]
                if early <= _date(stock["observed_at"], "stock.observed_at"):
                    stock["net_per_hour"] = None
                else:
                    timers.append({"id": f"{key}:{deity}:{path}:rate-check", "key": key,
                                   "at": _timestamp(early), "net_per_hour": None})
    return deities, timers


def _barbarian_reference(catalogue, level):
    if type(level) is not int or str(level) not in catalogue["levels"]:
        return None
    entry = dict(zip(catalogue["order"]["entry"], catalogue["levels"][str(level)], strict=True))
    for name in ("loot", "defenders"):
        entry[name] = dict(zip(catalogue["order"][name], entry[name], strict=True))
    group = "1-9" if level < 10 else "50" if level == 50 else f"{level // 10 * 10}-{level // 10 * 10 + 9}"
    return {**entry, "source": catalogue["sources"][group], "next_level_if_victory": min(level + 1, 50),
            "discrepancy": catalogue["differences"].get(str(level))}


def _villages(fields, entities, at):
    catalogue = json.loads(CATALOGUE_PATH.read_text(encoding="utf-8"))
    villages = {}
    for entity in sorted(entities):
        level = fields.get((entity, "barbarians.level"))
        level_value = level["value"] if level else None
        cycle = fields.get((entity, "barbarians.cycle"))
        row = {"level_last_seen": level_value, "level_observed_at": level["observed_at"] if level else None}
        row["field_observed_at"] = {}
        for path in ("wall_level", "status", "defenders", "loot", "field_size", "rebuild"):
            reading = fields.get((entity, f"barbarians.{path}"))
            value = reading["value"] if reading else None
            if not isinstance(value, dict) or value.get("level") != level_value or level_value is None:
                continue
            if cycle and field_time(reading) < field_time(cycle) and value.get("cycle") != cycle["value"]:
                continue
            row[path] = _timer_projection(reading, at) if path == "rebuild" else value["value"]
            row["field_observed_at"][path] = reading["observed_at"]
        row["reference"] = _barbarian_reference(catalogue, level_value)
        villages[entity.removeprefix("island:")] = row
    return {"catalogue_version": catalogue["reference_version"], "islands": villages}


def _research_route(task, account_entity, projected, events, at):
    if task is None:
        return None
    key = f"{account_entity}:research_points"
    points = projected.get(key)
    if points is None:
        return {"targets": task["objetivos"], "issues": ["research_points_missing"], "steps": []}
    steps = []
    dependencies = task.get("datos_pendientes", [])
    series = _Series.from_row({**points, "observed_at": _timestamp(at)})
    remaining_events = deque(event for event in _events({"events": events}, {key}).get(key, ()) if event[0] > at)
    for step in task["pasos"]:
        cost = _number(step.get("puntos"), "research cost", minimum=0, nullable=True)
        eta = _afford(series, remaining_events, cost) if cost is not None and not dependencies else None
        if eta is None:
            dependencies = dependencies or ["research_step_undetermined"]
        else:
            series.apply_event(f"scenario:research:{step['id']}", {"delta": -cost})
        steps.append({"id": step["id"], "name": step["nombre"], "points": cost, "affordable_at": _timestamp(eta)})
    return {"targets": task["objetivos"], "issues": dependencies, "steps": steps}


def _afford(series, events, cost):
    while series.stock is not None:
        if series.stock >= cost:
            return series.now
        if series.net_per_hour is None:
            return None
        eta = None
        if series.net_per_hour > 0:
            seconds = (cost - series.stock) / series.net_per_hour * 3600
            eta = series.now + timedelta(seconds=seconds)
        if not events or (eta is not None and eta < events[0][0]):
            if eta is not None:
                # Set a threshold reached analytically without rounding a purchase below zero.
                series.advance(eta)
                series.stock = cost
            return eta
        at = events[0][0]
        series.advance(at)
        while events and events[0][0] == at:
            _, event_id, changes = events.popleft()
            series.apply_event(event_id, changes)
    return None


def mirror(request):
    scope = _scope(request)
    at = _date(request["as_of"], "as_of")
    selected, conflicts = select_fields(request["fields"], at)
    fields = {key: value for key, value in selected.items() if key not in conflicts}
    entities = set(request.get("entities", ())) | {entity for entity, _ in selected}
    account_entity = f"account:{scope['account_id']}"
    extra = request.get("series_definitions", [])
    paths = {e: list(series_paths(e, scope["account_id"], extra)) for e in entities | {account_entity}}
    series, observed_changes = _assemble_series(fields, paths)
    stocks = {row["key"]: row for row in series}
    stock_keys = stocks.keys()
    timed, dated_uncertain = _expedition_credits(request.get("expedition_returns", ()), stocks, scope, at)
    events = [*request.get("events", ()), *timed]
    estimates = timed_events(request.get("uncertainty", {}).get("events", []))
    if {r["id"] for r in events} & {r["id"] for r in estimates}:
        raise ValueError("a stock event cannot be both recorded and estimated")
    changes = [e for e in events if e["key"] in stock_keys] + observed_changes
    deities, timer_changes = _sanctuary(fields, scope, at, series, changes)
    changes += timer_changes
    baseline = {**scope, "snapshot_id": request["snapshot_id"], "as_of": _timestamp(at), "series": series, "events": changes}
    next_events = [e for e in estimates if e["key"] in stock_keys]
    calculation = project({**baseline, "events": changes + next_events})
    for row in calculation["series"]:
        if row["key"] in dated_uncertain:
            row["issues"].append("expedition_return_overlaps_stock_observation")
    projected = {row["key"]: row for row in calculation["series"]}
    island_entities = {e for e in entities if e.startswith("island:")}
    research_events = [e for e in (*changes, *next_events) if e["key"] == f"{account_entity}:research_points"]
    research_route = fields.get((account_entity, "research.route"), {}).get("value")
    research_options = fields.get((account_entity, "research.options"), {}).get("value") or []
    output = {
        **calculation, "model_version": VERSION,
        "building_inventory": _building_inventory(fields),
        "barbarians": _villages(fields, island_entities, at),
        "sanctuary": deities,
        "timers": {f"{entity}:{path}": _timer_projection(row, at) for (entity, path), row in fields.items()
                   if path.endswith(".timer")},
        "protected_coverage": _protection(fields, projected),
        "research_route": _research_route(research_route, account_entity, projected, research_events, at),
        "research_options": [_research_route(route, account_entity, projected, research_events, at) for route in research_options],
        "unanchored_event_ids": [e["id"] for e in (*events, *estimates) if e["key"] not in stock_keys],
        "expedition_returns_needing_fresh_stock": sorted({e for ids in dated_uncertain.values() for e in ids}),
        "conflicting_fields": [list(key) for key in sorted(conflicts)],
        "missing_series": sorted(f"{e}:{key}" for e, entries in paths.items() for key, *_ in entries
                                 if f"{e}:{key}" not in stock_keys),
    }
    if "uncertainty" in request:
        output["stock_ranges"] = stock_ranges(baseline, request["uncertainty"], next_events, projected)
    if extra:
        output["series_definitions"] = extra
    if request.get("field_coverage") is not None:
        coverage = request["field_coverage"]
        model_fields = {(e, path) for e, entries in paths.items() for _, stock, _, rate, cap in entries
                        for path in (stock, rate, cap) if path is not None}
        output["field_coverage"] = field_coverage(fields, model_fields, at, coverage["max_age_minutes"])
    return output


def _expedition_credits(events, stocks, scope, at):
    usable, uncertain = [], defaultdict(set)
    for event in events:
        if event["scope"] != scope:
            raise ValueError("expedition return account or world does not match")
        first = _date(event["earliest_at"], "return.earliest_at")
        last = _date(event["at"], "return.at")
        observed = _date(event["observed_at"], "return.observed_at")
        if not first <= last <= observed:
            raise ValueError("invalid expedition return timestamp")
        if observed > at:
            continue
        stock = stocks.get(event["key"])
        if stock is not None and first <= _date(stock["observed_at"], "stock.observed_at") < last:
            uncertain[event["key"]].add(event["id"])
            stock["net_per_hour"] = None
            continue
        usable.append(event)
    return usable, uncertain


def _protection(fields, projected):
    coverage = {}
    for (entity, path), row in fields.items():
        if not entity.startswith("city:") or not path.startswith("protected."):
            continue
        key = f"{entity}:{path.removeprefix('protected.')}"
        target = _number(row["value"], "protected stock", minimum=0, nullable=True)
        stock = projected.get(key, {}).get("stock")
        coverage[key] = {"target": target, "observed_at": row["observed_at"],
                         "shortfall": max(0, target - stock) if stock is not None and target is not None else None}
    return coverage


def _compare_reading(row, prediction, tolerances):
    entity, path = field_key(row)
    building_field = _building_field(entity, path)
    if building_field and type(row["value"]) is int and row["value"] >= 0:
        copy_key, field = building_field
        inventory = prediction.get("building_inventory", {}).get(entity.removeprefix("city:"), {})
        expected = inventory.get(copy_key, {}).get(field)
        return {**_compare_value(row["value"], expected), "baseline": "last_observation"}
    for suffix, stock_path, unit, rate_path, cap_path in series_paths(
        entity, prediction["account_id"], prediction.get("series_definitions", [])
    ):
        fields = {stock_path: "stock", rate_path: "net_per_hour"}
        if suffix in MATERIALS:
            fields[cap_path] = "maximum"
        predicted_field = fields.get(path)
        if predicted_field is None:
            continue
        if predicted_field in ("stock", "maximum") and row.get("unit", unit) != unit:
            return {"status": "different_unit"}
        key = f"{entity}:{suffix}"
        series = next((s for s in prediction["series"] if s["key"] == key), None)
        expected = series[predicted_field] if series else None
        tolerance = _number(tolerances.get(key, 0), "absolute_tolerance", minimum=0) if path == stock_path else 0
        return _compare_value(row["value"], expected, tolerance)
    if entity.startswith("island:") and path.startswith("barbarians."):
        return _compare_village(row, prediction["barbarians"]["islands"].get(entity.removeprefix("island:"), {}))
    if entity.startswith("deity:") and path in TIMER_PATHS[:2]:
        timer = prediction["sanctuary"].get(entity.removeprefix("deity:"), {}).get(path)
        return _compare_timer(row, timer)
    if path.endswith(".timer"):
        return _compare_timer(row, prediction["timers"].get(f"{entity}:{path}"))
    return {"status": "no_comparable_forecast"}


def _compare_timer(row, timer):
    observed = _timer_bounds(row)
    if timer is None or observed is None:
        return {"status": "no_comparable_forecast"}
    early, late = (_date(timer[k], k) for k in ("earliest_at", "latest_at"))
    gap = max((observed[0] - late).total_seconds(), (early - observed[1]).total_seconds(), 0)
    return {"status": "diverged" if gap else "within_tolerance", "absolute_error_seconds": gap,
            "projected_window": [timer["earliest_at"], timer["latest_at"]],
            "observed_window": [_timestamp(t) for t in observed]}


def _compare_village(row, village):
    path = row["path"].removeprefix("barbarians.")
    level = village.get("level_last_seen")
    value = row["value"]
    if path == "level":
        return {**_compare_value(value, level), "baseline": "last_observation"}
    if not isinstance(value, dict) or level is None or value.get("level") != level:
        return {"status": "no_comparable_forecast"}
    if path == "rebuild":
        return _compare_timer(row, village.get(path))
    expected = village.get(path)
    baseline = "last_observation"
    if expected is None:
        expected = (village.get("reference") or {}).get(path)
        baseline = "community_reference"
    observed = value["value"]
    if isinstance(expected, dict) and isinstance(observed, dict):
        values = {k: _compare_value(v, expected.get(k)) for k, v in observed.items() if expected.get(k) is not None}
        statuses = {v["status"] for v in values.values()}
        status = "diverged" if "diverged" in statuses else "within_tolerance" if values else "no_comparable_forecast"
        return {"status": status, "baseline": baseline, "components": values}
    return {**_compare_value(observed, expected), "baseline": baseline}


def _compare_value(observed, expected, tolerance=0):
    if type(observed) not in (int, float) or expected is None:
        return {"status": "no_comparable_forecast"}
    delta = observed - expected
    return {"status": "diverged" if abs(delta) > tolerance else "within_tolerance", "observed": observed,
            "projected": expected, "delta": delta, "absolute_error": abs(delta), "absolute_tolerance": tolerance}


def feedback(request):
    scope = _scope(request)
    batch = request["batch"]
    if _scope(batch) != scope or batch["kind"] != "observation_batch":
        raise ValueError("observation batch account, world or kind does not match")
    collected = _date(batch["created_at"], "batch.created_at")
    source_kinds = {s["id"]: s["kind"] for s in batch["data"]["sources"]}
    incoming = [f for f in batch["data"]["fields"] if source_kinds[f["source_id"]] in OBSERVATION_SOURCES]
    current, tied = select_fields(request.get("anchors", []), collected)
    by_time = defaultdict(list)
    for row in incoming:
        if field_time(row) <= collected:
            by_time[field_time(row)].append(row)
    previous = request.get("previous")
    if previous and _scope(previous["request"]) != scope:
        raise ValueError("previous projection account or world does not match")
    issued = _date(previous["created_at"], "projection.created_at") if previous else collected
    coverage = defaultdict(int)
    replay = {}
    comparisons = []
    updates = {}
    for at, rows in sorted(by_time.items()):
        selected, dirty = select_fields(rows, at)
        for key, row in selected.items():
            prior = current.get(key)
            reconciliation = "update"
            if key in dirty or (prior and at == field_time(prior) and key in tied):
                reconciliation = "conflict"
            elif prior and at <= field_time(prior):
                reconciliation = "stale" if at < field_time(prior) else (
                    "duplicate" if (row["value"], row.get("unit")) == (prior["value"], prior.get("unit")) else "conflict"
                )
            result = {"status": "no_prior_forecast"}
            if previous and issued < at and reconciliation not in {"duplicate", "conflict"}:
                if at not in replay:
                    replay[at] = mirror({**previous["request"], "as_of": _timestamp(at)})
                result = _compare_reading(row, replay[at], request.get("stock_tolerance", {}))
            if result["status"] == "different_unit":
                reconciliation = "conflict"
            if reconciliation == "update":
                updates[key] = row
            if reconciliation == "conflict" and (prior is None or at >= field_time(prior)):
                updates.pop(key, None)
            coverage[reconciliation] += 1
            comparisons.append({"entity": key[0], "path": key[1], "observed_at": row["observed_at"],
                                "source_id": row["source_id"], "reconciliation": reconciliation, **result})
    return {"model_version": VERSION, **scope, "batch_id": batch["id"],
            "projection_id": previous["id"] if previous else None, "coverage": dict(coverage),
            "comparisons": comparisons, "anchor_updates": list(updates.values())}


def calibrate(request):
    """Test a local rate correction on the newest, unused clean interval."""
    scope = _scope(request)
    regime, key = request["regime"], request["key"]
    usable = []
    for row in request["windows"]:
        if _scope(row) != scope or row["regime"] != regime or row["key"] != key:
            raise ValueError("calibration windows must share account, world, series and regime")
        start, end = (_date(row[name], name) for name in ("start", "end"))
        hours = (end - start).total_seconds() / 3600
        if hours <= 0:
            raise ValueError("calibration interval must have a positive duration")
        if row.get("verified_clean") is not True or not row.get("evidence_ref"):
            continue
        residual = _number(row["residual"], "residual")
        usable.append((start, end, hours, residual))
    usable.sort()
    if len(usable) < 3 or any(left[1] > right[0] for left, right in zip(usable, usable[1:])):
        return {"status": "insufficient_independent_windows", "usable_windows": len(usable)}
    training = [residual / hours for _, _, hours, residual in usable[:-1]]
    correction = median(training)
    _, _, hours, held_out = usable[-1]
    after = abs(held_out - correction * hours)
    improves = all(value * correction > 0 for value in training) and after < abs(held_out)
    return {"status": "candidate" if improves else "rejected", "delta_per_hour": correction if improves else None,
            "error_before": abs(held_out), "error_after": after, "usable_windows": len(usable)}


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
