"""Reads a web access log and says what it shows: status classes, busiest routes, slow routes, error routes.

Line format (made-up service, one request per line):
    2026-12-28T09:15:02Z GET /orders/1042 200 87ms 512B
"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field

LINE = re.compile(r"^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z) (GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) (\S+) ([1-5][0-9][0-9]) ([0-9]+)ms ([0-9]+)B$")
ERROR_RATE_LIMIT = 0.05  # a route fails when this share (or more) of its requests are 5xx
SLOW_P95_MS = 1000  # a route is slow when its p95 is over this
MIN_REQUESTS = 10  # a route needs this many requests before it can be judged


@dataclass
class Request:
    time: str
    method: str
    path: str
    status: int
    ms: int
    size: int


@dataclass
class Route:
    route: str
    count: int
    errors: int
    p95_ms: int
    max_ms: int

    @property
    def error_rate(self) -> float:
        return self.errors / self.count


@dataclass
class Report:
    total: int = 0
    malformed: list[tuple[int, str]] = field(default_factory=list)
    classes: dict[str, int] = field(default_factory=dict)
    error_rate: float = 0.0
    routes: list[Route] = field(default_factory=list)
    findings: list[dict[str, str]] = field(default_factory=list)


def normalise(path: str) -> str:
    """Drops the query string and turns every number in the path into {id}, so /orders/1 and /orders/2 are one route."""
    path = path.split("?", 1)[0].split("#", 1)[0]
    parts = [("{id}" if re.fullmatch(r"[0-9]+", p) else p) for p in path.split("/")]
    out = "/".join(parts)
    return out if out != "" else "/"


def percentile(values: list[int], p: float) -> int:
    """Nearest-rank percentile: the smallest value that at least p of the values are at or under."""
    if not values:
        raise ValueError("no values")
    ordered = sorted(values)
    return ordered[max(0, math.ceil(p * len(ordered)) - 1)]


def parse_line(text: str) -> Request | None:
    m = LINE.match(text)
    if not m:
        return None
    return Request(m.group(1), m.group(2), m.group(3), int(m.group(4)), int(m.group(5)), int(m.group(6)))


def analyse(lines: list[str]) -> Report:
    report = Report()
    per_route: dict[str, list[Request]] = defaultdict(list)
    classes: Counter[str] = Counter()
    for number, raw in enumerate(lines, start=1):
        text = raw.rstrip("\r\n")
        if text.strip() == "":
            continue
        req = parse_line(text)
        if req is None:
            report.malformed.append((number, text))
            continue
        report.total += 1
        classes[f"{req.status // 100}xx"] += 1
        per_route[f"{req.method} {normalise(req.path)}"].append(req)
    report.classes = {k: classes[k] for k in sorted(classes)}
    report.error_rate = (classes["5xx"] / report.total) if report.total else 0.0
    for name, reqs in per_route.items():
        ms = [r.ms for r in reqs]
        report.routes.append(Route(name, len(reqs), sum(1 for r in reqs if r.status >= 500), percentile(ms, 0.95), max(ms)))
    report.routes.sort(key=lambda r: (-r.count, r.route))
    if report.malformed:
        first = report.malformed[0][0]
        report.findings.append({"kind": "malformed-lines", "where": f"line {first}", "detail": f"{len(report.malformed)} lines are not requests (first at line {first})"})
    for r in report.routes:
        if r.count < MIN_REQUESTS:
            continue
        if r.error_rate >= ERROR_RATE_LIMIT:
            report.findings.append({"kind": "high-error-route", "where": r.route, "detail": f"{r.errors} of {r.count} requests failed with 5xx ({r.error_rate:.0%}, limit {ERROR_RATE_LIMIT:.0%})"})
        if r.p95_ms > SLOW_P95_MS:
            report.findings.append({"kind": "slow-route", "where": r.route, "detail": f"p95 is {r.p95_ms} ms (limit {SLOW_P95_MS} ms)"})
    return report


def to_dict(report: Report, top: int = 5) -> dict:
    return {
        "total": report.total,
        "malformed": [{"line": n, "text": t} for n, t in report.malformed],
        "classes": report.classes,
        "error_rate": round(report.error_rate, 4),
        "top_routes": [{"route": r.route, "count": r.count, "errors": r.errors, "p95_ms": r.p95_ms, "max_ms": r.max_ms} for r in report.routes[:top]],
        "findings": report.findings,
    }


def format_text(report: Report, top: int = 5) -> str:
    out = [f"{report.total} requests, {len(report.malformed)} unreadable lines, 5xx rate {report.error_rate:.1%}"]
    out.append("status classes: " + ", ".join(f"{k} {v}" for k, v in report.classes.items()))
    out.append("")
    out.append(f"{'Route':<28} {'Count':>6} {'5xx':>5} {'p95 ms':>7} {'max ms':>7}")
    for r in report.routes[:top]:
        out.append(f"{r.route:<28} {r.count:>6} {r.errors:>5} {r.p95_ms:>7} {r.max_ms:>7}")
    out.append("")
    if report.findings:
        out.extend(f"FINDING {f['kind']}  {f['where']}: {f['detail']}" for f in report.findings)
    else:
        out.append("no findings")
    return "\n".join(out) + "\n"
