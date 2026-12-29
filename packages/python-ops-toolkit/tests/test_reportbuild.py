import unittest

from ops import reportbuild

LOGS = {"total": 12, "malformed": [], "error_rate": 0.0833, "top_routes": [{"route": "GET /a", "count": 12, "errors": 1, "p95_ms": 90, "max_ms": 99}], "findings": []}
DATA = {"name": "orders", "rows": 5, "findings": []}
LOG_F = {"kind": "slow-route", "where": "GET /s", "detail": "p95 is 2000 ms"}
DATA_F = {"kind": "duplicate", "line": 4, "column": "order_id", "detail": '"1" already appears on line 2'}


def with_findings():
    return dict(LOGS, findings=[LOG_F]), dict(DATA, findings=[DATA_F])


class Markdown(unittest.TestCase):
    def test_clean_input_says_all_clear(self):
        self.assertIn("**Status: ALL CLEAR** (0 log findings, 0 data findings)", reportbuild.build_markdown("T", LOGS, DATA))

    def test_findings_say_needs_attention_with_counts(self):
        md = reportbuild.build_markdown("T", *with_findings())
        self.assertIn("**Status: NEEDS ATTENTION** (1 log findings, 1 data findings)", md)

    def test_title_is_the_first_heading(self):
        self.assertTrue(reportbuild.build_markdown("Daily report", LOGS, DATA).startswith("# Daily report\n"))

    def test_findings_land_in_tables(self):
        md = reportbuild.build_markdown("T", *with_findings())
        self.assertIn("| slow-route | GET /s | p95 is 2000 ms |", md)
        self.assertIn("| duplicate | 4 | order_id |", md)

    def test_a_pipe_in_a_cell_is_escaped(self):
        logs = dict(LOGS, findings=[dict(LOG_F, detail="a | b")])
        self.assertIn("a \\| b", reportbuild.build_markdown("T", logs, DATA))

    def test_none_when_there_are_no_findings(self):
        md = reportbuild.build_markdown("T", LOGS, DATA)
        self.assertEqual(md.count("None."), 2)

    def test_same_input_same_text(self):
        self.assertEqual(reportbuild.build_markdown("T", *with_findings()), reportbuild.build_markdown("T", *with_findings()))

    def test_the_route_table_has_the_numbers(self):
        self.assertIn("| GET /a | 12 | 1 | 90 | 99 |", reportbuild.build_markdown("T", LOGS, DATA))

    def test_row_count_is_stated(self):
        self.assertIn("5 rows checked.", reportbuild.build_markdown("T", LOGS, DATA))

    def test_a_data_finding_with_no_column_shows_a_dash(self):
        data = dict(DATA, findings=[dict(DATA_F, column="")])
        self.assertIn("| duplicate | 4 | - |", reportbuild.build_markdown("T", LOGS, data))


class Html(unittest.TestCase):
    def test_is_a_complete_page_with_language_and_title(self):
        h = reportbuild.build_html("Daily report", LOGS, DATA)
        self.assertTrue(h.startswith("<!DOCTYPE html>"))
        self.assertIn('<html lang="en">', h)
        self.assertIn("<title>Daily report</title>", h)

    def test_text_that_looks_like_html_is_escaped(self):
        logs = dict(LOGS, findings=[dict(LOG_F, detail="<script>alert(1)</script>")])
        h = reportbuild.build_html("A & B <i>", logs, DATA)
        self.assertNotIn("<script>alert", h)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", h)
        self.assertIn("A &amp; B &lt;i&gt;", h)

    def test_status_is_a_status_region_with_words_not_colour(self):
        self.assertIn('role="status">Status: Needs attention', reportbuild.build_html("T", *with_findings()))

    def test_tables_have_captions_and_column_headers(self):
        h = reportbuild.build_html("T", *with_findings())
        self.assertIn("<caption>Busiest routes</caption>", h)
        self.assertIn('<th scope="col">Route</th>', h)

    def test_clean_page_says_none_twice(self):
        self.assertEqual(reportbuild.build_html("T", LOGS, DATA).count("<p>None.</p>"), 2)

    def test_one_main_landmark_and_one_h1(self):
        h = reportbuild.build_html("T", LOGS, DATA)
        self.assertEqual((h.count("<main>"), h.count("<h1>")), (1, 1))

    def test_a_viewport_meta_tag_is_there_for_phones(self):
        self.assertIn('name="viewport"', reportbuild.build_html("T", LOGS, DATA))

    def test_same_input_same_text(self):
        self.assertEqual(reportbuild.build_html("T", *with_findings()), reportbuild.build_html("T", *with_findings()))
