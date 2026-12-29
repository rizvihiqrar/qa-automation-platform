import io
import json
import unittest
from pathlib import Path

import make_examples
from ops import datacheck, logparse
from ops.cli import main

ROOT = Path(__file__).resolve().parent.parent
EX = ROOT / "examples"


class SeededFiles(unittest.TestCase):
    def test_the_files_are_exactly_what_make_examples_writes(self):
        for name, text in make_examples.FILES.items():
            self.assertEqual((EX / name).read_text(encoding="utf-8").replace("\r\n", "\n"), text, name)

    def test_the_generator_is_repeatable(self):
        self.assertEqual(make_examples.access_log(), make_examples.access_log())

    def test_the_access_log_has_the_seeded_numbers(self):
        r = logparse.analyse((EX / "access.log").read_text(encoding="utf-8").splitlines())
        self.assertEqual((r.total, len(r.malformed)), (240, 3))
        self.assertEqual([n for n, _ in r.malformed], [38, 113, 202])

    def test_the_access_log_finds_exactly_three_seeded_problems(self):
        r = logparse.analyse((EX / "access.log").read_text(encoding="utf-8").splitlines())
        self.assertEqual([(f["kind"], f["where"]) for f in r.findings], [("malformed-lines", "line 38"), ("high-error-route", "POST /payments"), ("slow-route", "GET /search")])

    def test_only_payments_fails_and_only_search_is_slow(self):
        r = logparse.analyse((EX / "access.log").read_text(encoding="utf-8").splitlines())
        self.assertEqual([x.route for x in r.routes if x.errors], ["POST /payments"])
        self.assertEqual([x.route for x in r.routes if x.p95_ms > 1000], ["GET /search"])

    def test_the_orders_file_has_eight_seeded_problems_one_of_each_kind_but_one(self):
        spec = json.loads((EX / "orders.spec.json").read_text(encoding="utf-8"))
        f = datacheck.check((EX / "orders.csv").read_text(encoding="utf-8"), spec)
        self.assertEqual([(x["kind"], x["line"]) for x in f], [("duplicate", 8), ("empty-required", 9), ("bad-enum", 10), ("out-of-range", 11), ("bad-type", 12), ("pattern-mismatch", 13), ("ragged-row", 14), ("bad-type", 15)])

    def test_the_first_seven_orders_are_clean(self):
        spec = json.loads((EX / "orders.spec.json").read_text(encoding="utf-8"))
        text = "\n".join((EX / "orders.csv").read_text(encoding="utf-8").splitlines()[:7]) + "\n"
        self.assertEqual(datacheck.check(text, spec), [])

    def test_git_does_not_ignore_the_example_log(self):
        # a root rule for *.log once hid a log committed as a test input, so a fresh clone failed
        import shutil
        import subprocess

        if shutil.which("git") is None:
            self.skipTest("no git on this machine")
        r = subprocess.run(["git", "check-ignore", "-q", "examples/access.log"], cwd=ROOT)
        self.assertEqual(r.returncode, 1, "examples/access.log is ignored by git")

    def test_no_real_looking_addresses(self):
        text = (EX / "orders.csv").read_text(encoding="utf-8")
        for line in text.splitlines()[1:]:
            for part in line.split(","):
                if "@" in part:
                    self.assertTrue(part.endswith(".example") or part == "not-an-email", part)

    def test_the_demo_commands_give_the_exit_codes_in_the_docs(self):
        out, err = io.StringIO(), io.StringIO()
        self.assertEqual(main(["logparse", str(EX / "access.log")], out, err), 1)
        self.assertEqual(main(["datacheck", str(EX / "orders.csv"), "--spec", str(EX / "orders.spec.json")], out, err), 1)
