"""Plan Ikariam spy missions using account records and evidence supplied by the game."""
from __future__ import annotations

import argparse
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import json
import math
import operator
from pathlib import Path
import re
import sys
from zoneinfo import ZoneInfo

ORCHESTRATOR = Path(__file__).resolve().parents[2] / "operativo-orquestador"
sys.path.insert(0, str(ORCHESTRATOR / "scripts"))

from diplomacy import CHANNEL_REVISION, SCOPE_KEYS, assess
from operational_kernel import date, read_json

MODULE = "operativo-spy"
STATE_REVISION = "note:ops-module-spy-v1"
ACTIVE = {"manual_pending", "dispatch_pending", "issued", "in_progress", "outcome_unknown"}
USEFUL = {"confirmed", "changed", "discarded"}
COMPARISONS = {
    "eq": operator.eq, "lt": operator.lt, "lte": operator.le,
    "gt": operator.gt, "gte": operator.ge,
}
NEVER = datetime.max.replace(tzinfo=timezone.utc)


def identifier(prefix, *parts):
    return f"{prefix}-{sha256(json.dumps(parts, ensure_ascii=False).encode()).hexdigest()[:24]}"


def nonnegative_int(value):
    return type(value) is int and value >= 0


def finite_number(value):
    return type(value) in (int, float) and math.isfinite(value)


def displayed_risk(value):
    return value if finite_number(value) and 0 <= value <= 100 else None


def fresh(observed_at, now, max_age):
    return observed_at is not None and timedelta(0) <= now - date(observed_at) <= max_age


def sheet_date(value, time_zone):
    if not finite_number(value):
        return None
    day = datetime(1899, 12, 30) + timedelta(seconds=round(value * 86400))
    return day.replace(tzinfo=ZoneInfo(time_zone)).isoformat()


def import_candidates(state, feed):
    """Refresh one spreadsheet feed while preserving prior resolutions and history."""
    previous = state["state"]["targets"]
    source = feed["source"]
    source_id = (source["spreadsheet_id"], source["sheet_id"])
    columns = ("Prioridad", "Jugador", "Ciudad", "Coordenadas", "Alianza", "Estado en censo",
               "Qué comprobar", "Fecha censo", "Fecha ranking", "Seguimiento")
    rows = feed["values"]
    header = next((i for i, row in enumerate(rows) if set(columns) <= set(row)), None)
    if header is None:
        raise ValueError("Cabeceras de Potenciales farmeos no reconocidas")
    indexes = {key: rows[header].index(key) for key in columns}
    imported = {}
    for i, row in enumerate(rows[header + 1:], start=header + 2):
        if not any(value not in (None, "") for value in row):
            continue
        record = {key: row[j] if j < len(row) else None for key, j in indexes.items()}
        player, city, coords = (str(record[key] or "").strip() for key in ("Jugador", "Ciudad", "Coordenadas"))
        coord = re.fullmatch(r"\[?(\d{1,3}:\d{1,3})\]?", coords)
        if not player or not city or coord is None:
            raise ValueError(f"Fila {i} sin jugador, ciudad o coordenadas")
        island = coord[1]
        key = identifier("candidate", state["world"], source_id, island, player.casefold(), city.casefold())
        if key in imported:
            # A homonym on the same island can be a distinct city.
            key = identifier("candidate", key, i)
        follow_up = record["Seguimiento"]
        imported[key] = {
            "id": key, "player_alias": player, "city_name": city, "island": island,
            "priority": record["Prioridad"], "alliance_label": record["Alianza"],
            "census_status": record["Estado en censo"], "next_check": record["Qué comprobar"],
            "diplomacy_review": "revisar" in str(follow_up or "").casefold(),
            "source": {
                "spreadsheet_id": source_id[0], "sheet_id": source_id[1], "row": i,
                "census_at": sheet_date(record["Fecha censo"], source["time_zone"]),
                "ranking_date": (sheet_date(record["Fecha ranking"], source["time_zone"]) or "")[:10] or None,
            },
            "status": "resolve_identity",
        }
    if not imported:
        raise ValueError("La hoja no devolvió filas de candidatos")
    results = []
    for old in previous:
        old_source = old.get("source", {})
        if (old_source.get("spreadsheet_id"), old_source.get("sheet_id")) != source_id:
            results.append(old)
            continue
        new = imported.pop(old["id"], None)
        if new is None:
            results.append({**old, "source_present": False})
            continue
        # New census facts can require another identity or diplomacy check.
        material = ("alliance_label", "census_status", "diplomacy_review")
        changed = any(old.get(key) != new[key] for key in material)
        merged = {**old, **new, "source_present": True}
        if not changed:
            merged["status"] = old.get("status", new["status"])
        results.append(merged)
    results += [dict(item, source_present=True) for item in imported.values()]
    return sorted(results, key=lambda item: (
        not item.get("source_present", True),
        item["priority"] if nonnegative_int(item.get("priority")) else math.inf,
        item.get("source", {}).get("row", math.inf), item.get("id", ""),
    ))


