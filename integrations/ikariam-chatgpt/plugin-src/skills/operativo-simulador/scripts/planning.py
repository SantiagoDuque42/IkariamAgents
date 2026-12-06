"""Project resource ranges and the material deadlines of construction queues."""

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from decimal import Decimal, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP

from simulator import _date, _number, _text, _timestamp, project


MATERIALS = ("wood", "wine", "marble", "crystal", "sulfur")
REDUCERS = dict(zip(MATERIALS, ("carpinteria", "prensa_vino", "oficina_arquitecto", "optico", "area_pirotecnica")))
ROUNDING = {"floor": ROUND_FLOOR, "up": ROUND_CEILING, "nearest": ROUND_HALF_UP}


def _range(value, label):
    low, high = value
    return _number(low, label), _number(high, label, minimum=low)


def timed_events(rows):
    """Normalize estimated events once and preserve both their window and nominal effect."""
    by_id = {}
    for row in rows:
        event_id = _text(row["id"], "event.id")
        _text(row["source_ref"], "event.source_ref")
        if {"net_per_hour", "minimum", "maximum"} & row.keys():
            raise ValueError(f"event {event_id}: estimated effects must express a stock delta")
        low, high = _range(row["delta_range"], "delta_range")
        _number(row["delta"], "delta", minimum=low)
        if row["delta"] > high:
            raise ValueError(f"event {event_id}: nominal delta outside range")
        earliest = _date(row["earliest_at"], "event.earliest_at")
        latest = _date(row["latest_at"], "event.latest_at")
        eta = _date(row["at"], "event.at")
        if not earliest <= eta <= latest:
            raise ValueError(f"event {event_id}: ETA outside its window")
        entry = {**row, "at": _timestamp(eta), "earliest_at": _timestamp(earliest), "latest_at": _timestamp(latest)}
        if by_id.setdefault(event_id, entry) != entry:
            raise ValueError(f"event {event_id}: conflicting estimates")
    return list(by_id.values())


def stock_ranges(projection, uncertainty, estimates, expected):
    """Bound the model by omitting uncertain credits and allowing all possible debits."""
    at = _date(projection["as_of"], "as_of")
    rows = projection["series"]
    rates = uncertainty.get("rate_ranges", {})
    bounds = defaultdict(lambda: [0, 0])
    stock_dates = {row["key"]: _date(row["observed_at"], "stock.observed_at") for row in rows}
    for event in estimates:
        key = event["key"]
        anchor = stock_dates.get(key)
        if anchor is None or _date(event["earliest_at"], "event.earliest_at") > at:
            continue
        if _date(event["latest_at"], "event.latest_at") <= anchor:
            continue
        low, high = event["delta_range"]
        bounds[key][0] += min(0, low)
        bounds[key][1] += max(0, high)

    def project_side(index):
        series = []
        for row in rows:
            key = row["key"]
            nominal_rate = row.get("net_per_hour")
            if key in rates and nominal_rate is not None:
                low, high = _range(rates[key], "rate_range")
                if not low <= nominal_rate <= high:
                    raise ValueError(f"{key}: nominal rate outside range")
                row = {**row, "net_per_hour": (low, high)[index]}
            series.append(row)
        return {r["key"]: r for r in project({**projection, "series": series})["series"]}

    low, high = [project_side(index) for index in (0, 1)]
    result = {}
    for key, reading in expected.items():
        earliest = low[key]["stock"]
        latest = high[key]["stock"]
        cutoff = uncertainty.get("valid_until", {}).get(key)
        stale = cutoff is not None and _date(cutoff, "series.valid_until") < at
        known = not stale and earliest is not None and latest is not None and reading["stock"] is not None
        low_value = max(reading["minimum"], earliest + bounds[key][0]) if known else None
        high_value = latest + bounds[key][1] if known else None
        cap = reading["maximum"]
        result[key] = {"minimum": low_value, "expected": reading["stock"], "maximum": high_value,
                       "usable_space": max(0, cap - high_value) if high_value is not None and cap is not None else None,
                       "status": "refresh_required" if stale else "bounded" if known else "missing_inputs",
                       "observed_at": reading["observed_at"], "valid_until": cutoff}
    return result


