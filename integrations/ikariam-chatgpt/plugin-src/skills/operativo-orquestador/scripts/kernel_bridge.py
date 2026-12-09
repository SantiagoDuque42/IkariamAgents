"""Invoke the packaged operational kernel, shared with the Worker."""
from datetime import datetime
import json
from pathlib import Path
import subprocess

ENTRY = Path(__file__).with_name("kernel") / "cli.mjs"


def call(method, *args):
    def serialize(value):
        if isinstance(value, datetime):
            return value.isoformat()
        raise TypeError("expected_json_argument")
    try:
        payload = json.dumps({"method": method, "args": args}, default=serialize, allow_nan=False)
    except ValueError as exc:
        raise ValueError("non_finite_number") from exc
    result = subprocess.run(["node", str(ENTRY)], input=payload, text=True, capture_output=True, check=False)
    if not result.stdout:
        raise RuntimeError("operational_kernel_unavailable: " + result.stderr.strip())
    response = json.loads(result.stdout)
    if "error" in response:
        raise ValueError(response["error"])
    return response["result"]
