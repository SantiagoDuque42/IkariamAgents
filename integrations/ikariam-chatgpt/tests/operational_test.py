"""Behavior checks for local operational contracts; no network or account writes."""
import copy
import importlib.util
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "plugin-src/skills/operativo-orquestador"
sys.path.insert(0, str(BASE / "scripts"))
spec = importlib.util.spec_from_file_location("operational_kernel", BASE / "scripts/operational_kernel.py")
kernel = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kernel)


class OperationalTests(unittest.TestCase):
    def setUp(self):
        self.example = json.loads((BASE / "references/ejemplo-ciclo.json").read_text())
        self.docs = self.example["documents"]
        self.snapshot = next(d for d in self.docs if d["kind"] == "snapshot")
        self.decision = next(d for d in self.docs if d["kind"] == "decision")

    def check(self):
        return kernel.check_plan(self.snapshot, self.decision, self.example["now"])

    def assertError(self, prefix):
        self.assertTrue(any(error.startswith(prefix) for error in self.check()["errors"]))

    def test_schema_and_example(self):
        for document in self.docs:
            kernel.validate_document(document)
        self.assertTrue(self.check()["valid"])

    def test_module_registry_is_acyclic_and_sources_exist(self):
        registry = kernel.read_json(BASE / "references/modulos.json")
        order = kernel.validate_registry(registry)
        self.assertEqual(len(order), 18)
        self.assertLess(order.index("operativo-planificacion"), order.index("operativo-deliberacion"))
        self.assertLess(order.index("operativo-estado"), order.index("operativo-arbitraje"))
        registry["modules"][0]["depends_on"] = ["operativo-seguimiento"]
        with self.assertRaisesRegex(ValueError, "cyclic_dependency"):
            kernel.validate_registry(registry)

    def test_aggregate_spend_respects_reservations_and_floor(self):
        proposal = next(d for d in self.docs if d["kind"] == "proposal")
        self.decision["data"]["actions"].append(proposal["data"]["alternatives"][1])
        self.assertError("budget_conflict: city:demo-city:wood")

    def test_cross_account_and_world_are_rejected(self):
        self.decision["account_id"] = "another-account"
        self.decision["world"] = "another-world"
        self.assertError("identity_mismatch: account_id")
        self.assertError("identity_mismatch: world")

    def test_revision_change_invalidates_decision(self):
        self.snapshot["data"]["revisions"]["city:demo-city"] += 1
        self.assertError("revision_conflict")

    def test_missing_budget_cannot_be_filled_with_arrival(self):
        del self.snapshot["data"]["budgets"]["city:demo-city:wood"]
        self.snapshot["data"]["entities"]["in_transit"] = {"wood": 10000}
        self.assertError("unknown_budget: city:demo-city:wood")

    def test_stale_data_blocks_claims(self):
        self.snapshot["data"]["budgets"]["city:demo-city:wood"]["observed_at"] = "2026-11-24T08:00:00+01:00"
        self.assertError("stale_budget")

    def test_expired_decision_and_stricter_execution_freshness(self):
        self.decision["data"]["expires_at"] = "2026-11-24T17:59:00+01:00"
        self.assertError("decision_expired")
        self.decision["data"]["expires_at"] = "2026-11-24T18:30:00+01:00"
        self.snapshot["data"]["budgets"]["city:demo-city:wood"]["observed_at"] = "2026-11-24T17:00:00+01:00"
        self.assertTrue(self.check()["valid"])
        result = kernel.check_plan(self.snapshot, self.decision, self.example["now"], 30)
        self.assertFalse(result["valid"])

    def test_duplicate_and_already_issued_actions(self):
        action = self.decision["data"]["actions"][0]
        self.decision["data"]["actions"].append(copy.deepcopy(action))
        self.assertError("duplicate_action_id")
        self.snapshot["data"]["issued_idempotency_keys"] = [action["idempotency_key"]]
        self.assertError("reconciliation_required")

    def test_dependency_must_be_earlier_or_confirmed(self):
        self.decision["data"]["actions"][0]["depends_on"] = ["arrival-unconfirmed"]
        self.assertError("dependency_not_ready")
        self.snapshot["data"]["confirmed_action_ids"] = ["arrival-unconfirmed"]
        self.assertTrue(self.check()["valid"])

    def test_unknown_cost_is_never_executable(self):
        self.decision["data"]["actions"][0]["costs_known"] = False
        self.assertError("unknown_cost")

    def test_confirmation_needs_evidence(self):
        receipt = next(d for d in self.docs if d["kind"] == "receipt")
        receipt["data"]["status"] = "confirmed"
        with self.assertRaisesRegex(ValueError, "invalid_contract"):
            kernel.validate_document(receipt)
        receipt["data"]["evidence_refs"] = ["user-confirmation-001"]
        kernel.validate_document(receipt)

    def test_finite_numbers_and_timezones(self):
        self.snapshot["data"]["budgets"]["city:demo-city:wood"]["observed_quantity"] = float("nan")
        with self.assertRaisesRegex(ValueError, "non_finite"):
            self.check()
        with self.assertRaisesRegex(ValueError, "timezone_required"):
            kernel.date("2026-11-24T18:00:00")

    def test_observation_source_must_exist(self):
        batch = next(d for d in self.docs if d["kind"] == "observation_batch")
        batch["data"]["fields"][0]["source_id"] = "unknown-source"
        with self.assertRaisesRegex(ValueError, "unknown_source_id"):
            kernel.validate_document(batch)

    def assessed_action(self, name, wood, impact, delay=0, **assessment):
        action = copy.deepcopy(self.decision["data"]["actions"][0])
        action.update({
            "id": name, "idempotency_key": "test:" + name,
            "claims": {"city:demo-city:wood": wood},
        })
        return action, {
            "impact": impact, "delay_cost": delay, "opportunity_cost": 0,
            "reason": "Estimación del corte ficticio", "evidence_refs": ["fixture-stock-001"],
            **assessment,
        }

    def select(self, *candidates, extra_proposals=()):
        proposal = next(d for d in self.docs if d["kind"] == "proposal")
        proposal["data"]["alternatives"] = [action for action, _ in candidates]
        request = {
            "id": "test-arbitration", "objective": "Comparar el avance de los hitos",
            "expires_at": self.decision["data"]["expires_at"],
            "proposals": [*extra_proposals, proposal],
            "assessments": {action["id"]: assessment for action, assessment in candidates},
        }
        return kernel.arbitrate(self.snapshot, request, self.example["now"])

    def test_arbitration_compares_portfolio_and_reacts_to_new_cost_of_waiting(self):
        acopio = self.assessed_action("acopio-novaria", 700, 8)
        saqueo = self.assessed_action("saqueo", 400, 6, 2)
        obra = self.assessed_action("obra", 300, 3)
        result = self.select(acopio, saqueo, obra)
        self.assertEqual(result["next_action_id"], "saqueo")
        self.assertEqual(result["portfolio_value"], 11)
        self.assertEqual(result["claims"]["city:demo-city:wood"], 700)
        self.assertTrue(result["optimal_for_estimates"])
        self.assertIn("budget_conflict", result["decision"]["data"]["rejected"][0]["reason"])

        self.snapshot["data"]["revisions"]["city:demo-city"] += 1
        acopio[1]["delay_cost"] = 4
        self.assertEqual(self.select(saqueo, obra, acopio)["next_action_id"], "acopio-novaria")
        self.snapshot["data"]["issued_idempotency_keys"].append(acopio[0]["idempotency_key"])
        self.assertEqual(self.select(saqueo, obra, acopio)["next_action_id"], "saqueo")

    def test_arbitration_orders_prerequisites_and_uses_exclusive_alternative_once(self):
        prerequisite = self.assessed_action("reconocer", 0, 0, opportunity_cost=1)
        preferred = self.assessed_action("ruta-temprana", 400, 6, 3, exclusive_group="envio",
                                        latest_start_at="2026-11-24T18:05:00+01:00")
        alternate = self.assessed_action("ruta-tardia", 200, 4, exclusive_group="envio")
        independent = self.assessed_action("independiente", 100, 1)
        preferred[0]["depends_on"] = ["reconocer"]
        result = self.select(independent, alternate, prerequisite, preferred)
        self.assertEqual(result["next_action_id"], "reconocer")
        self.assertEqual(
            [action["id"] for action in result["decision"]["data"]["actions"]],
            ["reconocer", "ruta-temprana", "independiente"],
        )
        self.assertEqual(result["decision"]["data"]["expires_at"], "2026-11-24T18:05:00+01:00")
        self.assertEqual(result["decision"]["data"]["rejected"][0]["reason"], "exclusive_alternative_selected")
        self.assertTrue(kernel.check_plan(self.snapshot, result["decision"], self.example["now"])["valid"])

    def test_arbitration_defers_missing_evidence_and_expired_windows(self):
        stale = self.assessed_action("ventana-cerrada", 100, 9, latest_start_at=self.example["now"])
        unverified = self.assessed_action("sin-evidencia", 200, 9, evidence_refs=[])
        result = self.select(stale, unverified)
        self.assertEqual(result["decision"]["data"]["status"], "blocked")
        self.assertIsNone(result["next_action_id"])
        self.assertEqual([entry["reason"] for entry in result["decision"]["data"]["rejected"]],
                         ["assessment_without_evidence", "opportunity_expired"])

    def test_independent_actions_continue_when_a_proposal_or_diplomatic_evidence_is_stale(self):
        other_proposal = copy.deepcopy(next(d for d in self.docs if d["kind"] == "proposal"))
        other_proposal["world"] = "previous-world"
        treaty = self.assessed_action("tratado", 0, 20)
        treaty[0].update({
            "domain": "diplomacy", "module_id": "operativo-diplomat",
            "diplomacy": {"kind": "negotiate", "target": {"player_alias": "Jugador de prueba"}},
        })
        result = self.select(self.assessed_action("obra", 300, 3), treaty, extra_proposals=[other_proposal])
        self.assertEqual(result["next_action_id"], "obra")
        self.assertIn("diplomacy_revision_missing", result["decision"]["data"]["rejected"][0]["reason"])
        self.assertEqual(result["ignored_proposals"][0]["reason"], "proposal_outside_snapshot")


if __name__ == "__main__":
    unittest.main()
