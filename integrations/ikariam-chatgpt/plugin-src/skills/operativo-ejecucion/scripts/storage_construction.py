"""Compatibility API for the server storage capacity check."""
import importlib.util
from pathlib import Path

bridge_path = Path(__file__).resolve().parents[2] / "operativo-orquestador/scripts/kernel_bridge.py"
spec = importlib.util.spec_from_file_location("ikariam_kernel_bridge", bridge_path)
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


def storage_construction_issue(action, context, basis, now, max_age):
    return bridge.call("storageConstructionIssue", action, context, basis,
                       now.timestamp() * 1000, max_age.total_seconds() * 1000)
