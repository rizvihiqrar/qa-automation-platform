import sys

import pytest

from demo.app import handled_error, unhandled_error


def only_event(sentry):
    assert len(sentry.events) == 1
    return sentry.events[0]


def test_handled_error_is_reported_and_the_program_carries_on(sentry):
    assert handled_error() is None
    event = only_event(sentry)
    exception = event["exception"]["values"][0]
    assert exception["type"] == "ZeroDivisionError"
    assert exception["mechanism"]["handled"] is True


def test_unhandled_error_is_reported_as_unhandled(sentry, capsys):
    with pytest.raises(ZeroDivisionError):
        try:
            unhandled_error()
        except ZeroDivisionError:
            sys.excepthook(*sys.exc_info())  # what Python does when nothing catches it
            raise
    event = only_event(sentry)
    exception = event["exception"]["values"][0]
    assert exception["type"] == "ZeroDivisionError"
    assert exception["mechanism"]["handled"] is False


def test_event_carries_release_and_environment(sentry):
    handled_error()
    event = only_event(sentry)
    assert event["release"] == "test-app@0.1.0"
    assert event["environment"] == "local-test"


def test_stack_points_at_the_line_that_divided(sentry):
    handled_error()
    frames = only_event(sentry)["exception"]["values"][0]["stacktrace"]["frames"]
    assert frames[-1]["function"] == "split_bill"
