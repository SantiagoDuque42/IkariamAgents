"""Link dated Atlas records to city and island observations for consultation."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import datetime
import json
from pathlib import Path
import re
import unicodedata


def label(value):
    return " ".join(unicodedata.normalize("NFC", value or "").split()).casefold()


def coordinates(value):
    if not isinstance(value, str):
        return None
    match = re.fullmatch(r"[ (\[]*(\d{1,3})\s*[:,]\s*(\d{1,3})[ )\]]*", value)
    return f"{int(match[1])}:{int(match[2])}" if match else None


def observation_time(item):
    value = item.get("observed_at")
    if value is None:
        return float("-inf")
    timestamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if timestamp.utcoffset() is None:
        raise ValueError(f"Fecha sin zona: {value}")
    return timestamp.timestamp()


def cross(data):
    server = data["server"]
    atlas_islands, atlas_cities = defaultdict(list), defaultdict(list)
    for island in data["islands"]:
        coord = coordinates(island["coordinates"])
        if island["server"] == server and coord:
            atlas_islands[coord].append(island)
    for city in data["cities"]:
        coord = coordinates(city["coordinates"])
        if city["server"] == server and coord:
            atlas_cities[coord].append(city)

    groups = {}
    for row in data["records"]:
        coord = coordinates(row.get("coordinates"))
        owner, city_name = label(row["player"]), label(row["city"])
        if row.get("server") != server or not owner or not city_name:
            continue
        key = (coord, city_name, owner)
        group = groups.setdefault(key, {
            "coordinates": coord, "city": row["city"], "player": row["player"], "farms": [],
        })
        evidence = {k: row[k] for k in ("ref", "kind", "observed_at", "reported_state") if row.get(k) is not None}
        if evidence not in group["farms"]:
            group["farms"].append(evidence)

    result = []
    for (coord, city_name, owner), group in groups.items():
        seen = atlas_cities.get(coord, [])
        exact = [entry for entry in seen if (label(entry["city"]), label(entry["player"])) == (city_name, owner)]
        status = "city_match" if exact else "city_unverified" if seen else "island_only" if coord in atlas_islands else (
            "island_unverified" if coord else "missing_coordinates"
        )
        group["match"] = status
        group["city_observations"] = [{
            k: entry[k] for k in ("ref", "observed_at", "city_id", "alliance", "level", "state")
            if entry.get(k) is not None
        } for entry in sorted(exact, key=observation_time, reverse=True)]
        group["state_differs"] = any(
            label(row["reported_state"]) != label(entry["state"])
            for row in group["farms"] if row.get("reported_state")
            for entry in group["city_observations"] if entry.get("state")
        )
        result.append(group)
    counts = Counter(item["match"] for item in result)
    return {"server": server, "scope": "information_only", "targets": result, "counts": dict(counts)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    args = parser.parse_args()
    data = json.loads(args.input.read_text(encoding="utf-8"))
    print(json.dumps(cross(data), ensure_ascii=False, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
