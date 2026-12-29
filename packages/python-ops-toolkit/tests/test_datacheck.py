import unittest

from ops import datacheck
from ops.datacheck import SpecError, check, count_rows, load_spec

SPEC = {
    "name": "t",
    "columns": {
        "id": {"type": "int", "unique": True, "min": 1},
        "name": {"type": "str"},
        "state": {"type": "enum", "values": ["open", "closed"]},
        "price": {"type": "float", "min": 0, "max": 100},
        "day": {"type": "date", "min": "2026-01-01", "max": "2026-12-31"},
        "code": {"type": "str", "pattern": "[A-Z]{2}\\d{3}", "required": False},
    },
}
HEAD = "id,name,state,price,day,code\n"
GOOD = "1,Ann,open,10.50,2026-06-01,AB123\n"


def kinds(body: str, spec=SPEC, head: str = HEAD):
    return [(f["kind"], f["line"], f["column"]) for f in check(head + body, spec)]


class Clean(unittest.TestCase):
    def test_a_good_row_has_no_findings(self):
        self.assertEqual(check(HEAD + GOOD, SPEC), [])

    def test_header_only_is_clean(self):
        self.assertEqual(check(HEAD, SPEC), [])

    def test_blank_lines_are_skipped(self):
        self.assertEqual(kinds("\n" + GOOD + "\n,,,,,\n"), [])

    def test_a_byte_order_mark_is_ignored(self):
        self.assertEqual(check("\ufeff" + HEAD + GOOD, SPEC), [])

    def test_optional_empty_value_is_fine(self):
        self.assertEqual(kinds("2,Bo,closed,5,2026-02-02,\n"), [])

    def test_quoted_commas_and_newlines_are_one_field(self):
        self.assertEqual(kinds('3,"Cy, Jr",open,1,2026-03-03,AB123\n4,"two\nlines",open,1,2026-03-03,AB123\n'), [])

    def test_line_numbers_follow_the_file_after_a_multiline_field(self):
        self.assertEqual(kinds('4,"two\nlines",open,1,2026-03-03,AB123\n5,Dee,open,x,2026-03-03,AB123\n'), [("bad-type", 4, "price")])


class Columns(unittest.TestCase):
    def test_missing_column(self):
        self.assertEqual([(f["kind"], f["column"]) for f in check("id,name\n1,Ann\n", {"columns": {"id": {"type": "int"}, "name": {"type": "str"}, "zip": {"type": "str"}}})], [("missing-column", "zip")])

    def test_unexpected_column(self):
        f = check("id,extra\n1,x\n", {"columns": {"id": {"type": "int"}}})
        self.assertEqual([(x["kind"], x["column"]) for x in f], [("unexpected-column", "extra")])

    def test_column_order_does_not_matter(self):
        self.assertEqual(check("name,id\nAnn,1\n", {"columns": {"id": {"type": "int"}, "name": {"type": "str"}}}), [])

    def test_header_spaces_are_trimmed(self):
        self.assertEqual(check("id , name\n1,Ann\n", {"columns": {"id": {"type": "int"}, "name": {"type": "str"}}}), [])

    def test_a_missing_column_is_not_also_reported_as_empty_in_every_row(self):
        f = check("id\n1\n2\n", {"columns": {"id": {"type": "int"}, "zip": {"type": "str"}}})
        self.assertEqual([x["kind"] for x in f], ["missing-column"])


class Types(unittest.TestCase):
    def test_int_rejects_a_decimal(self):
        self.assertEqual(kinds("1.5,Ann,open,1,2026-01-01,\n"), [("bad-type", 2, "id")])

    def test_int_accepts_a_negative_only_if_min_allows(self):
        self.assertEqual(kinds("-1,Ann,open,1,2026-01-01,\n"), [("out-of-range", 2, "id")])

    def test_float_rejects_words(self):
        self.assertEqual(kinds("1,Ann,open,twelve,2026-01-01,\n"), [("bad-type", 2, "price")])

    def test_float_rejects_a_thousands_comma_form(self):
        self.assertEqual(kinds('1,Ann,open,"1,000.00",2026-01-01,\n'), [("bad-type", 2, "price"), ])

    def test_float_accepts_a_whole_number(self):
        self.assertEqual(kinds("1,Ann,open,7,2026-01-01,\n"), [])

    def test_date_must_be_iso(self):
        self.assertEqual(kinds("1,Ann,open,1,01/02/2026,\n"), [("bad-type", 2, "day")])

    def test_date_must_be_real(self):
        f = check(HEAD + "1,Ann,open,1,2026-02-30,\n", SPEC)
        self.assertEqual((f[0]["kind"], f[0]["detail"]), ("bad-type", '"2026-02-30" is not a real date'))

    def test_a_leap_day_is_real_in_a_leap_year_only(self):
        self.assertEqual(kinds("1,Ann,open,1,2028-02-29,\n"), [("out-of-range", 2, "day")])
        self.assertEqual(kinds("1,Ann,open,1,2026-02-29,\n"), [("bad-type", 2, "day")])

    def test_enum_value_must_match_exactly(self):
        self.assertEqual(kinds("1,Ann,Open,1,2026-01-01,\n"), [("bad-enum", 2, "state")])


