"""The demo text: the three tools run on the seeded example files. Used by the docs and their test."""
from __future__ import annotations

import io
import tempfile
from pathlib import Path

from .cli import main

ROOT = Path(__file__).resolve().parent.parent


def run(argv: list[str]) -> tuple[int, str]:
    buf, err = io.StringIO(), io.StringIO()
    code = main(argv, buf, err)
    return code, buf.getvalue() + err.getvalue()


def demo_text() -> str:
    out: list[str] = []
    ex = ROOT / "examples"
    steps = [
        ("python -m ops logparse examples/access.log", ["logparse", str(ex / "access.log")]),
        ("python -m ops datacheck examples/orders.csv --spec examples/orders.spec.json", ["datacheck", str(ex / "orders.csv"), "--spec", str(ex / "orders.spec.json")]),
    ]
    for shown, argv in steps:
        code, text = run(argv)
        out += [f"$ {shown}", text.rstrip("\n"), f"exit code {code}", ""]
    with tempfile.TemporaryDirectory() as tmp:
        code, text = run(["report", "--logs", str(ex / "access.log"), "--data", str(ex / "orders.csv"), "--spec", str(ex / "orders.spec.json"), "--out", tmp, "--title", "Cedar Lane daily report"])
        assert text.startswith("wrote ")
    out += ["$ python -m ops report --logs examples/access.log --data examples/orders.csv --spec examples/orders.spec.json --out report", "wrote report/report.md and report/report.html", f"exit code {code}", ""]
    return "\n".join(out).rstrip("\n") + "\n"
