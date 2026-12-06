"""Compare Drive inventory, reconcile alliance requests and order turn proposals."""
from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import urlsplit

MODULE = "operativo-diplomat-drive"
RECORD = "ops-module-diplomat-drive-v1"
SCHEMA_VERSION = "1.0.0"
REPORTED_STATES = {"reported", "needs_details", "withdrawn", "reported_done"}
SETTLED_STATES = {"dispatched", "confirmed", "cancelled", "uncertain"}
KINDS = {"trade", "support", "island_coordination", "diplomacy", "other"}
ACTIVE_SOURCE_STATES = {"current", "partial"}


def text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Se esperaba un texto con contenido")
    return value.strip()


def instant(value):
    result = datetime.fromisoformat(text(value).replace("Z", "+00:00"))
    if result.utcoffset() is None:
        raise ValueError("La fecha requiere zona horaria")
    return result


def unique_by(items, key):
    result = {}
    for item in items:
        identifier = text(item[key])
        if identifier in result and result[identifier] != item:
            raise ValueError(f"Datos contradictorios para {identifier}")
        result[identifier] = item
    return result


def check_scope(state, document):
    for key in ("account_id", "world", "folder_id"):
        if text(state[key]) != text(document[key]):
            raise ValueError(f"El corte no corresponde a {key}")
    if state["module_id"] != MODULE or state["schema_version"] != SCHEMA_VERSION:
        raise ValueError("Registro de Drive de alianza incompatible")


def scope(state):
    return {key: state[key] for key in ("account_id", "world", "folder_id")}


def file_version(file):
    # File modification timestamps are change signals, never observation dates.
    if file.get("version"):
        return str(file["version"])
    if file.get("modified_time"):
        return instant(file["modified_time"]).astimezone(timezone.utc).isoformat()
    return None


def inspect_plan(state, inventory):
    check_scope(state, inventory)
    instant(inventory["checked_at"])
    current = unique_by(inventory["files"], "id")
    previous = state["sources"]
    result = []
    for file_id, file in current.items():
        old = previous.get(file_id, {})
        version = file_version(file)
        if version and version == old.get("reviewed_version") and old.get("status") in {"current", "catalogued"}:
            continue
        result.append({"id": file_id, "version": version, "mime_type": file["mime_type"], "path": file["path"]})
    return result


def normalized_records(items, category):
    result = {}
    for item in items:
        identifier = text(item["id"])
        locator = text(item["locator"])
        if item.get("observed_at"):
            instant(item["observed_at"])
        if category == "requests":
            if item["status"] not in REPORTED_STATES or item["kind"] not in KINDS:
                raise ValueError(f"Tipo o estado de petición desconocido: {identifier}")
            text(item["summary"])
            for field in ("requester", "destination", "material", "terms"):
                if item.get(field) is not None:
                    text(item[field])
            if item.get("due_at"):
                instant(item["due_at"])
            if item.get("quantity") is not None and (type(item["quantity"]) is not int or item["quantity"] <= 0):
                raise ValueError(f"Cantidad inválida: {identifier}")
            record = {key: item[key] for key in (
                "kind", "status", "summary", "requester", "destination", "material",
                "quantity", "terms", "due_at", "observed_at",
            ) if key in item}
        else:
            record = {"topic": text(item["topic"]), "summary": text(item["summary"])}
            if item.get("observed_at"):
                record["observed_at"] = item["observed_at"]
        record.update({"locator": locator, "present": True})
        if identifier in result and result[identifier] != record:
            raise ValueError(f"Mismo ID, contenido distinto: {identifier}")
        result[identifier] = record
    return result