def _cost(quotes, levels, material, model):
    reducer = REDUCERS[material]
    level = levels.get(reducer)
    verified = [row for row in quotes if row.get("amount") is not None]
    for quote in verified:
        _number(quote["amount"], "construction quote", minimum=0)
        _text(quote["source_ref"], "construction quote source")
    exact = [q for q in verified if level is not None and q.get("reducer_level") == level]
    if exact:
        amounts = {q["amount"] for q in exact}
        if len(amounts) == 1:
            return {"minimum": exact[0]["amount"], "maximum": exact[0]["amount"],
                    "method": "matching_quote", "source_ref": exact[0]["source_ref"], "reducer_level": level}
        return {"minimum": min(amounts), "maximum": max(amounts), "method": "conflicting_quotes", "reducer_level": level}
    if model and model.get("validated") is True and level is not None:
        base = _number(model["base_amount"], "base_amount", minimum=0)
        permanent = _number(model["other_discount_pct"], "other_discount_pct", minimum=0)
        local = _number(model["discount_per_level_pct"], "discount_per_level_pct", minimum=0)
        cap = _number(model["local_discount_cap_pct"], "local_discount_cap_pct", minimum=0)
        discount = min(Decimal(str(cap)), level * Decimal(str(local))) + Decimal(str(permanent))
        if discount >= 100:
            raise ValueError("unvalidated construction discount at or above 100%")
        effective = Decimal(str(base)) * (1 - discount / 100)
        amount = int(effective.to_integral_value(rounding=ROUNDING[model["rounding"]]))
        return {"minimum": amount, "maximum": amount, "method": "verified_base_and_discount",
                "source_ref": _text(model["source_ref"], "calibrated cost rule"), "reducer_level": level}
    baseline = [q for q in verified if level is not None and q.get("reducer_level") is not None
                and q["reducer_level"] <= level]
    if baseline:
        quote = max(baseline, key=lambda row: row["amount"])
        return {"minimum": 0, "maximum": quote["amount"], "method": "earlier_quote_upper_bound",
                "source_ref": quote["source_ref"], "reducer_level": level}
    return {"minimum": None, "maximum": None, "method": "quote_required", "reducer_level": level}


def _plan_deadline(mirror, base, city, job, start, costs, uncertain_debits, unknown_prior):
    # A shipment seen only at the same timestamp as the debit has uncertain order.
    before = max(_date(base["as_of"], "as_of"), start - timedelta(microseconds=1))
    uncertainty = base.get("uncertainty", {})
    forecast = mirror({**base, "as_of": _timestamp(before), "uncertainty": {
        **uncertainty, "events": [*uncertainty.get("events", []), *uncertain_debits],
    }})
    material = {}
    next_debits = []
    for key, cost in costs.items():
        series_key = f"city:{city}:{key}"
        amount = cost["maximum"]
        reading = forecast["stock_ranges"].get(series_key, {})
        available = reading.get("minimum")
        floor = forecast["protected_coverage"].get(series_key, {}).get("target")
        usable = amount is not None and available is not None and key not in unknown_prior
        nominal = reading.get("expected")
        material[key] = {"cost": cost, "stock": reading,
                         "missing_for_start": max(0, amount - available) if usable else None,
                         "missing_with_protected_stock": max(0, amount + floor - available) if usable and floor is not None else None,
                         "expected_missing_for_start": max(0, amount - nominal) if amount is not None and nominal is not None
                         and key not in unknown_prior else None,
                         "earlier_debit_unknown": key in unknown_prior,
                         "receive_before": _timestamp(start)}
        if amount is None:
            continue
        debit = {"id": f"{city}:{job['id']}:debit:{key}", "key": series_key, "at": _timestamp(start), "delta": -amount,
                 "earliest_at": _timestamp(start), "latest_at": _timestamp(start),
                 "delta_range": [-amount, -cost["minimum"]], "source_ref": job["source_ref"]}
        next_debits.append(debit)
    return material, next_debits