class Ranges(unittest.TestCase):
    def test_at_the_minimum_and_maximum_is_fine(self):
        self.assertEqual(kinds("1,Ann,open,0,2026-01-01,\n2,Bo,open,100,2026-12-31,\n"), [])

    def test_just_outside_is_not(self):
        self.assertEqual(kinds("1,Ann,open,-0.01,2026-01-01,\n2,Bo,open,100.01,2026-12-31,\n"), [("out-of-range", 2, "price"), ("out-of-range", 3, "price")])

    def test_date_outside_range(self):
        self.assertEqual(kinds("1,Ann,open,1,2025-12-31,\n2,Bo,open,1,2027-01-01,\n"), [("out-of-range", 2, "day"), ("out-of-range", 3, "day")])


class Rows(unittest.TestCase):
    def test_required_empty(self):
        self.assertEqual(kinds("1,,open,1,2026-01-01,\n"), [("empty-required", 2, "name")])

    def test_spaces_only_counts_as_empty(self):
        self.assertEqual(kinds("1,   ,open,1,2026-01-01,\n"), [("empty-required", 2, "name")])

    def test_ragged_row_is_reported_once_and_not_read_further(self):
        self.assertEqual(kinds("1,Ann,open\n"), [("ragged-row", 2, "")])

    def test_too_many_fields(self):
        self.assertEqual(kinds("1,Ann,open,1,2026-01-01,AB123,extra\n"), [("ragged-row", 2, "")])

    def test_duplicate_names_the_first_line(self):
        f = check(HEAD + GOOD + "2,Bo,open,1,2026-01-01,\n1,Cy,open,1,2026-01-01,\n", SPEC)
        self.assertEqual((f[0]["kind"], f[0]["line"]), ("duplicate", 4))
        self.assertIn("line 2", f[0]["detail"])

    def test_duplicates_are_only_checked_on_unique_columns(self):
        self.assertEqual(kinds("1,Ann,open,1,2026-01-01,\n2,Ann,open,1,2026-01-01,\n"), [])

    def test_an_empty_unique_value_is_not_a_duplicate(self):
        spec = {"columns": {"a": {"type": "str", "unique": True, "required": False}}}
        self.assertEqual(check("a\n\n\n,\n", spec), [])

    def test_pattern_must_match_the_whole_value(self):
        self.assertEqual(kinds("1,Ann,open,1,2026-01-01,AB1234\n"), [("pattern-mismatch", 2, "code")])

    def test_findings_are_in_file_order(self):
        f = check(HEAD + "1,,open,1,2026-01-01,\n2,Bo,bad,1,2026-01-01,\n", SPEC)
        self.assertEqual([x["line"] for x in f], [2, 3])

    def test_one_row_can_have_several_findings(self):
        self.assertEqual(len(kinds("0,,nope,-1,2026-13-01,zz\n")), 6)


