"""Writes the seeded example files in examples/. Run: python make_examples.py   (a test checks the files are exactly what this writes)."""
from __future__ import annotations

import random
from pathlib import Path

HERE = Path(__file__).resolve().parent / "examples"


def access_log() -> str:
    rng = random.Random(2026)
    lines: list[str] = []
    routes = [("GET", "/orders/{n}", 40), ("GET", "/products", 25), ("POST", "/orders", 12), ("GET", "/search", 14), ("POST", "/payments", 14), ("GET", "/health", 20)]
    pool = [r for r in routes for _ in range(r[2])]
    for i in range(240):
        method, path, _ = rng.choice(pool)
        minute, second = divmod(i * 3 % 3600, 60)
        stamp = f"2026-12-28T09:{minute:02d}:{second:02d}Z"
        path = path.replace("{n}", str(1000 + rng.randint(0, 80)))
        status, ms = 200, 40 + rng.randint(0, 90)
        if path == "/orders" and method == "POST":
            status = 201
        if path == "/payments" and i >= 120 and rng.random() < 0.55:  # seeded: payments start failing halfway through
            status, ms = 503, 300 + rng.randint(0, 200)
        if path == "/search":  # seeded: search is slow
            ms = 900 + rng.randint(0, 900)
        if path.startswith("/orders/") and rng.random() < 0.04:
            status = 404
        lines.append(f"{stamp} {method} {path} {status} {ms}ms {200 + rng.randint(0, 900)}B")
    lines.insert(37, "this line is not a request")  # seeded: three unreadable lines
    lines.insert(112, "2026-12-28T09:25:xx GET /orders/1 200 80ms 300B")
    lines.insert(190, "")  # a blank line is skipped, not counted as unreadable
    lines.insert(201, "2026-12-28T09:41:00Z GET /products 200 fast 300B")
    return "\n".join(lines) + "\n"


ORDERS = """order_id,customer,status,amount,placed_on,email
1001,Marlow Bakery,shipped,120.50,2026-12-01,orders@marlowbakery.example
1002,Pine Street Florist,open,89.00,2026-12-02,hello@pinestreet.example
1003,Harbour Cafe,shipped,245.75,2026-12-02,accounts@harbourcafe.example
1004,Willow Books,delivered,60.00,2026-12-03,shop@willowbooks.example
1005,Cedar Hardware,open,1310.20,2026-12-04,buy@cedarhardware.example
1006,Northgate Pharmacy,shipped,78.40,2026-12-04,orders@northgate.example
1003,Harbour Cafe,open,31.00,2026-12-05,accounts@harbourcafe.example
1008,,open,45.00,2026-12-05,front@unnamed.example
1009,Lakeview Garage,pending,150.00,2026-12-06,service@lakeview.example
1010,Birch Tailoring,shipped,-20.00,2026-12-06,birch@tailoring.example
1011,Stone Mill Bakery,open,95.10,2026-13-07,mill@stonemill.example
1012,Aspen Optical,delivered,210.00,2026-12-07,not-an-email
1013,Redwood Print,open,40.00,2026-12-08
1014,Maple Dental,open,twelve,2026-12-08,reception@mapledental.example
"""

SPEC = """{
  "name": "orders",
  "columns": {
    "order_id": { "type": "int", "unique": true, "min": 1000 },
    "customer": { "type": "str" },
    "status": { "type": "enum", "values": ["open", "shipped", "delivered"] },
    "amount": { "type": "float", "min": 0, "max": 100000 },
    "placed_on": { "type": "date", "min": "2026-01-01", "max": "2026-12-31" },
    "email": { "type": "str", "pattern": "[^@\\\\s]+@[^@\\\\s]+\\\\.[a-z]+" }
  }
}
"""

FILES = {"access.log": access_log(), "orders.csv": ORDERS, "orders.spec.json": SPEC}

if __name__ == "__main__":
    HERE.mkdir(exist_ok=True)
    for name, text in FILES.items():
        (HERE / name).write_text(text, encoding="utf-8", newline="\n")
        print("wrote", HERE / name)
