"""Writes docs/console.svg and docs/banner.svg from the real demo output. Run: python -m ops.render_docs"""
from __future__ import annotations

from html import escape
from pathlib import Path

from .demo import ROOT, demo_text

NAME = "python-ops-toolkit"
TAGLINE = "Three small tools: read the log, check the data, build the report."
ALT = "Console output of the three tools on the seeded example files: 3 findings in the access log, 8 in the orders file, and the report written."


def console_svg(text: str) -> str:
    lines = text.rstrip("\n").split("\n")
    width, height = 1026, 56 + len(lines) * 22
    rows = []
    for i, line in enumerate(lines):
        fill = "#f87171" if line.startswith(("FINDING", "exit code 1")) else "#94a3b8" if line.startswith("$") else "#38bdf8" if line.startswith("Route") else "#e2e8f0"
        rows.append(f'  <text x="24" y="{54 + i * 22}" xml:space="preserve" fill="{fill}">{escape(line, quote=False)}</text>')
    return "\n".join([
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" role="img" aria-labelledby="t">',
        f'  <title id="t">{escape(ALT)}</title>',
        f'  <rect width="{width}" height="{height}" rx="10" fill="#0f172a"/>',
        f'  <rect width="{width}" height="26" rx="10" fill="#1e293b"/>',
        "  <g font-family=\"Consolas, Menlo, 'DejaVu Sans Mono', monospace\" font-size=\"14\">",
        *rows,
        "  </g>",
        "</svg>",
        "",
    ])


def banner_svg() -> str:
    return "\n".join([
        '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="240" viewBox="0 0 1280 240" role="img" aria-labelledby="t d">',
        f"  <title id=\"t\">{NAME}</title>",
        f'  <desc id="d">{escape(TAGLINE)}</desc>',
        '  <rect width="1280" height="240" rx="12" fill="#0f172a"/>',
        '  <rect x="0" y="228" width="1280" height="12" fill="#2563eb"/>',
        '  <g fill="none" stroke="#38bdf8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">',
        '    <path d="M70 70h120M70 110h90M70 150h120"/>',
        '    <path d="M200 175l25-25 25 25" stroke="#f59e0b"/>',
        "  </g>",
        f'  <text x="290" y="112" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="60" font-weight="700" fill="#f8fafc">{NAME}</text>',
        f'  <text x="292" y="162" font-family="Segoe UI, Helvetica, Arial, sans-serif" font-size="28" fill="#cbd5e1">{escape(TAGLINE)}</text>',
        "</svg>",
        "",
    ])


if __name__ == "__main__":
    docs = ROOT / "docs"
    docs.mkdir(exist_ok=True)
    (docs / "console.svg").write_text(console_svg(demo_text()), encoding="utf-8", newline="\n")
    (docs / "banner.svg").write_text(banner_svg(), encoding="utf-8", newline="\n")
    print("wrote docs/console.svg and docs/banner.svg")
