import re
import unittest
from pathlib import Path

from ops import logparse
from ops.demo import demo_text
from ops.render_docs import banner_svg, console_svg

ROOT = Path(__file__).resolve().parent.parent
README = (ROOT / "README.md").read_text(encoding="utf-8").replace("\r\n", "\n")
TECH = (ROOT / "TECHNICAL.md").read_text(encoding="utf-8").replace("\r\n", "\n")


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8").replace("\r\n", "\n")


def real_test_count() -> int:
    suite = unittest.defaultTestLoader.discover(str(ROOT / "tests"), top_level_dir=str(ROOT))

    def count(s) -> int:
        return sum(count(x) if isinstance(x, unittest.TestSuite) else 1 for x in s)

    return count(suite)


class Docs(unittest.TestCase):
    def test_readme_links_exist(self):
        for m in re.finditer(r"\]\((?!https?:|#)([^)#\s]+)", README):
            self.assertTrue((ROOT / m.group(1)).exists(), m.group(1))

    def test_readme_links_its_pictures_and_guide(self):
        for f in ("docs/banner.svg", "docs/console.svg", "TECHNICAL.md"):
            self.assertIn(f"({f})", README)

    def test_technical_links_back(self):
        self.assertIn("[← Back to overview](README.md)", TECH)

    def test_the_pictures_are_what_render_docs_writes(self):
        self.assertEqual(read("docs/console.svg"), console_svg(demo_text()))
        self.assertEqual(read("docs/banner.svg"), banner_svg())

    def test_the_console_picture_shows_every_demo_line(self):
        svg = read("docs/console.svg")
        from html import escape

        for line in demo_text().splitlines():
            self.assertIn(f">{escape(line, quote=False)}</text>", svg, line)

    def test_the_test_count_in_the_docs_is_the_real_number(self):
        n = real_test_count()
        for text in (README, TECH):
            for m in re.finditer(r"(\d+) tests", text):
                self.assertEqual(int(m.group(1)), n, m.group(0))
        self.assertEqual(int(re.search(r"(\d+) tests, including", README).group(1)), n)

    def test_the_finding_lines_quoted_in_the_readme_are_printed_by_the_demo(self):
        block = re.search(r"```text\n(.*?)\n```", README, re.S).group(1)
        for line in block.splitlines():
            self.assertIn(line, demo_text(), line)

    def test_the_limits_in_the_docs_are_the_limits_in_the_code(self):
        self.assertIn("5% or more", README)
        self.assertIn("over 1000 ms", README)
        self.assertIn("at least 10 requests", README)
        self.assertEqual((logparse.ERROR_RATE_LIMIT, logparse.SLOW_P95_MS, logparse.MIN_REQUESTS), (0.05, 1000, 10))
        for name, value in (("ERROR_RATE_LIMIT", "0.05"), ("SLOW_P95_MS", "1000"), ("MIN_REQUESTS", "10")):
            self.assertRegex(TECH, rf"\| `{name}` \| {value} \|")

    def test_the_nine_finding_kinds_in_the_docs_are_the_ones_the_code_produces(self):
        code = read("ops/datacheck.py")
        kinds = re.search(r"Findings, in file order: (.*?)\.", TECH).group(1)
        names = re.findall(r"`([a-z-]+)`", kinds)
        self.assertEqual(len(names), 9)
        for name in names:
            self.assertIn(f'"{name}"', code, name)

    def test_the_readme_example_spec_is_a_valid_spec(self):
        import json

        from ops.datacheck import load_spec

        block = re.search(r"```json\n(.*?)\n```", README, re.S).group(1)
        self.assertEqual(len(load_spec(json.loads(block))["columns"]), 3)

    def test_the_exit_codes_table_matches_the_code(self):
        self.assertIn("| 0 | Nothing found |\n| 1 | At least one finding |\n| 2 | Bad input", TECH)

    def test_every_file_in_the_package_is_listed_in_the_guide(self):
        for folder in ("ops", "tests"):
            for f in (ROOT / folder).glob("*.py"):
                if f.name == "__init__.py" and folder == "tests":
                    continue
                self.assertIn(f"`{folder}/{f.name}`", TECH, f.name)
        self.assertIn("`make_examples.py`", TECH)

    def test_the_docs_say_seeded_never_planted(self):
        for text in (README, TECH, read("docs/console.svg"), read("examples/orders.csv")):
            self.assertNotRegex(text, r"(?i)planted")

    def test_no_python_dependency_file_exists(self):
        self.assertFalse((ROOT / "requirements.txt").exists())
