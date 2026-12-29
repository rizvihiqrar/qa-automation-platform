import unittest

from ops import logparse
from ops.logparse import analyse, normalise, parse_line, percentile

OK = "2026-12-28T09:00:00Z GET /orders/1042 200 87ms 512B"


def lines(route: str, n: int, status: int = 200, ms: int = 50) -> list[str]:
    return [f"2026-12-28T09:00:{i % 60:02d}Z GET {route} {status} {ms}ms 100B" for i in range(n)]


class Normalise(unittest.TestCase):
    def test_numbers_become_id(self):
        self.assertEqual(normalise("/orders/1042"), "/orders/{id}")

    def test_two_numbers(self):
        self.assertEqual(normalise("/users/7/orders/9"), "/users/{id}/orders/{id}")

    def test_query_string_is_dropped(self):
        self.assertEqual(normalise("/search?q=boiler&page=2"), "/search")

    def test_fragment_is_dropped(self):
        self.assertEqual(normalise("/docs#top"), "/docs")

    def test_words_with_digits_are_kept(self):
        self.assertEqual(normalise("/v2/orders"), "/v2/orders")

    def test_root_stays_root(self):
        self.assertEqual(normalise("/"), "/")

    def test_trailing_slash_is_kept(self):
        self.assertEqual(normalise("/orders/12/"), "/orders/{id}/")


class Percentile(unittest.TestCase):
    def test_nearest_rank_of_twenty(self):
        self.assertEqual(percentile(list(range(1, 21)), 0.95), 19)

    def test_single_value(self):
        self.assertEqual(percentile([7], 0.95), 7)

    def test_order_does_not_matter(self):
        self.assertEqual(percentile([5, 1, 9, 3], 0.5), 3)

    def test_p100_is_the_max(self):
        self.assertEqual(percentile([1, 2, 3], 1.0), 3)

    def test_no_values_is_an_error(self):
        with self.assertRaises(ValueError):
            percentile([], 0.95)

    def test_ten_values_p95_is_the_largest(self):
        self.assertEqual(percentile(list(range(10)), 0.95), 9)


class ParseLine(unittest.TestCase):
    def test_a_good_line(self):
        r = parse_line(OK)
        assert r is not None
        self.assertEqual((r.method, r.path, r.status, r.ms, r.size), ("GET", "/orders/1042", 200, 87, 512))

    def test_each_method(self):
        for m in ("GET", "POST", "PUT", "PATCH", "DELETE"):
            self.assertIsNotNone(parse_line(OK.replace("GET", m)), m)

    def test_head_and_options_are_requests_too(self):
        for m in ("HEAD", "OPTIONS"):
            self.assertIsNotNone(parse_line(OK.replace("GET", m)), m)

    def test_non_ascii_digits_are_not_a_status(self):
        self.assertIsNone(parse_line(OK.replace(" 200 ", " \u0662\u0660\u0660 ")))

    def test_unknown_method_is_rejected(self):
        self.assertIsNone(parse_line(OK.replace("GET", "TRACE")))

    def test_status_must_be_a_real_class(self):
        self.assertIsNone(parse_line(OK.replace(" 200 ", " 700 ")))
        self.assertIsNone(parse_line(OK.replace(" 200 ", " 20 ")))

    def test_time_must_be_complete(self):
        self.assertIsNone(parse_line(OK.replace("09:00:00Z", "09:00:xxZ")))

    def test_duration_must_be_a_number(self):
        self.assertIsNone(parse_line(OK.replace("87ms", "fastms")))

    def test_extra_text_is_rejected(self):
        self.assertIsNone(parse_line(OK + " extra"))

    def test_empty_is_rejected(self):
        self.assertIsNone(parse_line(""))


