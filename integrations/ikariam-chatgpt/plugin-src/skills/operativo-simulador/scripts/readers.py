"""Convert verified GENERAL and INVESTIGATOR readings into shared observation batches."""

from __future__ import annotations

import re

from simulator import _date, _scope


RESOURCES = dict(zip(("oro", "madera", "vino", "marmol", "cristal", "azufre"),
                     ("gold", "wood", "wine", "marble", "crystal", "sulfur")))
DEITIES = dict(zip(("Pan", "Dioniso", "Tique", "Tea", "Hefesto", "Pluto"),
                  ("pan", "dioniso", "tique", "tea", "hefesto", "pluto")))


def _barbarian_timer(text):
    if not text:
        return None
    colon = re.fullmatch(r"(\d+):([0-5]\d):([0-5]\d)", text)
    if colon:
        h, m, s = map(int, colon.groups())
        return {"remaining_seconds": h * 3600 + m * 60 + s, "precision_seconds": 1}
    parts = re.fullmatch(r"(?:(\d+)\s*d\s*)?(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s)?", text.lower())
    if not parts or not any(parts.groups()):
        return None
    units = {seconds: int(value) for value, seconds in zip(parts.groups(), (86400, 3600, 60, 1)) if value is not None}
    return {"remaining_seconds": sum(seconds * value for seconds, value in units.items()), "precision_seconds": min(units)}


def _general(capture, emit):
    island = f"island:{capture['islaId']}"
    level = capture.get("nivel")
    at = capture["observadoEn"]
    emit(island, "barbarians.level", level, at)
    if level is None:
        return
    status = "available" if capture.get("atacable") is True else capture.get("estado")
    emit(island, "barbarians.status", {"level": level, "value": status}, at)
    if loot := capture.get("botin"):
        amounts = {RESOURCES[name]: value for name, value in loot.items() if name in RESOURCES and value is not None}
        emit(island, "barbarians.loot", {"level": level, "value": amounts}, at)
    if garrison := capture.get("guarnicion"):
        if not garrison.get("pendientes"):
            emit(island, "barbarians.defenders", {"level": level, "value": garrison["tropas"]}, at)
            emit(island, "barbarians.wall_level", {"level": level, "value": garrison["muralla"]}, at)
    if timer := _barbarian_timer(capture.get("plazoVisible")):
        emit(island, "barbarians.rebuild", {"level": level, **timer}, at)


def _sanctuary(capture, account, city_ids, emit):
    at = capture["observado_en"]
    emit(account, "favor", capture.get("favor_disponible"), at)
    emit(account, "sanctuary.level", capture.get("nivel_santuario"), at)
    for row in capture.get("dioses", []):
        if deity := DEITIES.get(row["nombre"]):
            emit(f"deity:{deity}", "favor_donated", row.get("puntos_donados"), at)
            emit(f"deity:{deity}", "benevolence", row.get("temporizador_benevolencia"), at)
            emit(f"deity:{deity}", "daily_blessing", row.get("temporizador_bendicion_diaria"), at)
    worship_at = capture.get("venerar_observado_en")
    assigned = set()
    for row in capture.get("asignaciones", []):
        if worship_at and row["ciudad"] in city_ids:
            assigned.add(row["ciudad"])
            deity = "none" if row["dios"] is None else DEITIES.get(row["dios"])
            emit(f"city:{city_ids[row['ciudad']]}", "worship.deity", deity, worship_at)
    if worship_at and capture["estado"] == "verificada":
        for city in sorted(set(city_ids) - assigned):
            emit(f"city:{city_ids[city]}", "worship.deity", "none", worship_at)
    details = capture.get("detalles_ciudades")
    if details is not None:
        known_ids = {**city_ids, capture["ciudad"]["nombre"]: capture["ciudad"]["id"]}
        for detail in details:
            if detail.get("observado_en") and detail["ciudad"] in known_ids:
                emit(f"city:{known_ids[detail['ciudad']]}", "worship.bonus_pct", detail.get("bendicion_actual_pct"),
                     detail["observado_en"])
    elif detail := capture.get("detalle_ciudad"):
        emit(f"city:{capture['ciudad']['id']}", "worship.bonus_pct", detail.get("bendicion_actual_pct"),
             capture.get("detalle_observado_en") or worship_at or at)


def _research(capture, account, route, alternatives, emit):
    at = capture["observado_en"]
    for path, key in (("research_points", "puntos_disponibles"), ("research_per_hour", "puntos_hora"),
                      ("research.scientists", "investigadores")):
        emit(account, path, capture.get(key), at)
    def normalize(row):
        pending = [item for item in row.get("datos_pendientes", []) if item not in ("Puntos disponibles", "Puntos por hora")]
        return {**row, "datos_pendientes": pending}

    if route is not None:
        emit(account, "research.route", normalize(route), at)
    if alternatives:
        emit(account, "research.options", [normalize(row) for row in alternatives], at)


def collect(request):
    scope = _scope(request)
    capture = request["capture"]
    kind = request["reader"]
    created = _date(request["created_at"], "created_at")
    server = request["server_code"]
    if capture.get("cuenta") != request["account_alias"]:
        raise ValueError("capture account does not match")
    verified = {
        "general": kind == "general" and capture.get("servidor") == f"https://{server}.ikariam.gameforge.com"
        and str(capture.get("islaId")).isdigit(),
        "sanctuary": capture.get("estado") in {"verificada", "parcial"},
        "research": capture.get("estado") in {"leida", "parcial"},
    }
    if kind != "general" and (capture.get("mundo") != scope["world"] or capture.get("servidor") != server):
        raise ValueError("capture world or server does not match")
    if not verified[kind]:
        raise ValueError("reader did not verify this capture")
    fields = []

    def emit(entity, path, value, at):
        if value is None:
            return
        if _date(at, "capture field timestamp") > created:
            raise ValueError("capture time is later than collection timestamp")
        fields.append({"entity": entity, "path": path, "value": value, "observed_at": at,
                       "source_id": "game-panel", "quality": "observed"})

    account = f"account:{scope['account_id']}"
    if kind == "general":
        _general(capture, emit)
    elif kind == "sanctuary":
        _sanctuary(capture, account, request.get("city_ids", {}), emit)
    else:
        _research(capture, account, request.get("route"), request.get("research_options", []), emit)
    return {"schema_version": "1.0.0", "kind": "observation_batch", "id": request["batch_id"], **scope,
            "created_at": request["created_at"], "producer": "operativo-general" if kind == "general" else "operativo-investigator",
            "data": {"sources": [{"id": "game-panel", "kind": "capture", "ref": request["source_ref"]}],
                     "fields": fields, "errors": [], "coverage": f"{kind}: {len(fields)} fields"}}
