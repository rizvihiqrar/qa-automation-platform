import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from ops.cli import main

ROOT = Path(__file__).resolve().parent.parent
LOG = str(ROOT / "examples" / "access.log")
CSV = str(ROOT / "examples" / "orders.csv")
SPEC = str(ROOT / "examples" / "orders.spec.json")
GOOD_LINE = "2026-12-28T09:00:00Z GET /health 200 5ms 10B\n"


def run(*argv: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    return main(list(argv), out, err), out.getvalue(), err.getvalue()


def tmp(name: str, text: str) -> str:
    d = tempfile.mkdtemp()
    p = Path(d) / name
    p.write_text(text, encoding="utf-8")
    return str(p)


class LogparseCommand(unittest.TestCase):
    def test_seeded_log_exits_1(self):
        code, out, _ = run("logparse", LOG)
        self.assertEqual(code, 1)
        self.assertIn("240 requests, 3 unreadable lines", out)

    def test_clean_log_exits_0(self):
        code, out, _ = run("logparse", tmp("a.log", GOOD_LINE * 3))
        self.assertEqual((code, "no findings" in out), (0, True))

    def test_top_limits_the_table(self):
        _, out, _ = run("logparse", LOG, "--top", "2")
        self.assertEqual(sum(1 for line in out.splitlines() if line.startswith(("GET ", "POST "))), 2)

    def test_top_zero_is_an_input_error(self):
        code, _, err = run("logparse", LOG, "--top", "0")
        self.assertEqual((code, "--top must be 1 or more" in err), (2, True))

    def test_json_output_is_valid_and_has_the_findings(self):
        code, out, _ = run("logparse", LOG, "--json")
        data = json.loads(out)
        self.assertEqual((code, data["total"], len(data["findings"])), (1, 240, 3))

    def test_missing_file_exits_2_and_names_it(self):
        code, out, err = run("logparse", "no-such.log")
        self.assertEqual((code, out), (2, ""))
        self.assertIn("cannot read no-such.log", err)

    def test_a_binary_file_exits_2(self):
        d = tempfile.mkdtemp()
        p = Path(d) / "x.log"
        p.write_bytes(b"\xff\xfe\x00bad")
        self.assertEqual(run("logparse", str(p))[0], 2)


class DatacheckCommand(unittest.TestCase):
    def test_seeded_file_exits_1_with_8_findings(self):
        code, out, _ = run("datacheck", CSV, "--spec", SPEC)
        self.assertEqual(code, 1)
        self.assertIn("8 findings in 14 rows", out)

    def test_clean_file_exits_0(self):
        head = "order_id,customer,status,amount,placed_on,email\n"
        code, out, _ = run("datacheck", tmp("o.csv", head + "1001,A,open,1,2026-01-01,a@b.example\n"), "--spec", SPEC)
        self.assertEqual((code, out), (0, "no findings in 1 rows\n"))

    def test_json_output(self):
        code, out, _ = run("datacheck", CSV, "--spec", SPEC, "--json")
        data = json.loads(out)
        self.assertEqual((code, data["name"], data["rows"], len(data["findings"])), (1, "orders", 14, 8))

    def test_the_spec_is_required(self):
        import contextlib

        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(run("datacheck", CSV)[0], 2)

    def test_a_spec_that_is_not_json_exits_2(self):
        code, _, err = run("datacheck", CSV, "--spec", tmp("s.json", "{nope"))
        self.assertEqual(code, 2)
        self.assertIn("is not valid JSON", err)

    def test_a_spec_with_a_bad_column_exits_2_and_names_the_column(self):
        code, _, err = run("datacheck", CSV, "--spec", tmp("s.json", '{"columns": {"a": {"type": "blob"}}}'))
        self.assertEqual(code, 2)
        self.assertIn('column "a"', err)

    def test_an_empty_csv_exits_2(self):
        code, _, err = run("datacheck", tmp("e.csv", ""), "--spec", SPEC)
        self.assertEqual(code, 2)
        self.assertIn("no header line", err)

    def test_a_missing_csv_exits_2(self):
        self.assertEqual(run("datacheck", "nope.csv", "--spec", SPEC)[0], 2)


class BadSpecsAndLogs(unittest.TestCase):
    HEAD = "id\n1\n"

    def spec(self, col: dict) -> str:
        return tmp("s.json", json.dumps({"columns": {"id": col}}))

    def test_each_bad_limit_exits_2_with_a_message_not_a_traceback(self):
        for col in ({"type": "int", "min": "0"}, {"type": "date", "min": "01/01/2026"}, {"type": "int", "min": 5, "max": 1}, {"type": "enum", "values": [1]}, {"type": "str", "required": "no"}):
            code, out, err = run("datacheck", tmp("a.csv", self.HEAD), "--spec", self.spec(col))
            self.assertEqual((code, out), (2, ""), col)
            self.assertTrue(err.startswith("ops: "), err)

    def test_a_csv_that_starts_with_a_blank_line_exits_2(self):
        code, _, err = run("datacheck", tmp("a.csv", "\nid\n1\n"), "--spec", self.spec({"type": "int"}))
        self.assertEqual(code, 2)
        self.assertIn("first line is blank", err)

    def test_an_empty_log_is_not_clean_it_is_exit_2(self):
        code, out, err = run("logparse", tmp("a.log", ""))
        self.assertEqual((code, out), (2, ""))
        self.assertIn("has no requests in it", err)

    def test_a_log_of_blank_lines_is_also_exit_2(self):
        self.assertEqual(run("logparse", tmp("a.log", "\n\n  \n"))[0], 2)

    def test_a_log_of_only_junk_is_a_finding_exit_1(self):
        code, out, _ = run("logparse", tmp("a.log", "junk\nmore junk\n"))
        self.assertEqual(code, 1)
        self.assertIn("malformed-lines", out)

    def test_the_report_refuses_an_empty_log_and_writes_nothing(self):
        d = Path(tempfile.mkdtemp()) / "out"
        code, _, _ = run("report", "--logs", tmp("a.log", ""), "--data", CSV, "--spec", SPEC, "--out", str(d))
        self.assertEqual(code, 2)
        self.assertFalse(d.exists())

    def test_head_requests_do_not_raise_a_false_finding(self):
        code, out, _ = run("logparse", tmp("a.log", GOOD_LINE.replace("GET", "HEAD") * 3))
        self.assertEqual((code, "no findings" in out), (0, True))


class ReportCommand(unittest.TestCase):
    def test_writes_both_files_and_exits_1_when_there_are_findings(self):
        d = tempfile.mkdtemp()
        code, out, _ = run("report", "--logs", LOG, "--data", CSV, "--spec", SPEC, "--out", d, "--title", "Cedar Lane daily report")
        self.assertEqual(code, 1)
        self.assertTrue((Path(d) / "report.md").read_text(encoding="utf-8").startswith("# Cedar Lane daily report\n"))
        self.assertIn("<title>Cedar Lane daily report</title>", (Path(d) / "report.html").read_text(encoding="utf-8"))
        self.assertIn("wrote ", out)

    def test_creates_the_output_folder(self):
        d = Path(tempfile.mkdtemp()) / "a" / "b"
        run("report", "--logs", LOG, "--data", CSV, "--spec", SPEC, "--out", str(d))
        self.assertTrue((d / "report.md").exists())

    def test_clean_inputs_exit_0_and_say_all_clear(self):
        d = tempfile.mkdtemp()
        head = "order_id,customer,status,amount,placed_on,email\n"
        code, _, _ = run("report", "--logs", tmp("a.log", GOOD_LINE), "--data", tmp("o.csv", head + "1001,A,open,1,2026-01-01,a@b.example\n"), "--spec", SPEC, "--out", d)
        self.assertEqual(code, 0)
        self.assertIn("ALL CLEAR", (Path(d) / "report.md").read_text(encoding="utf-8"))

    def test_a_bad_input_writes_nothing(self):
        d = Path(tempfile.mkdtemp()) / "out"
        code, _, _ = run("report", "--logs", LOG, "--data", "nope.csv", "--spec", SPEC, "--out", str(d))
        self.assertEqual(code, 2)
        self.assertFalse(d.exists())

    def test_an_output_path_that_is_a_file_exits_2(self):
        code, _, err = run("report", "--logs", LOG, "--data", CSV, "--spec", SPEC, "--out", tmp("file.txt", "x"))
        self.assertEqual(code, 2)
        self.assertIn("cannot write the report", err)

    def test_files_use_unix_line_endings(self):
        d = tempfile.mkdtemp()
        run("report", "--logs", LOG, "--data", CSV, "--spec", SPEC, "--out", d)
        self.assertNotIn(b"\r\n", (Path(d) / "report.md").read_bytes())

    def test_two_runs_write_identical_files(self):
        a, b = tempfile.mkdtemp(), tempfile.mkdtemp()
        for d in (a, b):
            run("report", "--logs", LOG, "--data", CSV, "--spec", SPEC, "--out", d)
        for name in ("report.md", "report.html"):
            self.assertEqual((Path(a) / name).read_bytes(), (Path(b) / name).read_bytes())


class Usage(unittest.TestCase):
    def test_no_command_exits_2(self):
        import contextlib

        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(run()[0], 2)

    def test_unknown_command_exits_2(self):
        import contextlib

        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(run("explode")[0], 2)

    def test_help_exits_0(self):
        import contextlib

        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(run("--help")[0], 0)

    def test_real_process_exit_code_and_output(self):
        r = subprocess.run([sys.executable, "-m", "ops", "logparse", LOG], capture_output=True, text=True, cwd=ROOT)
        self.assertEqual(r.returncode, 1)
        self.assertIn("FINDING slow-route", r.stdout)

    def test_real_process_input_error_goes_to_stderr(self):
        r = subprocess.run([sys.executable, "-m", "ops", "logparse", "nope.log"], capture_output=True, text=True, cwd=ROOT)
        self.assertEqual((r.returncode, r.stdout), (2, ""))
        self.assertTrue(r.stderr.startswith("ops: cannot read nope.log"))

    def test_the_package_uses_only_the_standard_library(self):
        stdlib = set(sys.stdlib_module_names)
        for f in (ROOT / "ops").glob("*.py"):
            for line in f.read_text(encoding="utf-8").splitlines():
                if line.startswith(("import ", "from ")) and not line.startswith("from ."):
                    mod = line.split()[1].split(".")[0]
                    self.assertIn(mod, stdlib, f"{f.name}: {line}")