class SpecLimits(unittest.TestCase):
    def bad(self, col, message):
        with self.assertRaisesRegex(SpecError, message):
            load_spec({"columns": {"a": col}})

    def test_int_min_must_be_a_number(self):
        self.bad({"type": "int", "min": "0"}, '"min" must be a number')

    def test_a_true_or_false_is_not_a_number(self):
        self.bad({"type": "float", "max": True}, '"max" must be a number')

    def test_date_min_must_be_iso(self):
        self.bad({"type": "date", "min": "01/01/2026"}, "YYYY-MM-DD")

    def test_date_min_must_be_a_real_date(self):
        self.bad({"type": "date", "max": "2026-02-30"}, "real date")

    def test_date_limit_must_be_text(self):
        self.bad({"type": "date", "min": 20260101}, "YYYY-MM-DD")

    def test_min_above_max(self):
        self.bad({"type": "int", "min": 5, "max": 4}, '"min" is above "max"')

    def test_min_equal_to_max_is_allowed(self):
        load_spec({"columns": {"a": {"type": "int", "min": 5, "max": 5}}})

    def test_min_on_a_text_column_is_rejected(self):
        self.bad({"type": "str", "min": 1}, "only applies to int, float and date")

    def test_required_must_be_a_real_boolean(self):
        self.bad({"type": "str", "required": "false"}, '"required" must be true or false')

    def test_unique_must_be_a_real_boolean(self):
        self.bad({"type": "str", "unique": 1}, '"unique" must be true or false')

    def test_enum_values_must_be_text(self):
        self.bad({"type": "enum", "values": [1, 2]}, "list of text values")


class LineNumbers(unittest.TestCase):
    SPEC = {"columns": {"id": {"type": "int", "unique": True}, "note": {"type": "str"}, "state": {"type": "enum", "values": ["ok"]}}}

    def test_a_finding_in_a_multi_line_record_is_at_the_line_it_starts_on(self):
        f = check('id,note,state\n1,"one\ntwo",bad\n', self.SPEC)
        self.assertEqual([(x["kind"], x["line"]) for x in f], [("bad-enum", 2)])

    def test_a_duplicate_names_the_line_the_first_record_started_on(self):
        f = check('id,note,state\n1,"a\nb\nc",ok\n1,x,ok\n', self.SPEC)
        self.assertEqual((f[0]["line"], "line 2" in f[0]["detail"]), (5, True))

    def test_the_record_after_a_multi_line_one_is_on_the_right_line(self):
        f = check('id,note,state\n1,"a\nb",ok\n2,x,bad\n', self.SPEC)
        self.assertEqual([x["line"] for x in f], [4])

    def test_a_blank_line_counts_as_a_line(self):
        f = check("id,note,state\n1,x,ok\n\n2,y,bad\n", self.SPEC)
        self.assertEqual([x["line"] for x in f], [4])


class HeaderAndDigits(unittest.TestCase):
    SPEC = {"columns": {"id": {"type": "int"}, "day": {"type": "date"}}}

    def test_a_blank_first_line_is_an_input_error_not_a_pile_of_findings(self):
        with self.assertRaisesRegex(SpecError, "first line is blank"):
            check("\nid,day\n1,2026-01-01\n", self.SPEC)

    def test_arabic_indic_digits_are_not_an_int(self):
        self.assertEqual([x["kind"] for x in check("id,day\n\u0661\u0662\u0663,2026-01-01\n", self.SPEC)], ["bad-type"])

    def test_non_ascii_digits_are_not_a_date(self):
        self.assertEqual([x["kind"] for x in check("id,day\n1,\u0662\u0660\u0662\u0666-01-01\n", self.SPEC)], ["bad-type"])


class Spec(unittest.TestCase):
    def test_empty_file_is_a_spec_error(self):
        with self.assertRaises(SpecError):
            check("", SPEC)

    def test_not_an_object(self):
        with self.assertRaises(SpecError):
            load_spec([1])

    def test_no_columns(self):
        with self.assertRaises(SpecError):
            load_spec({"columns": {}})

    def test_unknown_type(self):
        with self.assertRaisesRegex(SpecError, 'column "a" needs a "type"'):
            load_spec({"columns": {"a": {"type": "blob"}}})

    def test_enum_needs_values(self):
        with self.assertRaisesRegex(SpecError, "needs a non-empty"):
            load_spec({"columns": {"a": {"type": "enum"}}})

    def test_bad_pattern(self):
        with self.assertRaisesRegex(SpecError, "regular expression"):
            load_spec({"columns": {"a": {"type": "str", "pattern": "("}}})

    def test_count_rows_skips_blank_lines(self):
        self.assertEqual(count_rows(HEAD + GOOD + "\n,,,,,\n" + GOOD), 2)

    def test_format_text_says_no_findings(self):
        self.assertEqual(datacheck.format_text([], " in 3 rows"), "no findings in 3 rows\n")

    def test_format_text_counts_findings(self):
        self.assertTrue(datacheck.format_text(check(HEAD + "1,,open,1,2026-01-01,\n", SPEC)).endswith("1 findings\n"))
