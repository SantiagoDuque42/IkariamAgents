"""Compatibility API for the JavaScript construction and stock-planning engine."""
from simulator import run_model


def timed_events(rows):
    return run_model("timed-events", rows)


def stock_ranges(projection, uncertainty, estimates, expected):
    return run_model("stock-ranges", dict(projection=projection, uncertainty=uncertainty,
                                         estimates=estimates, expected=expected))


def _cost(quotes, levels, material, model):
    return run_model("effective-cost", dict(quotes=quotes, levels=levels, material=material, model=model))


def construction_plan(request, mirror=None):
    return run_model("construction-plan", request)
