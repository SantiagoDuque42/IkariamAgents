"""Comprobar el cupo de Depósitos antes de dar de alta otra parcela."""

from datetime import datetime
import re
import unicodedata


DEFAULT_MAX = 4
DEPOT = re.compile(r"(deposito|warehouse)(?:[\s_#-]+\d+)?")


def storage_construction_issue(action, context, basis, now, max_age):
    effect = action.get("order_effect") or {}
    level = effect.get("parameters", {}).get("level", action.get("target_level", action.get("level")))
    building = action.get("building_key") or action.get("building")
    if level != 1:
        return None
    if not isinstance(building, str) or not building.strip() or building.strip().isdecimal():
        return "construction_building_not_identified"
    name = "".join(c for c in unicodedata.normalize("NFD", building.strip().lower()) if not unicodedata.combining(c))
    if not DEPOT.fullmatch(name):
        return None

    city = effect.get("origin_id", action.get("city_id"))
    position = str(effect.get("target_id", action.get("position", "")))
    observations = context.get("storage_preflight")
    evidence = observations.get(city) if isinstance(observations, dict) else None
    if (not position.isdecimal() or not isinstance(evidence, dict) or not evidence.get("evidence_ref")
            or evidence.get("complete") is not True):
        return "storage_inventory_not_verified"
    present, pending = evidence.get("built_positions"), evidence.get("pending_positions")
    if any(not isinstance(positions, list) or not all(isinstance(item, str) and item.isdecimal() for item in positions)
           for positions in (present, pending)):
        return "storage_inventory_not_verified"
    try:
        observed_at = datetime.fromisoformat(evidence["observed_at"])
        if not now - max_age <= observed_at <= now:
            return "storage_inventory_stale"
    except (KeyError, TypeError, ValueError):
        return "storage_inventory_not_verified"

    occupied = {int(item) for item in [*present, *pending]}
    if int(position) in occupied:
        return "storage_position_already_committed"
    policy = context.get("storage_policy")
    exceptions = policy.get("manual_exceptions") if isinstance(policy, dict) else None
    exception = exceptions.get(city) if isinstance(exceptions, dict) else None
    if type(exception) is int and exception > DEFAULT_MAX:
        if "note:ops-config-v1" not in basis:
            return "storage_exception_not_verified"
        limit = exception
    else:
        limit = DEFAULT_MAX
    return "storage_limit_reached" if len(occupied) >= limit else None
