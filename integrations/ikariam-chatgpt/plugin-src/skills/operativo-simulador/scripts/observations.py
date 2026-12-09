"""Track simulator coverage and queue the smallest useful in-game readings."""

from __future__ import annotations

from datetime import timedelta

from simulator import _date, _number, _scope, _timestamp


MATERIALS = ("wood", "wine", "marble", "crystal", "sulfur")
PRIORITY = {"urgent": 0, "high": 1, "normal": 2, "low": 3}


def field_coverage(fields, series_fields, at, max_age):
    rows = []
    for key, row in sorted(fields.items()):
        entity, path = key
        age = (at - _date(row["observed_at"], "observed_at")).total_seconds() / 60
        coverage = "other_field" if key not in series_fields else "model_input"
        rows.append({"entity": entity, "path": path, "value": row["value"], "unit": row.get("unit"),
                     "source_id": row["source_id"], "observed_at": row["observed_at"], "age_minutes": round(age, 2),
                     "status": "null" if row["value"] is None else "stale" if age > max_age else "fresh",
                     "use": coverage})
    return rows


def _entries(request, account):
    for city in sorted(set(request.get("city_ids", []))):
        entity = f"city:{city}"
        yield {"id": f"city-{city}-economy", "module_id": "operativo-mayor", "view": "city_economy",
               "priority": "normal", "fields": [{"entity": entity, "path": f"{prefix}.{r}"}
                   for prefix in ("stocks", "net_per_hour", "capacity", "protected") for r in MATERIALS]}
    for island in sorted(set(request.get("island_ids", []))):
        yield {"id": f"island-{island}-barbarians", "module_id": "operativo-general", "view": "barbarian_village",
               "priority": "low", "fields": [{"entity": f"island:{island}", "path": "barbarians.level"}]}
    if request.get("account_panels") is True:
        entity = f"account:{account}"
        yield {"id": "account-research", "module_id": "operativo-investigator", "view": "research_advisor", "priority": "high",
               "fields": [{"entity": entity, "path": "research_points"}, {"entity": entity, "path": "research_per_hour"},
                          {"entity": entity, "path": "research.route", "alternatives": ["research.options"]}]}
        yield {"id": "account-fleet", "module_id": "operativo-shipper", "view": "merchant_fleet", "priority": "normal",
               "fields": [{"entity": entity, "path": named} for named in ("merchant_ships_available", "freighters_available")]}


def observation_requests(request, select_fields):
    scope = _scope(request)
    at = _date(request["as_of"], "as_of")
    max_age = _number(request["max_age_minutes"], "max_age_minutes", minimum=0)
    selected, conflicts = select_fields(request["fields"], at)
    pending = []
    satisfied = []
    entries = {item["id"]: item for item in _entries(request, scope["account_id"])}
    for item in request.get("requests", []):
        entries[item["id"]] = item

    for item in entries.values():
        expected = item.get("fields", [])
        if not expected or any(isinstance(field, str) for field in expected):
            if item.get("status") not in {"done", "cancelled"}:
                pending.append({**item, "needs": expected, "oldest_minutes": None})
            continue
        if item.get("status") in {"done", "cancelled"}:
            continue
        horizon = _number(item.get("max_age_minutes", max_age), "reading max_age_minutes", minimum=0)
        minimum_date = at - timedelta(minutes=horizon)
        if item.get("requested_at"):
            minimum_date = max(minimum_date, _date(item["requested_at"], "requested_at"))
        missing, ages = [], []
        for field in expected:
            paths = [field["path"], *field.get("alternatives", [])]
            candidates = [(field["entity"], path) for path in paths]
            valid = [selected[pair] for pair in candidates if pair not in conflicts and pair in selected
                     and selected[pair]["value"] is not None]
            observed = max(valid, key=lambda row: _date(row["observed_at"], "observed_at"), default=None)
            captured = _date(observed["observed_at"], "observed_at") if observed else None
            ages.append((at - captured).total_seconds() / 60 if captured else float("inf"))
            if not valid and any(pair in conflicts for pair in candidates):
                problem = "conflicting"
            elif observed is None or observed["value"] is None:
                problem = "missing"
            else:
                problem = "refresh" if captured < minimum_date else None
            if problem:
                missing.append({**field, "problem": problem})
        if missing:
            age = max(ages)
            pending.append({**item, "needs": missing, "oldest_minutes": round(age, 2) if age != float("inf") else None})
        else:
            satisfied.append(item["id"])

    def priority(item):
        age = item["oldest_minutes"]
        due = _date(item["due_at"], "reading due_at") if item.get("due_at") else None
        return (PRIORITY[item.get("priority", "normal")], due is None, due or at,
                -age if age is not None else -float("inf"), item["id"])

    return {**scope, "as_of": _timestamp(at), "pending": sorted(pending, key=priority), "satisfied": sorted(satisfied)}
