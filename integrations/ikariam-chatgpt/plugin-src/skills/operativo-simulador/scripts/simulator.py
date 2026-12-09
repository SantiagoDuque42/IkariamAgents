"""Project Ikariam stock and compare retained predictions with observations."""

from __future__ import annotations

import argparse
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path
import sys


VERSION = "1.0.0"
EVENT_FIELDS = ("delta", "net_per_hour", "minimum", "maximum")


def _text(value, label):
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{label}: expected nonempty string")
    return value


def _number(value, label, *, minimum=None, nullable=False):
    if nullable and value is None:
        return None
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValueError(f"{label}: expected finite number")
    if minimum is not None and value < minimum:
        raise ValueError(f"{label}: value must be at least {minimum}")
    return value


def _date(value, label):
    value = _text(value, label)
    if value.endswith("Z"):
        value = value[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError as exc:
        raise ValueError(f"{label}: invalid timestamp") from exc
    if parsed.utcoffset() is None:
        raise ValueError(f"{label}: explicit timezone required")
    return parsed.astimezone(timezone.utc)


def _timestamp(value):
    return value.isoformat().replace("+00:00", "Z") if value is not None else None


def _rows(document, key, *, optional=False):
    rows = document.get(key, []) if optional else document[key]
    if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
        raise ValueError(f"{key}: expected an array of objects")
    return rows


def _scope(document):
    return {key: _text(document[key], key) for key in ("account_id", "world")}


def _check_bounds(minimum, maximum):
    if maximum is not None and maximum < minimum:
        raise ValueError("maximum must not be less than minimum")


def _events(document, known_keys):
    by_id = {}
    for row in _rows(document, "events", optional=True):
        event_id = _text(row["id"], "event.id")
        key = _text(row["key"], "event.key")
        if key not in known_keys:
            raise ValueError(f"event {event_id}: unknown series {key}")
        at = _date(row["at"], "event.at")
        changes = {
            name: _number(
                row[name],
                f"event.{name}",
                minimum=0 if name in ("minimum", "maximum") else None,
                nullable=name in ("net_per_hour", "maximum"),
            )
            for name in EVENT_FIELDS
            if name in row
        }
        if not changes:
            raise ValueError(f"event {event_id}: no changes specified")
        event = (key, at, changes)
        if by_id.setdefault(event_id, event) != event:
            raise ValueError(f"event {event_id}: conflicting duplicate")
    by_key = defaultdict(list)
    for event_id, (key, at, changes) in by_id.items():
        by_key[key].append((at, event_id, changes))
    for events in by_key.values():
        events.sort(key=lambda event: event[:2])
    return by_key


@dataclass
class _Series:
    key: str
    unit: str
    observed_at: datetime
    stock: float | None
    net_per_hour: float | None
    minimum: float
    maximum: float | None
    now: datetime = field(init=False)
    first_empty_at: datetime | None = None
    first_full_at: datetime | None = None
    lost_to_capacity: float | None = 0
    unmet_delta: float | None = 0
    applied_event_ids: list[str] = field(default_factory=list)
    issues: list[str] = field(default_factory=list)

    def __post_init__(self):
        self.now = self.observed_at
        _check_bounds(self.minimum, self.maximum)
        if self.stock is None:
            self._make_uncertain("unknown_initial_stock")
        elif self.stock < self.minimum:
            raise ValueError(f"series {self.key}: observed stock is below minimum")
        elif self.maximum is not None and self.stock > self.maximum:
            # Keep genuine observations even if a production cap is already exceeded.
            self.issues.append("observed_stock_above_capacity")
        self._mark_bounds(self.observed_at)

    @classmethod
    def from_row(cls, row):
        return cls(
            key=_text(row["key"], "series.key"),
            unit=_text(row["unit"], "series.unit"),
            observed_at=_date(row["observed_at"], "series.observed_at"),
            stock=_number(row["stock"], "series.stock", minimum=0, nullable=True),
            net_per_hour=_number(row.get("net_per_hour"), "series.net_per_hour", nullable=True),
            minimum=_number(row.get("minimum", 0), "series.minimum", minimum=0),
            maximum=_number(row.get("maximum"), "series.maximum", minimum=0, nullable=True),
        )

    def _mark_bounds(self, at):
        if self.stock is None:
            return
        if self.first_empty_at is None and self.stock <= self.minimum:
            self.first_empty_at = at
        if self.first_full_at is None and self.maximum is not None and self.stock >= self.maximum:
            self.first_full_at = at

    def _make_uncertain(self, issue):
        self.stock = None
        self.lost_to_capacity = None
        self.unmet_delta = None
        if issue not in self.issues:
            self.issues.append(issue)

    def _apply_delta(self, delta):
        if self.stock is None:
            return
        target = _number(self.stock + delta, "projected stock")
        if delta > 0 and self.maximum is not None:
            # A cap constrains new gains and does not erase stock already recorded.
            cap = max(self.stock, self.maximum)
            self.lost_to_capacity += max(0, target - cap)
            target = min(cap, target)
        if delta < 0:
            target = max(self.minimum, target)
        self.stock = target

    def advance(self, at):
        if at <= self.now:
            return
        if self.stock is None:
            self.now = at
            return
        if self.net_per_hour is None:
            self._make_uncertain("unknown_net_rate")
            self.now = at
            return
        hours = (at - self.now).total_seconds() / 3600
        delta = self.net_per_hour * hours
        target = _number(self.stock + delta, "projected stock")
        if self.first_full_at is None and self.maximum is not None and delta > 0 and target >= self.maximum:
            self.first_full_at = self.now + timedelta(hours=(self.maximum - self.stock) / self.net_per_hour)
        if self.first_empty_at is None and delta < 0 and target <= self.minimum:
            self.first_empty_at = self.now + timedelta(hours=(self.minimum - self.stock) / self.net_per_hour)
        self._apply_delta(delta)
        self.now = at

    def apply_event(self, event_id, changes):
        self.minimum = changes.get("minimum", self.minimum)
        self.maximum = changes.get("maximum", self.maximum)
        _check_bounds(self.minimum, self.maximum)
        if self.stock is not None and self.stock < self.minimum:
            self._make_uncertain("minimum_above_projected_stock")
        self.net_per_hour = changes.get("net_per_hour", self.net_per_hour)
        delta = changes.get("delta", 0)
        if self.stock is not None and self.stock + delta < self.minimum:
            self.unmet_delta += self.minimum - (self.stock + delta)
            if "event_exceeds_projected_stock" not in self.issues:
                self.issues.append("event_exceeds_projected_stock")
        self._apply_delta(delta)
        self._mark_bounds(self.now)
        self.applied_event_ids.append(event_id)

    def result(self):
        free_capacity = None
        if self.stock is not None and self.maximum is not None:
            free_capacity = max(0, self.maximum - self.stock)
        return {
            "key": self.key,
            "unit": self.unit,
            "observed_at": _timestamp(self.observed_at),
            "stock": self.stock,
            "net_per_hour": self.net_per_hour,
            "minimum": self.minimum,
            "maximum": self.maximum,
            "free_capacity": free_capacity,
            "lost_to_capacity": self.lost_to_capacity,
            "unmet_delta": self.unmet_delta,
            "first_empty_at": _timestamp(self.first_empty_at),
            "first_full_at": _timestamp(self.first_full_at),
            "applied_event_ids": self.applied_event_ids,
            "issues": self.issues,
        }


def project(request):
    """Project independent series anchored by existing timestamped observations."""
    scope = _scope(request)
    snapshot_id = _text(request["snapshot_id"], "snapshot_id")
    as_of = _date(request["as_of"], "as_of")
    by_key = {}
    for row in _rows(request, "series"):
        series = _Series.from_row(row)
        if series.key in by_key:
            raise ValueError(f"duplicate series key {series.key}")
        if series.observed_at > as_of:
            raise ValueError(f"series {series.key}: observation is after projection target")
        by_key[series.key] = series
    events = _events(request, by_key)
    for series in by_key.values():
        for at, event_id, changes in events.get(series.key, []):
            if series.observed_at < at <= as_of:
                series.advance(at)
                series.apply_event(event_id, changes)
        series.advance(as_of)
    return {
        "schema_version": VERSION,
        **scope,
        "snapshot_id": snapshot_id,
        "as_of": _timestamp(as_of),
        "series": [series.result() for series in by_key.values()],
    }


def compare(request):
    """Measure forecast error against observations of the same timestamp and unit."""
    scope = _scope(request)
    projection = request["projection"]
    if _scope(projection) != scope:
        raise ValueError("projection account or world does not match observations")
    if projection["schema_version"] != VERSION:
        raise ValueError("unsupported projection version")
    snapshot_id = _text(projection["snapshot_id"], "projection.snapshot_id")
    as_of = _date(projection["as_of"], "projection.as_of")
    forecast = {}
    for row in _rows(projection, "series"):
        key = _text(row["key"], "projection.series.key")
        unit = _text(row["unit"], "projection.series.unit")
        value = _number(row["stock"], "projection.series.stock", minimum=0, nullable=True)
        if key in forecast:
            raise ValueError(f"duplicate projection series key {key}")
        forecast[key] = (unit, value)
    sightings = {}
    observations = []
    for row in _rows(request, "observations"):
        key = _text(row["key"], "observation.key")
        unit = _text(row["unit"], "observation.unit")
        at = _date(row["observed_at"], "observation.observed_at")
        observed = _number(row["stock"], "observation.stock", minimum=0)
        tolerance = _number(row.get("absolute_tolerance", 0), "observation.absolute_tolerance", minimum=0)
        identity = (key, unit, at)
        value = (observed, tolerance)
        if identity in sightings:
            if sightings[identity] != value:
                raise ValueError(f"series {key}: conflicting observations at {_timestamp(at)}")
            continue
        sightings[identity] = value
        expected = delta = absolute = relative = None
        if key not in forecast:
            status = "unknown_series"
        elif unit != forecast[key][0]:
            status = "different_unit"
        elif at != as_of:
            status = "different_time"
        elif forecast[key][1] is None:
            status = "unavailable_projection"
        else:
            expected = forecast[key][1]
            delta = observed - expected
            absolute = abs(delta)
            if observed:
                relative = _number(absolute / observed, "relative error")
            status = "within_tolerance" if absolute <= tolerance else "diverged"
        observations.append(
            {
                "key": key,
                "unit": unit,
                "observed_at": _timestamp(at),
                "projected": expected,
                "observed": observed,
                "delta": delta,
                "absolute_error": absolute,
                "relative_error": relative,
                "absolute_tolerance": tolerance,
                "status": status,
            }
        )
    return {
        "schema_version": VERSION,
        **scope,
        "snapshot_id": snapshot_id,
        "as_of": _timestamp(as_of),
        "observations": observations,
    }


def _reject_constant(value):
    raise ValueError(f"invalid JSON number {value}")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=("project", "compare"))
    parser.add_argument("input", help="Path to a JSON request, or - for stdin")
    args = parser.parse_args(argv)
    try:
        body = sys.stdin.read() if args.input == "-" else Path(args.input).read_text(encoding="utf-8")
        request = json.loads(body, parse_constant=_reject_constant)
        operation = project if args.operation == "project" else compare
        print(json.dumps(operation(request), ensure_ascii=False, allow_nan=False, indent=2))
    except (OSError, KeyError, TypeError, ValueError, OverflowError) as exc:
        parser.exit(2, f"{parser.prog}: {exc}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
