import importlib.util
from pathlib import Path
from datetime import datetime, timedelta, timezone
import unittest

source = Path(__file__).resolve().parents[1] / "plugin-src/skills/operativo-ejecucion/scripts/storage_construction.py"
spec = importlib.util.spec_from_file_location("storage_construction", source)
storage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(storage)


class StorageConstructionTests(unittest.TestCase):
    def test_limit_with_active_and_pending_slots(self):
        now = datetime.now(timezone.utc)
        age = timedelta(minutes=10)
        action = {"building": "Depósito", "city_id": "marmoria",
                  "order_effect": {"target_id": "13", "parameters": {"level": 1}}}
        observation = {"complete": True, "evidence_ref": "ciudad y cola", "observed_at": now.isoformat(),
                       "built_positions": ["9", "10", "11"], "pending_positions": ["11", "12"]}
        context = {"storage_preflight": {"marmoria": observation}}
        check = storage.storage_construction_issue
        self.assertEqual(check(action, context, {}, now, age), "storage_limit_reached")
        context["storage_policy"] = {"manual_exceptions": {"marmoria": 5}}
        self.assertEqual(check(action, context, {}, now, age), "storage_exception_not_verified")
        self.assertIsNone(check(action, context, {"note:ops-config-v1": 1}, now, age))
        self.assertEqual(check(action, {}, {}, now, age), "storage_inventory_not_verified")
        self.assertEqual(check(action, context, {}, now + 2 * age, age), "storage_inventory_stale")
        upgrade = {**action, "order_effect": {"target_id": "9", "parameters": {"level": 6}}}
        self.assertIsNone(check(upgrade, {}, {}, now, age))
        self.assertIsNone(check({**action, "building": "Almacén"}, {}, {}, now, age))
        self.assertIsNone(check({**action, "building": "Depósito de mercantes"}, {}, {}, now, age))