def propose_defense(hideouts, now, max_age):
    """Suggest minimum numbers for arbitration from recent observations."""
    results = []
    for city in hideouts:
        home, defense = city.get("spies_at_home"), city.get("assigned_defense")
        if not nonnegative_int(home) or not fresh(city.get("spies_observed_at"), now, max_age):
            results.append({"city_id": city["city_id"], "floor_proposed": None, "reason": "actualizar espías en casa"})
            continue
        if defense is not None and (not nonnegative_int(defense) or defense > home):
            raise ValueError("Reserva defensiva observada inválida")
        threat = city.get("hostile_activity") is True and fresh(city.get("hostile_observed_at"), now, max_age)
        exposure = city.get("exposed_resources")
        exposed = finite_number(exposure) and exposure > 0 and fresh(city.get("exposure_observed_at"), now, max_age)
        floor, reason = defense, "reserva defensiva registrada"
        if threat:
            floor, reason = home, "indicios recientes de espionaje"
        elif exposed:
            floor, reason = max(defense or 0, (home + 1) // 2), "recursos expuestos observados"
        elif floor is None:
            reason = "confirmar el mínimo defensivo existente"
        results.append({"city_id": city["city_id"], "floor_proposed": floor, "reason": reason})
    return results


def same_owner(left, right):
    if left.get("player_id") and right.get("player_id"):
        return left["player_id"] == right["player_id"]
    return bool(left.get("player_alias") and right.get("player_alias")) and (
        left["player_alias"].casefold() == right["player_alias"].casefold()
    )


def report_fact(reports, target, fact, now, max_age):
    newest = None
    conflict = False
    for report in reports:
        if report.get("city_id") != target["city_id"] or not same_owner(report, target) or not report.get("source_ref"):
            continue
        value = report.get("facts", {}).get(fact)
        if value is None or not fresh(report.get("observed_at"), now, max_age):
            continue
        if newest is None or date(report["observed_at"]) > date(newest["observed_at"]):
            newest = {
                "value": value, "report_id": report["id"], "observed_at": report["observed_at"],
                "source_ref": report["source_ref"],
            }
            conflict = False
        elif date(report["observed_at"]) == date(newest["observed_at"]) and value != newest["value"]:
            conflict = True
    return None if conflict else newest


def next_check(request, reports, now, max_age):
    evidence = {}
    checks = request["checks"]
    if not checks or len({check["fact"] for check in checks}) != len(checks):
        raise ValueError("Indicar comprobaciones distintas y en orden")
    for check in checks:
        fact = check["fact"]
        limit = check.get("max_age_minutes", max_age.total_seconds() / 60)
        if not finite_number(limit) or limit <= 0:
            raise ValueError("Vigencia de comprobación inválida")
        age = min(max_age, timedelta(minutes=limit))
        observed = report_fact(reports, request["target"], fact, now, age)
        if observed is None:
            return "need_fact", evidence, check
        evidence[fact] = observed
        reject = check.get("exclude_if")
        if reject and COMPARISONS[reject["op"]](observed["value"], reject["value"]):
            return "discarded", evidence, check
    return "answered", evidence, None


def available(budgets, resource, amount, now, max_age):
    if not amount:
        return True
    budget = budgets.get(resource)
    return bool(budget) and fresh(budget["observed_at"], now, max_age) and (
        budget["observed_quantity"] - budget["reserved_quantity"] - budget["floor_quantity"] >= amount
    )


def prospective_missions(options, target, fact, budgets, now, max_age, deadline):
    possible = []
    required = ("mission", "origin_city_id", "cost_source_ref")
    for option in options:
        if option.get("city_id") != target["city_id"] or option.get("fact") != fact:
            continue
        gold, spies = option.get("gold"), option.get("spies")
        if not (nonnegative_int(gold) and nonnegative_int(spies) and all(option.get(k) for k in required)):
            continue
        if not fresh(option.get("observed_at"), now, max_age):
            continue
        eta = date(option["report_eta"]) if option.get("report_eta") else None
        if (eta is not None and eta < now) or (deadline is not None and (eta is None or eta >= deadline)):
            continue
        claims = {"account:gold": gold, f"city:{option['origin_city_id']}:spies": spies}
        if all(available(budgets, key, amount, now, max_age) for key, amount in claims.items()):
            possible.append((option, claims, eta))
    def sort_key(item):
        option, _, eta = item
        risk = displayed_risk(option.get("displayed_risk"))
        cost_risk = (option["gold"], risk if risk is not None else math.inf)
        if deadline is not None:
            return (eta, *cost_risk, option["mission"])
        return (*cost_risk, eta or NEVER, option["mission"])

    return sorted(possible, key=sort_key)


def mission_action(request, target, fact, option, claims, account_id, world):
    key = identifier("spy", account_id, world, target["city_id"], fact, request["id"])
    conditions = ["identidad y afiliación actual del destino", "coste y espías en origen"]
    if request.get("need_by"):
        conditions.append(f"estimación de informe anterior a {request['need_by']}")
    return {
        "id": key, "idempotency_key": key, "module_id": MODULE, "domain": "espionage",
        "action_type": option["mission"], "city_id": option["origin_city_id"],
        "instructions": f"Solicitar {option['mission']} para obtener {fact} en la ciudad {target['city_id']}.",
        "costs_known": True, "cost_source_ref": option["cost_source_ref"], "claims": claims,
        "depends_on": [], "preconditions": conditions, "evidence_required": "Recibo e informe de espionaje con fecha",
        "diplomacy": {"kind": "spy", "target": target},
    }


def plan(payload, now):
    snapshot, ledger = payload["snapshot"], payload["spy_state"]
    account_id, world = snapshot["account_id"], snapshot["world"]
    revisions, entities = snapshot["data"]["revisions"], snapshot["data"]["entities"]
    if (ledger["account_id"], ledger["world"], ledger["module_id"]) != (account_id, world, MODULE):
        raise ValueError("La ficha de SPY pertenece a otra cuenta o servidor")
    state = ledger["state"]
    max_age = timedelta(minutes=snapshot["data"]["max_age_minutes"])
    budgets = snapshot["data"]["budgets"]
    pending, actions, results = {}, [], []
    requests = payload["requests"]
    if len({req["id"] for req in requests}) != len(requests):
        raise ValueError("ID de consulta duplicado")
    for req in sorted(requests, key=lambda item: date(item["need_by"]) if item.get("need_by") else NEVER):
        target, deadline = req["target"], date(req["need_by"]) if req.get("need_by") else None
        result = {"request_id": req["id"], "evidence": {}}
        results.append(result)
        if req.get("attack_kind") == "piracy":
            result["status"] = "piracy_excluded"
            continue
        if not target.get("city_id") or not (target.get("player_id") or target.get("player_alias")):
            result["status"] = "resolve_identity"
            continue
        status, evidence, check = next_check(req, state["reports"], now, max_age)
        result.update(status=status, evidence=evidence)
        if status != "need_fact":
            continue
        fact = check["fact"]
        result["pending_fact"] = fact
        if deadline is not None and now >= deadline:
            result["status"] = "deadline_passed"
            continue
        if req.get("mode") == "incoming_attack" and (deadline is None or not check.get("decision_if_known")):
            result["status"] = "response_or_deadline_needed"
            continue
        running = next((mission for mission in state["missions"]
                        if mission.get("city_id") == target["city_id"] and mission.get("fact") == fact
                        and mission.get("status") in ACTIVE), None)
        if running:
            eta = date(running["report_eta"]) if running.get("report_eta") else None
            result["mission_id"] = running["id"]
            if running["status"] == "outcome_unknown" or not same_owner(running, target):
                result["status"] = "reconcile"
            elif deadline and (eta is None or not now <= eta < deadline):
                result["status"] = "existing_mission_timing_unverified"
            else:
                result["status"] = "existing_mission"
            continue
        if (
            not req.get("target_source_ref")
            or not fresh(req.get("target_observed_at"), now, max_age)
        ):
            result["status"] = "refresh_target"
            continue
        target = {key: target[key] for key in SCOPE_KEYS if target.get(key) is not None}
        review = assess(entities.get("diplomacy"), {
            "domain": "espionage", "diplomacy": {"kind": "spy", "target": target},
        }, account_id, world, now)
        result["diplomacy"] = {"revision": revisions.get(CHANNEL_REVISION), **review}
        if CHANNEL_REVISION not in revisions or req.get("diplomacy_review_pending") or review["status"] != "clear":
            result["status"] = "diplomacy_blocked" if review["status"] == "blocked" else "diplomacy_review"
            continue
        if STATE_REVISION not in revisions:
            result["status"] = "spy_revision_needed"
            continue
        lookup = (target["city_id"], fact)
        if lookup in pending:
            existing = pending[lookup]
            if not same_owner(existing["target"], target):
                result["status"] = "conflicting_target"
                continue
            result.update(status="shared_proposal", action_id=existing["action_id"])
            continue
        options = prospective_missions(payload["mission_options"], target, fact, budgets, now, max_age, deadline)
        if not options:
            result["status"] = "mission_requirements_unverified"
            continue
        option, claims, _ = options[0]
        action = mission_action(req, target, fact, option, claims, account_id, world)
        actions.append(action)
        pending[lookup] = {"target": target, "action_id": action["id"]}
        result.update(status="proposed", action_id=action["id"], report_eta=option.get("report_eta"),
                      displayed_risk=option.get("displayed_risk"))
    proposal = None
    if actions:
        proposal = {
            "schema_version": snapshot["schema_version"], "kind": "proposal",
            "id": identifier("proposal-spy", snapshot["id"], [action["id"] for action in actions]),
            "account_id": account_id, "world": world, "created_at": now.isoformat(), "producer": MODULE,
            "data": {
                "snapshot_id": snapshot["id"], "domain": "espionage", "objective": payload["objective"],
                "alternatives": actions, "expected_effects": ["Obtener datos que puedan cambiar una decisión"],
                "assumptions": [],
                "blocking_gaps": [
                    f"{result['request_id']}: {result['status']}" for result in results
                    if result["status"] not in {"answered", "discarded", "proposed", "shared_proposal"}
                ],
            },
        }
    return {"requests": results, "proposal": proposal, "defense": propose_defense(state["hideouts"], now, max_age)}


def metrics(missions):
    groups = defaultdict(list)
    seen = {}
    for mission in missions:
        if mission.get("status") != "resolved" or not mission.get("result_source_ref"):
            continue
        mid = mission["id"]
        if mid in seen:
            if seen[mid] != mission:
                raise ValueError(f"Resultados contradictorios para la misión {mid}")
            continue
        seen[mid] = mission
        risk = displayed_risk(mission.get("displayed_risk"))
        groups[(mission["mission"], risk)].append(mission)
    return [summarize(group, mission_type, risk) for (mission_type, risk), group in groups.items()]


def summarize(group, mission_type, risk):
    costs, durations, outcomes, detections, benefits = [], [], [], [], []
    for item in group:
        gold = item.get("gold_spent")
        if nonnegative_int(gold):
            costs.append(gold)
        if item.get("started_at") and item.get("finished_at"):
            minutes = (date(item["finished_at"]) - date(item["started_at"])).total_seconds() / 60
            if minutes >= 0:
                durations.append(minutes)
        if item.get("outcome") in {"success", "failure"}:
            outcomes.append(item["outcome"] == "success")
        if type(item.get("detected")) is bool:
            detections.append(item["detected"])
        if item.get("plan_effect") in USEFUL | {"no_effect"}:
            benefits.append(item["plan_effect"])
    useful = sum(effect in USEFUL for effect in benefits)
    n = len(group)
    complete = len(benefits) == n and useful > 0
    return {
        "mission": mission_type, "displayed_risk": risk, "attempts": n,
        "success": {"count": sum(outcomes), "known": len(outcomes)},
        "detection": {"count": sum(detections), "known": len(detections)},
        "decision_effects": {effect: benefits.count(effect) for effect in sorted(USEFUL | {"no_effect"})},
        "effect_known": len(benefits), "gold_known": len(costs), "duration_known": len(durations),
        "gold_per_useful_report": sum(costs) / useful if complete and len(costs) == n else None,
        "minutes_per_useful_report": round(sum(durations) / useful, 2) if complete and len(durations) == n else None,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("import", "defense", "plan", "metrics"))
    parser.add_argument("input", type=Path)
    parser.add_argument("--now", help="ISO 8601 con zona para defense o plan")
    args = parser.parse_args()
    try:
        payload = read_json(args.input)
        if args.operation == "import":
            result = import_candidates(payload["spy_state"], payload["feed"])
        elif args.operation == "metrics":
            result = metrics(payload["spy_state"]["state"]["missions"])
        else:
            if args.now is None:
                parser.error(args.operation + " requiere --now")
            now = date(args.now)
            if args.operation == "defense":
                max_age = timedelta(minutes=payload["max_age_minutes"])
                result = propose_defense(payload["spy_state"]["state"]["hideouts"], now, max_age)
            else:
                result = plan(payload, now)
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
        return 0
    except (AttributeError, KeyError, OSError, TypeError, ValueError) as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
