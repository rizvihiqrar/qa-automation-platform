"""Builds one Markdown and one HTML report from the log analysis and the data check. No dates inside, so the same input gives the same file."""
from __future__ import annotations

import html


def _table(headers: list[str], rows: list[list[str]]) -> list[str]:
    out = ["| " + " | ".join(headers) + " |", "|" + "|".join("---" for _ in headers) + "|"]
    out.extend("| " + " | ".join(str(c).replace("|", "\\|") for c in r) + " |" for r in rows)
    return out


def build_markdown(title: str, logs: dict, data: dict) -> str:
    log_findings, data_findings = logs["findings"], data["findings"]
    status = "NEEDS ATTENTION" if (log_findings or data_findings) else "ALL CLEAR"
    out = [f"# {title}", "", f"**Status: {status}** ({len(log_findings)} log findings, {len(data_findings)} data findings)", ""]
    out += ["## Requests", "", f"{logs['total']} requests, {len(logs['malformed'])} unreadable lines, 5xx rate {logs['error_rate']:.1%}.", ""]
    out += _table(["Route", "Count", "5xx", "p95 ms", "Max ms"], [[r["route"], r["count"], r["errors"], r["p95_ms"], r["max_ms"]] for r in logs["top_routes"]])
    out += ["", "## Log findings", ""]
    out += _table(["Kind", "Where", "Detail"], [[f["kind"], f["where"], f["detail"]] for f in log_findings]) if log_findings else ["None."]
    out += ["", f"## Data check: {data['name']}", "", f"{data['rows']} rows checked.", ""]
    out += _table(["Kind", "Line", "Column", "Detail"], [[f["kind"], f["line"], f["column"] or "-", f["detail"]] for f in data_findings]) if data_findings else ["None."]
    return "\n".join(out) + "\n"


def build_html(title: str, logs: dict, data: dict) -> str:
    e = html.escape
    log_findings, data_findings = logs["findings"], data["findings"]
    status = "Needs attention" if (log_findings or data_findings) else "All clear"

    def table(headers: list[str], rows: list[list[object]], caption: str) -> str:
        head = "".join(f'<th scope="col">{e(h)}</th>' for h in headers)
        body = "".join("<tr>" + "".join(f"<td>{e(str(c))}</td>" for c in r) + "</tr>" for r in rows)
        return f"<table><caption>{e(caption)}</caption><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>"

    parts = [
        "<!DOCTYPE html>",
        '<html lang="en"><head><meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        f"<title>{e(title)}</title>",
        "<style>body{font-family:Roboto,Arial,sans-serif;max-width:60rem;margin:2rem auto;padding:0 1rem;line-height:1.5}table{border-collapse:collapse;width:100%;margin:1rem 0}caption{text-align:left;font-weight:700;padding:.25rem 0}th,td{border:1px solid #888;padding:.4rem .6rem;text-align:left}.status{font-weight:700}</style>",
        "</head><body><main>",
        f"<h1>{e(title)}</h1>",
        f'<p class="status" role="status">Status: {status} ({len(log_findings)} log findings, {len(data_findings)} data findings)</p>',
        "<h2>Requests</h2>",
        f"<p>{logs['total']} requests, {len(logs['malformed'])} unreadable lines, 5xx rate {logs['error_rate']:.1%}.</p>",
        table(["Route", "Count", "5xx", "p95 ms", "Max ms"], [[r["route"], r["count"], r["errors"], r["p95_ms"], r["max_ms"]] for r in logs["top_routes"]], "Busiest routes"),
        "<h2>Log findings</h2>",
        table(["Kind", "Where", "Detail"], [[f["kind"], f["where"], f["detail"]] for f in log_findings], "Log findings") if log_findings else "<p>None.</p>",
        f"<h2>Data check: {e(data['name'])}</h2>",
        f"<p>{data['rows']} rows checked.</p>",
        table(["Kind", "Line", "Column", "Detail"], [[f["kind"], f["line"], f["column"] or "-", f["detail"]] for f in data_findings], "Data findings") if data_findings else "<p>None.</p>",
        "</main></body></html>",
    ]
    return "\n".join(parts) + "\n"