def merge_scan(state, inventory, readings):
    """Update only files with returned evidence; preserve the last good view on errors."""
    check_scope(state, inventory)
    check_scope(state, readings)
    due = {file["id"] for file in inspect_plan(state, inventory)}
    files = unique_by(inventory["files"], "id")
    responses = unique_by(readings["files"], "id")
    if responses.keys() - files.keys():
        raise ValueError("Resultado ajeno al inventario autorizado")
    previous = state["sources"]
    merged = dict(previous)
    for file_id, original in previous.items():
        if file_id not in files:
            missed = "missing" if inventory["complete"] else "unavailable"
            merged[file_id] = {**original, "status": missed}
    for file_id, file in files.items():
        old = previous.get(file_id, {})
        version = file_version(file)
        url = urlsplit(text(file["url"]))
        if url.scheme != "https" or url.netloc not in {"drive.google.com", "docs.google.com"}:
            raise ValueError(f"Enlace ajeno a Drive: {file_id}")
        source = {
            **old, "title": text(file["title"]), "path": text(file["path"]),
            "url": file["url"], "mime_type": text(file["mime_type"]),
            "modified_time": file.get("modified_time"),
        }
        if old.get("modified_time") and file.get("modified_time") and instant(file["modified_time"]) < instant(old["modified_time"]):
            merged[file_id] = {**old, "status": "needs_read"}
            continue
        merged[file_id] = source
        if file_id not in due and file_id not in responses:
            continue
        read = responses.get(file_id)
        if read is None or read.get("version") != version or read.get("status") == "unavailable":
            source["status"] = "unavailable" if read and read.get("status") == "unavailable" else "needs_read"
            continue
        try:
            status = read["status"]
            if status not in {"current", "partial", "catalogued"}:
                raise ValueError(f"Estado de lectura desconocido: {file_id}")
            instant(read["read_at"])
            coverage = text(read["coverage"])
            records = {}
            for category in ("facts", "requests"):
                old_records = {ident: {**record, "present": False} for ident, record in old.get(category, {}).items()}
                new_records = normalized_records(read.get(category, []), category)
                if status == "catalogued" and new_records:
                    raise ValueError("Un archivo catalogado no aporta datos de contenido")
                records[category] = {**old_records, **new_records}
        except (KeyError, TypeError, ValueError):
            source["status"] = "needs_read"
            continue
        source.update({"status": status, "reviewed_version": version, "read_at": read["read_at"],
                       "coverage": coverage, **records})
    return {**state, "sources": merged, "inventory_complete": inventory["complete"],
            "inventory_issues": [text(issue) for issue in inventory.get("issues", [])]}


def request_signature(record):
    return [record.get(key) for key in (
        "kind", "status", "requester", "destination", "material", "quantity", "terms", "due_at", "summary",
    )]


def handoff(state, now):
    """Publish sourced claims to the current turn, without elevating them to orders."""
    groups = {}
    facts = []
    issues = [{"status": "incomplete_inventory", "detail": detail}
              for detail in state.get("inventory_issues", [])]
    at = instant(now)
    for file_id, source in state["sources"].items():
        fresh = source["status"] in ACTIVE_SOURCE_STATES
        if source["status"] not in {"current", "catalogued"}:
            issues.append({"file_id": file_id, "status": source["status"]})
        for ident, fact in source.get("facts", {}).items():
            if fresh and fact["present"]:
                facts.append({**evidence(file_id, source, fact), "id": ident, "topic": fact["topic"],
                              "summary": fact["summary"]})
        for ident, item in source.get("requests", {}).items():
            groups.setdefault(ident, []).append((fresh and item["present"], item, evidence(file_id, source, item)))
    requests = []
    for ident, members in sorted(groups.items()):
        active = [(item, ref) for fresh, item, ref in members if fresh]
        current = active[0][0] if active else members[0][1]
        conflict = any(request_signature(item) != request_signature(current) for item, _ in active)
        settled = state.get("settlements", {}).get(ident)
        if settled and settled["status"] in SETTLED_STATES and settled.get("receipt_ref"):
            status = settled["status"]
        elif conflict:
            status = "conflict"
        elif not active:
            status = "needs_review"
        elif current["status"] == "reported" and current.get("due_at") and instant(current["due_at"]) <= at:
            status = "expired"
        else:
            status = current["status"]
        requests.append({
            **{key: value for key, value in current.items() if key not in {"present", "locator"}},
            "id": ident, "status": status, "sources": [ref for _, ref in active] or [ref for _, _, ref in members],
        })
    return {
        **scope(state), "mode": state.get("mode", "information_only"),
        "generated_at": now, "facts": facts, "requests": requests, "issues": issues,
        "status": "ready" if state.get("inventory_complete") and not issues else "partial",
    }


