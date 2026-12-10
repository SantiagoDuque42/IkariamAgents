"""Forecast NPC expedition milestones and compare them with independent game evidence."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
from zoneinfo import ZoneInfo

from simulator import _date, _number, _scope, _text, _timestamp


MATERIALS = ("wood", "wine", "marble", "crystal", "sulfur")
RESOURCES = (*MATERIALS, "gold")
SOURCES = {"expedition_departure": "military_movement", "village_arrival": "military_movement",
           "battle_report": "military_report", "loot_loading_start": "merchant_fleet",
           "loot_loading_end": "merchant_fleet", "barbarian_return": "city_news"}
FORECAST_TIMES = {"expedition_departure": "launch", "village_arrival": "target_arrival", "battle_report": "battle_end",
                  "loot_loading_start": "load_start", "loot_loading_end": "load_end", "barbarian_return": "return_arrival"}
STAGES = {"outbound": ("expedition_departure", "village_arrival"), "combat": ("village_arrival", "battle_report"),
          "loading": ("loot_loading_start", "loot_loading_end"), "return": ("loot_loading_end", "barbarian_return")}


def _window(value):
    if value is None:
        return None
    early, late = (_date(value[key], key) for key in ("earliest_at", "latest_at"))
    if late < early:
        raise ValueError("time window ends before it starts")
    return early, late


def _time(bounds):
    return dict(zip(("earliest_at", "latest_at"), map(_timestamp, bounds))) if bounds else None


def _duration(value):
    if value is None:
        return None
    low, high = value if isinstance(value, (tuple, list)) else (value, value)
    return (_number(low, "minimum duration", minimum=0), _number(high, "maximum duration", minimum=low))


def _add(window, duration):
    return tuple(at + timedelta(seconds=seconds) for at, seconds in zip(window, duration)) if window and duration else None


def _quantity(value, name, minimum=0):
    if type(value) is not int or value < minimum:
        raise ValueError(f"{name}: expected an integer of at least {minimum}")
    return value


def _loot(values):
    if values.keys() - set(RESOURCES):
        raise ValueError("unrecognized loot resource")
    return {key: _quantity(value, key) for key, value in values.items()}


def _identity(value):
    return tuple(_text(value[key], key) for key in ("city_id", "island_id"))


def _sample_summary(samples):
    outcomes = sorted({sample["winner"] for sample in samples})
    if set(outcomes) - {"attack", "defense", "draw", "undetermined"}:
        raise ValueError("unrecognized combat outcome")
    summary = {"outcomes": outcomes}
    for metric, minimum in (("rounds", 1), ("own_losses", 0)):
        values = [_quantity(sample[metric], metric, minimum) for sample in samples if sample.get(metric) is not None]
        summary[metric] = [min(values), max(values)] if values else None
    return summary


def _battle_end(arrival, samples, timings, issues):
    if samples and timings.get("combat") is not None:
        return _add(arrival, timings["combat"])
    first = timings.get("first_round")
    rounds = [s.get("rounds") for s in samples]
    if not arrival or not rounds or any(n is None for n in rounds) or first is None:
        issues.append("battle_timing_pending")
        return None
    cadence = timings.get("round")
    if cadence is None and max(rounds) > 1:
        issues.append("round_interval_pending")
        return None
    cadence = cadence or (0, 0)
    delay = (first[0] + (min(rounds) - 1) * cadence[0], first[1] + (max(rounds) - 1) * cadence[1])
    return _add(arrival, delay)


def _timings(request, order, created, expected_total):
    inputs = dict(request.get("durations", {}))
    profile = request.get("timing_profile")
    if profile and _scope(profile) == _scope(request) and _identity(profile) == _identity(order):
        route_matches = order.get("route") == profile.get("route") == "same_island"
        version_matches = order.get("game_version") == profile["game_version"]
        if route_matches and version_matches and created <= _date(profile["review_after"], "timing profile review_after"):
            low, high = profile.get("loading_material_range", (None, None))
            within_range = None not in (low, high, expected_total) and low <= expected_total <= high
            for name, duration in profile["durations"].items():
                if name != "loading" or within_range:
                    inputs.setdefault(name, duration)
    models = sorted(request.get("calibrated_timings", []), key=lambda model: _date(model["validated_at"], "calibrated timing.validated_at"))
    for model in models:
        if model.get("status") != "active" or _scope(model) != _scope(request):
            continue
        if model["context"] != timing_context(order, model["stage"]):
            continue
        if created > _date(model["review_after"], "calibrated timing.review_after"):
            continue
        if created <= _date(model["validated_at"], "calibrated timing.validated_at"):
            continue
        band = model.get("material_range")
        if model["stage"] == "loading" and (band is None or expected_total is None or not band[0] <= expected_total <= band[1]):
            continue
        if model["stage"] not in request.get("durations", {}):
            inputs[model["stage"]] = {"seconds": model["seconds"], "source_ref": model["source_ref"]}
    return {name: _duration(item["seconds"]) for name, item in inputs.items()
            if _text(item["source_ref"], f"{name}.source_ref")}


def timing_context(order, stage):
    context = {key: order.get(key) for key in ("city_id", "island_id", "game_version", "route", "timing_regime")}
    if stage == "combat":
        context["level"] = order.get("level")
        context["combat_regime"] = order.get("combat_regime")
    return context


def forecast(request):
    """Freeze one revision of a planned or issued order, without crediting its loot."""
    scope = _scope(request)
    order = request["order"]
    order_key = _text(order["order_key"], "order_key")
    _identity(order)
    _text(order["source_ref"], "order.source_ref")
    state = order["state"]
    if state not in {"planned", "issued", "unknown", "failed", "cancelled"}:
        raise ValueError("unrecognized order state")
    created = _date(request["created_at"], "created_at")
    launch = _window(order.get("launch"))
    if state == "issued" and launch and launch[0] > created:
        raise ValueError("an issued order cannot depart after the receipt")

    verified_battle = request.get("verified_battle")
    offered_loot = request.get("offered_loot", {})
    cargo = _loot(verified_battle.get("loot", offered_loot) if verified_battle else offered_loot)
    capacity = request.get("loot_capacity")
    if capacity is not None:
        _quantity(capacity, "loot_capacity")
    offered = sum(cargo[key] for key in MATERIALS) if all(key in cargo for key in MATERIALS) else None
    load_size = min(capacity, offered) if capacity is not None and offered is not None else None
    timings = _timings(request, order, created, load_size)
    etas = request.get("etas", {})
    dated = {key: _window(value) for key, value in etas.items() if _text(value["source_ref"], f"{key}.source_ref")}
    samples = request.get("combat_samples", [])
    combat = _sample_summary(samples)
    issues = []
    arrival = dated.get("target_arrival") or _add(launch, timings.get("outbound"))
    if arrival is None:
        issues.append("target_arrival_pending")
    if arrival and launch and arrival[1] < launch[0]:
        raise ValueError("target arrival precedes departure")
    if verified_battle:
        _text(verified_battle["source_ref"], "verified_battle.source_ref")
        seen_at = _date(verified_battle["observed_at"], "verified_battle.observed_at")
        if seen_at > created:
            raise ValueError("battle observation follows forecast creation")
        battle_end = _window(verified_battle["occurred"])
        if battle_end is None or battle_end[1] > seen_at:
            raise ValueError("battle end must precede its observation")
        outcome = verified_battle["winner"]
        victories = outcome == "attack"
        combat = {**_sample_summary([verified_battle]), "report_ref": verified_battle["source_ref"]}
        winning_end = battle_end if victories else None
    else:
        winning_samples = [s for s in samples if s["winner"] == "attack"]
        victories = bool(winning_samples)
        battle_end = _battle_end(arrival, samples, timings, issues)
        winning_end = battle_end
        if victories and len(winning_samples) != len(samples):
            winning_end = _battle_end(arrival, winning_samples, timings, issues)
    if battle_end and arrival and battle_end[1] < arrival[0]:
        raise ValueError("battle end precedes target arrival")

    full_cargo = victories and load_size is not None and load_size == offered
    expected_total = load_size if victories else None
    expected_cargo = cargo if full_cargo else {key: cargo[key] for key in ("gold",) if victories and key in cargo}
    load_start = dated.get("load_start") or winning_end
    load_end = dated.get("load_end") or _add(load_start, timings.get("loading"))
    back = dated.get("return_arrival") or _add(load_end, timings.get("return"))
    dates = [entry for entry in (launch, arrival, battle_end, load_start, load_end, back) if entry]
    if any(right[1] < left[0] for left, right in zip(dates, dates[1:])):
        raise ValueError("expedition milestones are out of sequence")
    if back is None:
        issues.append("return_eta_pending")
    if victories and load_end is None and not dated.get("return_arrival"):
        issues.append("loot_loading_pending")

    identity = sha256(json.dumps(request, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:24]
    return {
        **scope, "id": identity, "created_at": _timestamp(created), "order_key": order_key, "order": order,
        "target_arrival": _time(arrival), "battle_end": _time(battle_end), "load_start": _time(load_start), "load_end": _time(load_end),
        "return_arrival": _time(back), "combat": combat, "expected_cargo": expected_cargo,
        "duration_assumptions": timings,
        "expected_material_total": expected_total, "full_cargo_expected_on_victory": full_cargo,
        "return_assumption": "merchant_eta" if "return_arrival" in dated else "victory_and_loading",
        "issues": list(dict.fromkeys(issues)),
    }


def _local_minute(literal, zone):
    minute = datetime.strptime(literal, "%d.%m.%Y %H:%M")
    choices = set()
    for fold in (0, 1):
        utc = minute.replace(tzinfo=zone, fold=fold).astimezone(timezone.utc)
        if utc.astimezone(zone).replace(tzinfo=None) == minute:
            choices.add(utc)
    if len(choices) != 1:
        raise ValueError("local event minute is ambiguous or invalid")
    return choices.pop()


def _city_news(request, scope):
    """Use MAYOR's verified incremental reading and retain the log's minute resolution."""
    events, pending = [], []
    for batch in request.get("city_news", []):
        if (batch["cuenta"], batch["mundo"], batch["servidor"]) != (
            request["account_alias"], scope["world"], request["server_code"]
        ):
            raise ValueError("MAYOR reading is from another world, server or account")
        if batch["estado"] not in {"incremental", "completo", "prefijo_verificado"}:
            continue
        read_at = _date(batch["observed_at"], "MAYOR observed_at")
        zone = ZoneInfo(request["time_zone"])
        for row in batch["events"]:
            try:
                minute = _local_minute(row["game_minute"], zone)
                if minute > read_at:
                    raise ValueError("city event is later than the reading")
            except ValueError as exc:
                pending.append({"event_id": row["event_id"], "reason": str(exc)})
                continue
            late = min(read_at, minute + timedelta(minutes=1, microseconds=-1))
            events.append({**row, **scope, "kind": "barbarian_return", "source": "city_news",
                           "observed_at": _timestamp(read_at), "occurred": _time((minute, late))})
    return events, pending


def _forecast_history(forecasts, scope, at):
    history = defaultdict(list)
    by_id = {}
    for item in forecasts:
        if _scope(item) != scope:
            raise ValueError("forecast account or world does not match")
        if item["id"] in by_id:
            if by_id[item["id"]] != item:
                raise ValueError("conflicting copies of the same forecast")
            continue
        by_id[item["id"]] = item
        if _date(item["created_at"], "forecast.created_at") <= at:
            history[item["order_key"]].append(item)
    for ordered in history.values():
        ordered.sort(key=lambda f: (_date(f["created_at"], "forecast.created_at"), f["id"]))
        ids = {_identity(f["order"]) for f in ordered}
        movements = {f["order"]["movement_id"] for f in ordered if f["order"].get("movement_id")}
        if len(ids) != 1 or len(movements) > 1:
            raise ValueError("incompatible revisions of the same expedition")
    return history


def _collect_evidence(events, scope, at):
    by_id, conflicts = {}, set()
    links = ("island_id", "level", "movement_id", "order_key")
    facts = ("kind", "city_id", "cargo", "cargo_complete", "winner", "rounds", "own_losses")
    for event in events:
        if _scope(event) != scope:
            raise ValueError("evidence account or world does not match")
        kind = event["kind"]
        event_id = _text(event["event_id"], "event_id")
        if event.get("source") != SOURCES.get(kind) or kind not in SOURCES:
            raise ValueError("milestone evidence does not come from its expected game view")
        _text(event["source_ref"], "evidence.source_ref")
        observed_at = _date(event["observed_at"], "observed_at")
        if observed_at > at:
            continue
        window = _window(event["occurred"])
        if window is None or window[1] > observed_at:
            raise ValueError("event time must be known and precede its observation")
        if kind == "barbarian_return":
            _loot(event["cargo"])
        elif kind == "battle_report":
            _sample_summary([event])

        old = by_id.get(event_id)
        if old is not None:
            old_time = _window(old["occurred"])
            differing_link = any(event.get(k) is not None and old.get(k) is not None and event[k] != old[k] for k in links)
            if old_time[0] != window[0] or differing_link or any(event.get(k) != old.get(k) for k in facts):
                conflicts.add(event_id)
                continue
            dated = old if observed_at <= _date(old["observed_at"], "observed_at") else event
            event = {**dated, **{k: event.get(k) if event.get(k) is not None else old.get(k) for k in links}}
        by_id[event_id] = event
    return [e for k, e in by_id.items() if k not in conflicts], sorted(conflicts)


def _identified(event, history, settled):
    returned_at = _window(event["occurred"])
    candidates = []
    explicit = bool(event.get("order_key") or event.get("movement_id"))
    for key, revisions in history.items():
        order = revisions[-1]["order"]
        if order["city_id"] != event["city_id"] or order["state"] in {"failed", "cancelled"}:
            continue
        if any(event.get(field) is not None and event[field] != order.get(field) for field in ("level", "island_id")):
            continue
        launch = _window(order.get("launch"))
        if launch and returned_at[1] < launch[0]:
            continue
        if explicit:
            if event.get("order_key") in (None, key) and (not event.get("movement_id") or any(
                event["movement_id"] == f["order"].get("movement_id") for f in revisions
            )):
                candidates.append(key)
        elif order["state"] == "issued" and launch and key not in settled:
            candidates.append(key)

    if len(candidates) != 1:
        return None, "ambiguous_order" if candidates else "unmatched_order"
    key = candidates[0]
    if explicit:
        return key, "verified_identity"
    prior = _prior(history[key], event)
    if event["kind"] == "barbarian_return" and prior and _matches_cargo(event, prior):
        predicted = _window(prior["return_arrival"])
        if predicted and predicted[0] <= returned_at[1] and returned_at[0] <= predicted[1]:
            return key, "unique_issued_order_and_matching_log"
    return None, "requires_movement_or_receipt_link"


def _prior(history, evidence, *, first=False):
    at = _window(evidence["occurred"])[0]
    eligible = [f for f in history if _date(f["created_at"], "forecast.created_at") < at]
    return (eligible[0] if first else eligible[-1]) if eligible else None


def _matches_cargo(event, forecast):
    expected = forecast["expected_cargo"]
    observed = event["cargo"]
    return (event.get("cargo_complete") is True and forecast["full_cargo_expected_on_victory"] and "gold" in expected
            and all(expected.get(key, 0) == observed.get(key, 0) for key in RESOURCES))


def _offset(observed, expected):
    if not observed or not expected:
        return None
    low = (observed[0] - expected[1]).total_seconds()
    high = (observed[1] - expected[0]).total_seconds()
    return {"seconds": [low, high], "overlaps": low <= 0 <= high}


def _compare(event, forecast):
    if forecast is None:
        return {"status": "no_prior_forecast"}
    occurred = _window(event["occurred"])
    kind = event["kind"]
    predicted = forecast["order"].get("launch") if kind == "expedition_departure" else forecast.get(FORECAST_TIMES[kind])
    result = {"forecast_id": forecast["id"], "time": _offset(occurred, _window(predicted))}
    matches = []
    if kind == "battle_report":
        combat = forecast["combat"]
        outcomes = combat["outcomes"]
        result["winner_matches"] = event["winner"] in outcomes if outcomes else None
        if result["winner_matches"] is not None:
            matches.append(result["winner_matches"])
        for key in ("rounds", "own_losses"):
            actual, estimate = event.get(key), combat[key]
            if actual is not None and estimate is not None:
                result[key + "_difference"] = [actual - estimate[1], actual - estimate[0]]
                matches.append(estimate[0] <= actual <= estimate[1])
    elif kind == "barbarian_return":
        expected = forecast["expected_cargo"]
        seen = event["cargo"]
        compared = expected.keys() if event.get("cargo_complete") else expected.keys() & seen.keys()
        result["loot_difference"] = {key: seen.get(key, 0) - expected[key] for key in sorted(compared)}
        matches.extend(value == 0 for value in result["loot_difference"].values())
        total = forecast["expected_material_total"]
        if total is not None and event.get("cargo_complete"):
            result["material_total_difference"] = sum(seen.get(key, 0) for key in MATERIALS) - total
            matches.append(result["material_total_difference"] == 0)
    if result["time"] is not None:
        matches.append(result["time"]["overlaps"])
    result["status"] = "difference" if False in matches else "matches_comparable_fields" if matches else "not_comparable"
    return result


def _observed_durations(row, forecasts):
    events = {kind: row[kind]["evidence"] for kind in SOURCES
              if kind in row and row[kind]["match"] == "verified_identity"}
    stages = {}
    if row["return_status"] == "conflicting_evidence":
        events.pop("barbarian_return", None)
    if any(_window(b["occurred"])[1] < _window(a["occurred"])[0]
           for a, b in zip(events.values(), list(events.values())[1:])):
        return stages
    for stage, (start_kind, finish_kind) in STAGES.items():
        first, last = events.get(start_kind), events.get(finish_kind)
        if not first or not last:
            continue
        start, end = _window(first["occurred"]), _window(last["occurred"])
        seconds = [max(0, (end[0] - start[1]).total_seconds()), (end[1] - start[0]).total_seconds()]
        if seconds[1] < seconds[0]:
            continue
        measured = {"measured_seconds": seconds, "source_refs": [first["source_ref"], last["source_ref"]],
                    "event_ids": [first["event_id"], last["event_id"]], "finished_at": _timestamp(end[1]),
                    "observed_at": max((_date(e["observed_at"], "observed_at") for e in (first, last))),
                    "context": timing_context(forecasts[-1]["order"], stage)}
        origin = _prior(forecasts, last)
        if origin:
            if expected := origin.get("duration_assumptions", {}).get(stage):
                measured["predicted_seconds"] = expected
                measured["forecast_id"] = origin["id"]
        if stage == "loading":
            returned = events.get("barbarian_return", {})
            if returned.get("cargo_complete") and row.get("return_status") == "confirmed":
                measured["materials"] = sum(returned["cargo"].get(m, 0) for m in MATERIALS)
        measured["observed_at"] = _timestamp(measured["observed_at"])
        stages[stage] = measured
    return stages


def _calibration_sample(order_key, event, first, latest):
    initial = _compare(event, first)
    revised = _compare(event, latest)
    if initial["status"] in {"no_prior_forecast", "not_comparable"}:
        return None
    milestone = event["kind"]
    identity = sha256(f"{order_key}\n{milestone}\n{event['event_id']}".encode()).hexdigest()[:24]
    return {"id": f"raid-calibration:{identity}", "order_key": order_key, "milestone": milestone,
            "event_id": event["event_id"], "observed_window": event["occurred"],
            "source_ref": event["source_ref"], "initial": initial, "last_before_event": revised}


def material_events(order_key, evidence):
    return_id = sha256(order_key.encode()).hexdigest()[:24]
    return [{"id": f"raid:{return_id}:return:{key}", "scope": _scope(evidence),
             "key": f"city:{evidence['city_id']}:{key}", "at": evidence["occurred"]["latest_at"],
             "earliest_at": evidence["occurred"]["earliest_at"], "observed_at": evidence["observed_at"],
             "delta": evidence["cargo"][key], "source_ref": evidence["source_ref"], "event_id": evidence["event_id"]}
            for key in MATERIALS if evidence["cargo"].get(key, 0) > 0]


def reconcile(request):
    """Link reports and returns to a unique expedition and preserve the original comparison."""
    scope = _scope(request)
    at = _date(request["as_of"], "as_of")
    history = _forecast_history(request["forecasts"], scope, at)
    from_mayor, pending = _city_news(request, scope)
    observations, conflicts = _collect_evidence([*request.get("observations", []), *from_mayor], scope, at)
    pending.extend({"event_id": e, "reason": "conflicting_observations"} for e in conflicts)
    assigned = defaultdict(list)
    observations.sort(key=lambda e: (not (e.get("movement_id") or e.get("order_key")), _window(e["occurred"])[0]))
    for event in observations:
        settled = {order for (order, kind), matched in assigned.items() if kind == "barbarian_return" and len(matched) == 1
                   and matched[0][1] == "verified_identity"}
        key, basis = _identified(event, history, settled)
        if key is None:
            pending.append({"event_id": event["event_id"], "reason": basis})
        else:
            assigned[(key, event["kind"])].append((event, basis))

    results, credits, samples = [], [], []
    for key, forecasts in history.items():
        last = forecasts[-1]
        end = _window(last["return_arrival"])
        state = last["order"]["state"]
        waiting = "past_eta_awaiting_evidence" if end and at > end[1] else "awaiting_evidence"
        row = {"order_key": key, "forecast_id": last["id"], "state": state,
               "return_status": waiting if state == "issued" else "dispatch_unverified" if state == "unknown" else "not_dispatched"}
        candidates = {}
        for kind in SOURCES:
            matches = assigned[(key, kind)]
            if len(matches) > 1:
                pending.extend({"event_id": e["event_id"], "reason": "multiple_observations_for_milestone"}
                               for e, _ in matches)
                if kind == "barbarian_return":
                    row["return_status"] = "conflicting_evidence"
                continue
            if not matches:
                continue
            event, basis = matches[0]
            prior = _prior(forecasts, event)
            first = _prior(forecasts, event, first=True)
            row[kind] = {"match": basis, "evidence": event, "comparison": _compare(event, prior)}
            if first and first is not prior:
                row[kind]["first_forecast_comparison"] = _compare(event, first)
            if sample := _calibration_sample(key, event, first, prior):
                candidates[kind] = sample
        if returned := row.get("barbarian_return"):
            event = returned["evidence"]
            battle = row.get("battle_report", {}).get("evidence")
            if battle and (_window(event["occurred"])[1] < _window(battle["occurred"])[0]
                           or (battle["winner"] != "attack" and any(event["cargo"].values()))):
                pending.append({"event_id": event["event_id"], "reason": "conflicting_battle_and_return"})
                row["return_status"] = "conflicting_evidence"
            else:
                row["return_status"] = "confirmed" if event.get("cargo_complete") else "confirmed_partial_cargo"
                credits.extend(material_events(key, event))
        if durations := _observed_durations(row, forecasts):
            row["durations"] = durations
        for kind, sample in candidates.items():
            if kind != "barbarian_return" or row["return_status"] in {"confirmed", "confirmed_partial_cargo"}:
                samples.append(sample)
        results.append(row)
    return {**scope, "as_of": _timestamp(at), "expeditions": results, "pending": pending, "material_events": credits,
            "calibration_samples": samples}
