from datetime import datetime, timezone
import json
from pathlib import Path
import tempfile
import time
import unittest
import urllib.error

from agent import Agent, DurableLedger
from contract import ROUTE_GRAPHS, ROUTE_VERSION, ContractError, validate_command


class ContractTests(unittest.TestCase):
    def setUp(self) -> None:
        fixtures = json.loads((Path(__file__).parents[2] / "contracts" / "fixtures.json").read_text(encoding="utf-8"))
        self.command = fixtures["commands"][0]

    def synthetic_command(self) -> dict:
        payload = self.command["payload"]
        return {
            **self.command,
            "payload": {**payload, "legId": f"SIM_{payload['fromStopCode']}_{payload['toStopCode']}"},
        }

    def test_accepts_v2_fixture(self) -> None:
        now = datetime(2026, 8, 22, 2, 1, tzinfo=timezone.utc)
        command = self.synthetic_command()
        self.assertEqual(validate_command(command, command["vehicleId"], now)["schemaVersion"], 2)

    def test_rejects_unknown_version(self) -> None:
        with self.assertRaises(ContractError):
            validate_command({**self.command, "schemaVersion": 3}, self.command["vehicleId"])

    def test_cancel_has_no_state_precondition(self) -> None:
        fixtures = json.loads((Path(__file__).parents[2] / "contracts" / "fixtures.json").read_text(encoding="utf-8"))
        cancel = fixtures["commands"][1]
        self.assertNotIn("preconditions", validate_command(cancel, cancel["vehicleId"], datetime(2026, 8, 22, 2, 3, tzinfo=timezone.utc)))

    def test_rejects_unapproved_physical_leg(self) -> None:
        command = {
            **self.command,
            "payload": {**self.command["payload"], "phase": "validation", "legId": "A_B"},
        }
        with self.assertRaisesRegex(ContractError, "not approved"):
            validate_command(command, command["vehicleId"], datetime(2026, 8, 22, 2, 1, tzinfo=timezone.utc))

    def huachuang_command(self, leg_id: str = "HC_MAIN_SIDE") -> dict:
        graph = json.loads((Path(__file__).parents[2] / "contracts" / "route-graph.huachuang-v1.json").read_text(encoding="utf-8"))
        return {
            **self.command,
            "payload": {
                **self.command["payload"], "phase": "validation", "legId": leg_id,
                "fromStopCode": "MAIN_GATE", "toStopCode": "SIDE_GATE",
                "routeGraphVersion": graph["version"], "routeGraphChecksum": graph["checksum"],
            },
        }

    def test_knows_both_sites(self) -> None:
        self.assertEqual(sorted(ROUTE_GRAPHS), ["huachuang-two-stop-route-v1", "ndhu-four-stop-route-v5"])
        self.assertEqual(ROUTE_VERSION, "ndhu-four-stop-route-v5")

    def test_huachuang_leg_reaches_its_own_capability_gate(self) -> None:
        # 版本與 leg 都對得上花創，所以擋下它的是「尚未簽核」，而不是版本不符。
        with self.assertRaisesRegex(ContractError, "not approved"):
            validate_command(self.huachuang_command(), self.command["vehicleId"], datetime(2026, 8, 22, 2, 1, tzinfo=timezone.utc))

    def test_campus_leg_cannot_run_under_the_huachuang_graph(self) -> None:
        with self.assertRaises(ContractError) as caught:
            validate_command(self.huachuang_command("A_B"), self.command["vehicleId"], datetime(2026, 8, 22, 2, 1, tzinfo=timezone.utc))
        self.assertEqual(caught.exception.code, "ROUTE_SEGMENT_NOT_ALLOWED")

    def test_huachuang_version_with_wrong_checksum_is_refused(self) -> None:
        command = self.huachuang_command()
        command["payload"]["routeGraphChecksum"] = "sha256:" + "0" * 64
        with self.assertRaises(ContractError) as caught:
            validate_command(command, self.command["vehicleId"], datetime(2026, 8, 22, 2, 1, tzinfo=timezone.utc))
        self.assertEqual(caught.exception.code, "ROUTE_VERSION_MISMATCH")

    def test_transport_failure_cannot_replace_a_completed_physical_result(self) -> None:
        command = {**self.synthetic_command(), "expiresAt": "2099-08-22T02:30:00Z"}

        class ControlPlaneStub:
            vehicle_id = command["vehicleId"]

            def __init__(self) -> None:
                self.attempts = 0
                self.delivered = []

            def post_event(self, event):
                self.attempts += 1
                if self.attempts <= 2:
                    raise urllib.error.URLError("temporary transport failure")
                self.delivered.append(event)

        class HardwareStub:
            @staticmethod
            def execute(_command):
                return {"state": "completed", "evidence": {"arrival": "verified"}}

        with tempfile.TemporaryDirectory() as directory:
            ledger = DurableLedger(Path(directory) / "ledger.json")
            control_plane = ControlPlaneStub()
            agent = Agent(control_plane, HardwareStub(), ledger)
            agent.accept(command)
            deadline = time.monotonic() + 2
            while command["commandId"] in agent.active and time.monotonic() < deadline:
                time.sleep(0.01)
            self.assertEqual(ledger.get(command["commandId"])["finalEvent"]["event"], "completed")
            agent.accept(command)
            self.assertEqual(control_plane.delivered[-1]["event"], "completed")
            agent.executor.shutdown(wait=True)


if __name__ == "__main__":
    unittest.main()
