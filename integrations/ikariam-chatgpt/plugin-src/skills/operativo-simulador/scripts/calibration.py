"""Validate time models against separately observed expeditions before reusing them."""

from __future__ import annotations

from expeditions import STAGES, _duration
from simulator import _date, _scope, _timestamp


def _interval_loss(predicted, measured):
    low, high = predicted
    start, end = measured
    return high - low + 2 * (max(0, low - start) + max(0, end - high))


def calibrate_expeditions(request):
    """Use at least two historical orders to fit and a later independent order to check."""
    scope = _scope(request)
    at = _date(request["as_of"], "as_of")
    expires = _date(request["review_after"], "review_after")
    if expires <= at:
        raise ValueError("a calibration must have a review date after evaluation")
    stage = request["stage"]
    if stage not in STAGES:
        raise ValueError("unknown expedition stage")
    context = request["context"]
    required = ("city_id", "island_id", "game_version", "route", "timing_regime")
    if any(not context.get(key) for key in required):
        raise ValueError("indicate account, islands, game version, route and measured timing regime")
    if stage == "combat" and (not context.get("level") or not context.get("combat_regime")):
        raise ValueError("combat calibration also requires the same village level and formation regime")
    volume = _duration(request["material_range"]) if stage == "loading" else None
    seen = {}
    for report in request["reconciliations"]:
        if _scope(report) != scope:
            raise ValueError("different expedition owner or world")
        if _date(report["as_of"], "reconciliation.as_of") > at:
            continue
        for row in report["expeditions"]:
            data = row.get("durations", {}).get(stage)
            if not data or data["context"] != context or _date(data["observed_at"], "duration.observed_at") > at:
                continue
            if volume and (data.get("materials") is None or not volume[0] <= data["materials"] <= volume[1]):
                continue
            if len(set(data["event_ids"])) != 2 or not all(data["source_refs"]):
                continue
            name = row["order_key"]
            duration = _duration(data["measured_seconds"])
            fact = (tuple(data["event_ids"]), duration)
            if name in seen and seen[name][0] != fact:
                raise ValueError("conflicting observations of the same expedition stage")
            seen[name] = (fact, data)

    samples = sorted(((order, pair) for order, pair in seen.items()), key=lambda e: (
        _date(e[1][1]["observed_at"], "duration.observed_at"), e[0]
    ))
    result = {**scope, "stage": stage, "context": context, "usable_expeditions": len(samples),
              "validated_at": _timestamp(at), "review_after": _timestamp(expires)}
    if len(samples) < 3:
        return {**result, "status": "insufficient_evidence"}
    event_ids = [event for _, (fact, _) in samples for event in fact[0]]
    if len(set(event_ids)) != len(event_ids):
        raise ValueError("distinct expeditions reuse a measurement")
    fit, holdout = samples[:-1], samples[-1]
    train_dates = [_date(item[1][1]["observed_at"], "duration.observed_at") for item in fit]
    heldout_data = holdout[1][1]
    if max(train_dates) >= _date(heldout_data["finished_at"], "validation finished_at"):
        return {**result, "status": "validation_not_later_than_fitting"}
    intervals = [fact[1] for _, (fact, _) in fit]
    candidate = (min(low for low, _ in intervals), max(high for _, high in intervals))
    observed = holdout[1][0][1]
    baseline = _duration(heldout_data.get("predicted_seconds"))
    lost_before = _interval_loss(baseline, observed) if baseline else None
    lost_after = _interval_loss(candidate, observed)
    verified = candidate[0] <= observed[0] and observed[1] <= candidate[1]
    improves = lost_before is None or lost_after < lost_before
    return {**result, "status": "active" if verified and improves else "candidate", "seconds": candidate,
            "validation_seconds": observed, "loss_before_seconds": lost_before, "loss_after_seconds": lost_after,
            "training_order_keys": [order for order, _ in fit], "validation_order_key": holdout[0],
            "source_ref": " | ".join(dict.fromkeys(ref for _, (_, data) in samples for ref in data["source_refs"])),
            **({"material_range": volume} if volume else {})}
