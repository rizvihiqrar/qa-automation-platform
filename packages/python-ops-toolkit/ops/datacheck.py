"""Checks a CSV file against a small JSON spec and lists every problem with its line number.

Spec shape:
    {"name": "orders", "columns": {"order_id": {"type": "int", "unique": true}, "status": {"type": "enum", "values": ["open"]}}}
Column options: type (str, int, float, date, enum), required (default true), unique, min, max, values, pattern.
"""
from __future__ import annotations

import csv
import io
import re
from datetime import date

TYPES = {"str", "int", "float", "date", "enum"}


class SpecError(ValueError):
    """The spec is not usable (a person must fix it, so the CLI exits 2)."""


def load_spec(spec: object) -> dict:
    if not isinstance(spec, dict) or not isinstance(spec.get("columns"), dict) or not spec["columns"]:
        raise SpecError('the spec needs a "columns" object with at least one column')
    for name, col in spec["columns"].items():
        if not isinstance(col, dict) or col.get("type") not in TYPES:
            raise SpecError(f'column "{name}" needs a "type" of {", ".join(sorted(TYPES))}')
        if col["type"] == "enum" and not (isinstance(col.get("values"), list) and col["values"] and all(isinstance(v, str) for v in col["values"])):
            raise SpecError(f'column "{name}" is an enum and needs a non-empty "values" list of text values')
        for flag in ("required", "unique"):
            if flag in col and not isinstance(col[flag], bool):
                raise SpecError(f'column "{name}": "{flag}" must be true or false, not {col[flag]!r}')
        _check_limits(name, col)
        if "pattern" in col:
            try:
                re.compile(col["pattern"])
            except re.error as e:
                raise SpecError(f'column "{name}" has a pattern that is not a regular expression: {e}') from None
    return spec


def _check_limits(name: str, col: dict) -> None:
    for key in ("min", "max"):
        if key not in col:
            continue
        v = col[key]
        if col["type"] in ("int", "float"):
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise SpecError(f'column "{name}": "{key}" must be a number, not {v!r}')
        elif col["type"] == "date":
            try:
                if not (isinstance(v, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", v)):
                    raise ValueError
                date.fromisoformat(v)
            except ValueError:
                raise SpecError(f'column "{name}": "{key}" must be a real date written YYYY-MM-DD, not {v!r}') from None
        else:
            raise SpecError(f'column "{name}": "{key}" only applies to int, float and date columns')
    if "min" in col and "max" in col and col["min"] > col["max"]:
        raise SpecError(f'column "{name}": "min" is above "max"')


def _finding(kind: str, line: int, column: str, detail: str) -> dict:
    return {"kind": kind, "line": line, "column": column, "detail": detail}


def _convert(value: str, col_type: str):
    if col_type == "int":
        if not re.fullmatch(r"-?[0-9]+", value):
            raise ValueError("not a whole number")
        return int(value)
    if col_type == "float":
        if not re.fullmatch(r"-?[0-9]+(\.[0-9]+)?", value):
            raise ValueError("not a number")
        return float(value)
    if col_type == "date":
        if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("not a date written YYYY-MM-DD")
        try:
            return date.fromisoformat(value)
        except ValueError:
            raise ValueError("not a real date") from None
    return value


def check(text: str, spec: dict) -> list[dict]:
    """Returns the findings, in file order. An empty list means the file is clean."""
    spec = load_spec(spec)
    cols: dict = spec["columns"]
    reader = csv.reader(io.StringIO(text.lstrip("\ufeff"), newline=""))
    try:
        header = next(reader)
    except StopIteration:
        raise SpecError("the file is empty: it has no header line") from None
    header = [h.strip() for h in header]
    if all(h == "" for h in header):
        raise SpecError("the first line is blank: the header must be the first line")
    findings: list[dict] = []
    for name in cols:
        if name not in header:
            findings.append(_finding("missing-column", 1, name, f'the file has no "{name}" column'))
    for name in header:
        if name not in cols:
            findings.append(_finding("unexpected-column", 1, name, f'"{name}" is not in the spec'))
    index = {name: i for i, name in enumerate(header)}
    seen: dict[str, dict[str, int]] = {n: {} for n, c in cols.items() if c.get("unique")}
    while True:
        line = reader.line_num + 1  # where this record starts, even when a quoted field runs over several lines
        try:
            row = next(reader)
        except StopIteration:
            break
        if row == [] or all(c.strip() == "" for c in row):
            continue
        if len(row) != len(header):
            findings.append(_finding("ragged-row", line, "", f"{len(row)} fields where the header has {len(header)}"))
            continue
        for name, col in cols.items():
            if name not in index:
                continue
            value = row[index[name]].strip()
            if value == "":
                if col.get("required", True):
                    findings.append(_finding("empty-required", line, name, "a required value is empty"))
                continue
            try:
                converted = _convert(value, col["type"])
            except ValueError as e:
                findings.append(_finding("bad-type", line, name, f'"{value}" is {e}'))
                continue
            if col["type"] == "enum" and value not in col["values"]:
                findings.append(_finding("bad-enum", line, name, f'"{value}" is not one of {", ".join(col["values"])}'))
            if col["type"] in ("int", "float", "date"):
                lo, hi = col.get("min"), col.get("max")
                if col["type"] == "date":
                    lo = date.fromisoformat(lo) if lo else None
                    hi = date.fromisoformat(hi) if hi else None
                if lo is not None and converted < lo:
                    findings.append(_finding("out-of-range", line, name, f"{value} is under the minimum {col['min']}"))
                if hi is not None and converted > hi:
                    findings.append(_finding("out-of-range", line, name, f"{value} is over the maximum {col['max']}"))
            if "pattern" in col and not re.fullmatch(col["pattern"], value):
                findings.append(_finding("pattern-mismatch", line, name, f'"{value}" does not match {col["pattern"]}'))
            if name in seen:
                if value in seen[name]:
                    findings.append(_finding("duplicate", line, name, f'"{value}" already appears on line {seen[name][value]}'))
                else:
                    seen[name][value] = line
    return findings


def format_text(findings: list[dict], rows_note: str = "") -> str:
    if not findings:
        return f"no findings{rows_note}\n"
    out = [f"{f['kind']:<17} line {f['line']:<4} {f['column'] or '-':<12} {f['detail']}" for f in findings]
    out.append(f"{len(findings)} findings{rows_note}")
    return "\n".join(out) + "\n"


def count_rows(text: str) -> int:
    """Rows under the header, not counting blank lines."""
    rows = list(csv.reader(io.StringIO(text.lstrip("\ufeff"), newline="")))
    return sum(1 for r in rows[1:] if r != [] and not all(c.strip() == "" for c in r))