class Analyse(unittest.TestCase):
    def test_counts_and_classes(self):
        r = analyse([OK, OK.replace(" 200 ", " 404 "), OK.replace(" 200 ", " 503 ")])
        self.assertEqual((r.total, r.classes), (3, {"2xx": 1, "4xx": 1, "5xx": 1}))
        self.assertAlmostEqual(r.error_rate, 1 / 3)

    def test_an_empty_log_has_no_rate_and_no_findings(self):
        r = analyse([])
        self.assertEqual((r.total, r.error_rate, r.findings), (0, 0.0, []))

    def test_blank_lines_are_skipped_not_unreadable(self):
        r = analyse([OK, "", "   ", OK])
        self.assertEqual((r.total, r.malformed), (2, []))

    def test_unreadable_lines_keep_their_line_number(self):
        r = analyse([OK, "junk", OK, "more junk"])
        self.assertEqual([n for n, _ in r.malformed], [2, 4])

    def test_windows_line_endings_are_fine(self):
        self.assertEqual(analyse([OK + "\r\n"]).total, 1)

    def test_numbers_in_paths_group_into_one_route(self):
        r = analyse([OK, OK.replace("1042", "7")])
        self.assertEqual([(x.route, x.count) for x in r.routes], [("GET /orders/{id}", 2)])

    def test_method_is_part_of_the_route(self):
        r = analyse([OK, OK.replace("GET", "POST")])
        self.assertEqual(len(r.routes), 2)

    def test_routes_are_sorted_by_count_then_name(self):
        r = analyse(lines("/b", 3) + lines("/a", 3) + lines("/c", 5))
        self.assertEqual([x.route for x in r.routes], ["GET /c", "GET /a", "GET /b"])

    def test_p95_and_max_per_route(self):
        r = analyse([f"2026-12-28T09:00:00Z GET /x {200} {ms}ms 1B" for ms in range(1, 21)])
        self.assertEqual((r.routes[0].p95_ms, r.routes[0].max_ms), (19, 20))


class Findings(unittest.TestCase):
    def kinds(self, ls):
        return [(f["kind"], f["where"]) for f in analyse(ls).findings]

    def test_error_rate_exactly_at_the_limit_fails(self):
        ls = lines("/p", 19) + lines("/p", 1, status=500)  # 1 of 20 = 5%
        self.assertEqual(self.kinds(ls), [("high-error-route", "GET /p")])

    def test_just_under_the_error_limit_passes(self):
        ls = lines("/p", 40) + lines("/p", 1, status=500)  # 1 of 41 = 2.4%
        self.assertEqual(self.kinds(ls), [])

    def test_4xx_is_not_an_error_route(self):
        self.assertEqual(self.kinds(lines("/p", 20, status=404)), [])

    def test_a_route_with_too_few_requests_is_not_judged(self):
        self.assertEqual(self.kinds(lines("/p", 9, status=500)), [])
        self.assertEqual(self.kinds(lines("/p", 10, status=500)), [("high-error-route", "GET /p")])

    def test_p95_at_the_limit_is_not_slow(self):
        self.assertEqual(self.kinds(lines("/s", 20, ms=1000)), [])

    def test_p95_one_over_is_slow(self):
        f = analyse(lines("/s", 20, ms=1001)).findings
        self.assertEqual([(x["kind"], x["where"]) for x in f], [("slow-route", "GET /s")])
        self.assertIn("1001 ms", f[0]["detail"])

    def test_one_slow_request_in_twenty_five_does_not_make_the_route_slow(self):
        self.assertEqual(self.kinds(lines("/s", 24, ms=50) + lines("/s", 1, ms=5000)), [])

    def test_two_slow_in_twenty_make_p95_slow(self):
        self.assertEqual(self.kinds(lines("/s", 18, ms=50) + lines("/s", 2, ms=5000)), [("slow-route", "GET /s")])

    def test_unreadable_lines_are_a_finding_with_the_first_line_number(self):
        f = analyse([OK, "junk"]).findings
        self.assertEqual((f[0]["kind"], f[0]["where"]), ("malformed-lines", "line 2"))

    def test_findings_come_in_a_fixed_order(self):
        ls = ["junk"] + lines("/a", 10, status=500) + lines("/b", 10, ms=2000)
        self.assertEqual([k for k, _ in self.kinds(ls)], ["malformed-lines", "high-error-route", "slow-route"])

    def test_one_route_can_have_both_problems(self):
        self.assertEqual([k for k, _ in self.kinds(lines("/x", 10, status=503, ms=3000))], ["high-error-route", "slow-route"])

    def test_the_limits_are_the_documented_numbers(self):
        self.assertEqual((logparse.ERROR_RATE_LIMIT, logparse.SLOW_P95_MS, logparse.MIN_REQUESTS), (0.05, 1000, 10))


class Output(unittest.TestCase):
    def test_dict_has_the_top_routes_only(self):
        r = analyse(lines("/a", 3) + lines("/b", 2) + lines("/c", 1))
        self.assertEqual([x["route"] for x in logparse.to_dict(r, top=2)["top_routes"]], ["GET /a", "GET /b"])

    def test_text_says_no_findings_when_clean(self):
        self.assertIn("no findings", logparse.format_text(analyse([OK])))

    def test_text_lists_a_finding(self):
        self.assertIn("FINDING slow-route  GET /s", logparse.format_text(analyse(lines("/s", 20, ms=2000))))

    def test_text_has_a_header_row(self):
        self.assertIn("Route", logparse.format_text(analyse([OK])))