def evidence(file_id, source, record):
    return {
        "file_id": file_id, "url": source["url"], "locator": record["locator"],
        "file_modified_at": source.get("modified_time"), "read_at": source["read_at"],
        "observed_at": record.get("observed_at"), "version": source["reviewed_version"],
    }


def balance(document):
    """Rank validated alternatives; reservation and confirmation remain with arbitration."""
    now = instant(document["now"])
    next_turn = instant(document["next_turn_at"])
    if next_turn < now:
        raise ValueError("El siguiente turno es anterior al corte")
    tasks = unique_by(document["proposals"], "id")
    known_requests = unique_by(document["alliance_requests"], "id")
    planning_enabled = document.get("mode") == "planning"
    ranked, deferred = [], []
    infinity = datetime.max.replace(tzinfo=timezone.utc)
    for ident, item in tasks.items():
        owner = item["origin"]
        if owner not in {"own", "alliance", "mutual"}:
            raise ValueError(f"Origen inválido: {ident}")
        readiness = item["readiness"]
        deadline = instant(item["verified_deadline"]) if item.get("verified_deadline") else None
        arrival = instant(item["projected_completion"]) if item.get("projected_completion") else None
        latest_start = instant(item["latest_useful_start"]) if item.get("latest_useful_start") else None
        request = known_requests.get(item.get("request_id"))
        needs_drive = owner != "own" or bool(item.get("request_id"))
        if needs_drive and not planning_enabled:
            deferred.append({"id": ident, "reason": "Drive disponible solo para consulta"})
            continue
        if needs_drive and (request is None or request["status"] != "reported"):
            deferred.append({"id": ident, "reason": "La petición requiere conciliación o evidencia vigente"})
            continue
        if readiness != "ready":
            deferred.append({"id": ident, "reason": text(item["reason"])})
            continue
        if (deadline and (deadline <= now or (arrival and arrival > deadline))) or (latest_start and latest_start < now):
            deferred.append({"id": ident, "reason": "La propuesta queda fuera del plazo útil"})
            continue
        if item.get("continuity") or item.get("commitment_due"):
            band, reason = 1, "Continuidad o compromiso confirmado que requiere actuación"
        elif item.get("explicit_user_priority"):
            band, reason = 2, "Prioridad explícita del usuario"
        elif (latest_start or deadline or infinity) <= next_turn:
            band, reason = 3, "Última oportunidad útil antes del siguiente turno"
        elif item.get("advances_active_project"):
            band, reason = 4, "Avanza un hito de un proyecto activo"
        else:
            band, reason = 5, "Acción ordinaria factible"
        impact = item.get("impact", 0)
        opportunity = item.get("opportunity_cost", 0)
        if type(impact) is not int or type(opportunity) is not int or not 0 <= impact <= 2 or not 0 <= opportunity <= 2:
            raise ValueError(f"Escala de impacto o coste inválida: {ident}")
        ranking = (band, (latest_start or deadline or infinity).astimezone(timezone.utc), -impact, opportunity, ident)
        ranked.append((ranking, {"id": ident, "origin": owner, "priority": band, "reason": reason}))
    return {"ordered": [row for _, row in sorted(ranked)], "deferred": deferred}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("inspect", "merge", "handoff", "balance"))
    parser.add_argument("input", type=Path)
    args = parser.parse_args()
    data = json.loads(args.input.read_text(encoding="utf-8"))
    match args.command:
        case "inspect":
            result = inspect_plan(data["state"], data["inventory"])
        case "merge":
            result = merge_scan(data["state"], data["inventory"], data["readings"])
        case "handoff":
            result = handoff(data["state"], data["now"])
        case "balance":
            result = balance(data)
    print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
