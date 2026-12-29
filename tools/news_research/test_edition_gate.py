"""Offline examples only."""
from datetime import UTC, datetime, timedelta
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import unittest

spec = spec_from_file_location("gate", Path(__file__).with_name("edition_gate.py"))
gate = module_from_spec(spec)
spec.loader.exec_module(gate)
now = datetime(2026, 12, 29, 23, 8, tzinfo=UTC)
current = dict(id=22,run_number=3,run_attempt=1,head_branch="main",actor=dict(login="khazix777"),
               event="schedule",workflow_id=123,created_at=now.isoformat())
prior = dict(current,id=21,run_number=2,created_at=(now-timedelta(days=1)).isoformat(),conclusion="success")


class Gate(unittest.TestCase):
    def test_approval_or_success_required(self):
        self.assertTrue(gate.permitted([current,prior],3,22,now))
        self.assertTrue(gate.permitted([dict(prior,event="workflow_dispatch"),current],3,22,now))
        for rows in [[],[current],[prior]]:
            self.assertFalse(gate.permitted(rows,3,22,now))
        for patch in (dict(run_attempt=2),dict(actor=dict(login="other")),dict(head_branch="branch"),
                      dict(workflow_id=124),dict(event="pull_request"),dict(conclusion=None),
                      dict(conclusion="skipped"),dict(conclusion="failure"),dict(run_number=1),
                      dict(created_at=(now-timedelta(hours=1)).isoformat())):
            self.assertFalse(gate.permitted([current,{**prior,**patch}],3,22,now))

    def test_late_or_wrong_invocation(self):
        self.assertFalse(gate.permitted([current,prior],3,22,now+timedelta(hours=2)))
        self.assertFalse(gate.permitted([current,prior],3,999,now))
        self.assertFalse(gate.permitted([dict(current,event="workflow_dispatch"),prior],3,22,now))


if __name__ == "__main__":
    unittest.main()