def _replace_waiting_debits(projection, city, jobs):
    """Rebuild the waiting queue without carrying over the same hypothetical charges."""
    keys = {(f"city:{city}:{key}", f"{prefix}{job['id']}:debit:{key}")
            for job in jobs if job["status"] == "waiting" for key in MATERIALS for prefix in ("", f"{city}:")}
    uncertainty = projection.get("uncertainty", {})
    return {**projection, "uncertainty": {**uncertainty, "events": [
        row for row in uncertainty.get("events", []) if (row["key"], row["id"]) not in keys
    ]}}


def construction_plan(request, mirror):
    """Budget each queue in order using the reducer levels expected at each debit."""
    base = request["projection"]
    at = _date(base["as_of"], "as_of")
    initial = mirror(base)
    results = []
    seen_cities = set()
    for queue in request["queues"]:
        city = _text(queue["city_id"], "queue city")
        if city in seen_cities:
            raise ValueError(f"duplicate construction queue {city}")
        seen_cities.add(city)
        levels = {k: v["level"] for k, v in initial["building_inventory"].get(city, {}).items() if "level" in v}
        for key, level in queue.get("observed_reducer_levels", {}).items():
            if key not in REDUCERS.values() or type(level) is not int or level < 0:
                raise ValueError("bad observed reducer level")
            if key in levels and levels[key] != level:
                raise ValueError(f"conflicting reducer level at city {city}")
            levels[key] = level
        jobs = queue["jobs"]
        if len({job["id"] for job in jobs}) != len(jobs):
            raise ValueError(f"duplicate construction entry in {city}")
        queue_base = _replace_waiting_debits(base, city, jobs)
        cursor = at + timedelta(microseconds=1)
        debits = []
        unknown_prior = set()
        conditions = []
        steps = []
        for i, job in enumerate(jobs):
            _text(job["source_ref"], "construction source")
            level = _number(job["target_level"], "target_level", minimum=1)
            if type(level) is not int:
                raise ValueError("target_level must be an integer")
            building = job["building"]
            status = job["status"]
            step = {"id": job["id"], "building": building, "level": level, "prerequisites": list(conditions)}
            if status == "active" and i == 0:
                end = _date(job["ends_at"], "active.ends_at") if job.get("ends_at") else None
                cursor = max(cursor, end) if end and end >= at else None
                step.update({"status": "active", "ends_at": _timestamp(end), "check_finish": cursor is None})
            elif status == "waiting":
                duration = _number(job.get("duration_seconds"), "duration_seconds", minimum=1, nullable=True)
                raw_quotes = job.get("quotes", {})
                model = job.get("cost_model", {})
                names = tuple(job.get("materials", raw_quotes.keys() | model.keys()))
                if len(names) != len(set(names)) or set(names) - set(MATERIALS):
                    raise ValueError("bad construction material list")
                costs = {key: _cost(raw_quotes.get(key, []), levels, key, model.get(key)) for key in sorted(names)}
                end = cursor + timedelta(seconds=duration) if cursor is not None and duration is not None else None
                step.update({"status": "awaiting_clock", "starts_at": _timestamp(cursor), "ends_at": _timestamp(end), "costs": costs})
                if cursor is not None and names:
                    materials, effects = _plan_deadline(mirror, queue_base, city, job, cursor, costs, debits, unknown_prior)
                    debits.extend(effects)
                    shortages = [r["missing_for_start"] for r in materials.values()]
                    step.update({"materials": materials,
                                 "status": "unknown_budget" if None in shortages else "needs_supply" if any(shortages) else "covered"})
                elif not names:
                    step["status"] = "unknown_budget"
                unknown_prior.update(key for key, cost in costs.items() if cost["maximum"] is None)
                if not names:
                    unknown_prior.update(MATERIALS)
                cursor = end
            else:
                raise ValueError("expected one active work at the head and waiting works after it")
            conditions.append(job["id"])
            if cursor is not None:
                levels[building] = level
            steps.append(step)
        results.append({"city_id": city, "steps": steps})
    return {"account_id": base["account_id"], "world": base["world"], "snapshot_id": base["snapshot_id"],
            "as_of": base["as_of"], "queues": results}
