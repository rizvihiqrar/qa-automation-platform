"""Command line: python -m ops logparse | datacheck | report. Exit 0 clean, 1 findings, 2 bad input."""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import TextIO

from . import datacheck, logparse, reportbuild


class InputProblem(Exception):
    """Something the person running the tool has to fix."""


def _read(path: str) -> str:
    try:
        return Path(path).read_text(encoding="utf-8")
    except FileNotFoundError:
        raise InputProblem(f"cannot read {path}: no such file") from None
    except (OSError, UnicodeDecodeError) as e:
        raise InputProblem(f"cannot read {path}: {e}") from None


def _analyse(path: str) -> logparse.Report:
    report = logparse.analyse(_read(path).splitlines())
    if report.total == 0 and not report.malformed:
        raise InputProblem(f"{path} has no requests in it (an empty or truncated log is not a clean one)")
    return report


def _spec(path: str) -> dict:
    try:
        return datacheck.load_spec(json.loads(_read(path)))
    except json.JSONDecodeError as e:
        raise InputProblem(f"{path} is not valid JSON: {e}") from None
    except datacheck.SpecError as e:
        raise InputProblem(f"{path}: {e}") from None


def _parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="python -m ops", description="Log parsing, data checks and report building.")
    sub = p.add_subparsers(dest="command", required=True)
    a = sub.add_parser("logparse", help="analyse an access log")
    a.add_argument("file")
    a.add_argument("--top", type=int, default=5, help="how many routes to list (default 5)")
    a.add_argument("--json", action="store_true")
    b = sub.add_parser("datacheck", help="check a CSV file against a spec")
    b.add_argument("file")
    b.add_argument("--spec", required=True)
    b.add_argument("--json", action="store_true")
    c = sub.add_parser("report", help="build report.md and report.html from a log and a CSV file")
    c.add_argument("--logs", required=True)
    c.add_argument("--data", required=True)
    c.add_argument("--spec", required=True)
    c.add_argument("--out", required=True, help="folder for report.md and report.html")
    c.add_argument("--title", default="Operations report")
    return p


def main(argv: list[str], out: TextIO = sys.stdout, err: TextIO = sys.stderr) -> int:
    try:
        args = _parser().parse_args(argv)
    except SystemExit as e:  # argparse exits 2 on a usage error and 0 on --help
        return int(e.code or 0)
    try:
        if args.command == "logparse":
            if args.top < 1:
                raise InputProblem("--top must be 1 or more")
            report = _analyse(args.file)
            out.write(json.dumps(logparse.to_dict(report, args.top), indent=2) + "\n" if args.json else logparse.format_text(report, args.top))
            return 1 if report.findings else 0
        if args.command == "datacheck":
            text, spec = _read(args.file), _spec(args.spec)
            try:
                findings = datacheck.check(text, spec)
            except datacheck.SpecError as e:
                raise InputProblem(f"{args.file}: {e}") from None
            rows = datacheck.count_rows(text)
            out.write(json.dumps({"name": spec.get("name", ""), "rows": rows, "findings": findings}, indent=2) + "\n" if args.json else datacheck.format_text(findings, f" in {rows} rows"))
            return 1 if findings else 0
        log_report = _analyse(args.logs)
        text, spec = _read(args.data), _spec(args.spec)
        try:
            findings = datacheck.check(text, spec)
        except datacheck.SpecError as e:
            raise InputProblem(f"{args.data}: {e}") from None
        logs = logparse.to_dict(log_report)
        data = {"name": spec.get("name", "data"), "rows": datacheck.count_rows(text), "findings": findings}
        folder = Path(args.out)
        try:
            folder.mkdir(parents=True, exist_ok=True)
            (folder / "report.md").write_text(reportbuild.build_markdown(args.title, logs, data), encoding="utf-8", newline="\n")
            (folder / "report.html").write_text(reportbuild.build_html(args.title, logs, data), encoding="utf-8", newline="\n")
        except OSError as e:
            raise InputProblem(f"cannot write the report to {args.out}: {e}") from None
        out.write(f"wrote {folder / 'report.md'} and {folder / 'report.html'}\n")
        return 1 if (logs["findings"] or findings) else 0
    except InputProblem as e:
        err.write(f"ops: {e}\n")
        return 2
