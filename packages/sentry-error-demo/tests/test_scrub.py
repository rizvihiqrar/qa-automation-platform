import json
import re
from pathlib import Path

import pytest

from demo.app import handled_error
from demo.sentry_setup import before_send, scrub_text
from tests.conftest import FAKE_DSN


@pytest.mark.parametrize("text, gone", [
    ("sent to ada@example.com today", "ada@example.com"),
    ("header Bearer abc123", "abc123"),
    ("token=s3cr3t", "s3cr3t"),
    ("password: hunter2", "hunter2"),
    ("api_key=KEY-99", "KEY-99"),
    ("access_token=ghp_abc123", "ghp_abc123"),
    ('{"password": "hunter2"}', "hunter2"),
    ('{"refresh_token": "r3fresh"}', "r3fresh"),
    ("Authorization: Basic dXNlcjpwYXNz", "dXNlcjpwYXNz"),
])
def test_scrub_removes_the_secret(text, gone):
    assert gone not in scrub_text(text)


@pytest.mark.parametrize("text", [
    "test-app@0.1.0",
    "ZeroDivisionError: division by zero",
    "local-test",
    "invalid token provided",
    "Token expired for session",
    "the password field is empty",
])
def test_scrub_leaves_ordinary_text_alone(text):
    assert scrub_text(text) == text


def test_scrub_reaches_nested_values():
    event = {"extra": {"list": [{"deep": "mail ada@example.com"}]}}
    assert "ada@example.com" not in json.dumps(before_send(event, {}))


def test_scrub_reaches_tuples_and_dictionary_keys():
    event = {"extra": {"pair": ("Bearer abc12345", "ok"), "ada@example.com": 1}}
    text = json.dumps(before_send(event, {}))
    assert "abc12345" not in text and "ada@example.com" not in text


def test_before_send_drops_the_computer_name():
    assert "server_name" not in before_send({"server_name": "IQRAR-PC"}, {})


def test_a_sent_event_has_no_path_from_this_computer(sentry):
    handled_error()
    frames = sentry.events[0]["exception"]["values"][0]["stacktrace"]["frames"]
    assert all("abs_path" not in frame for frame in frames)
    assert str(Path.home()) not in json.dumps(sentry.events[0])


def test_a_sent_event_has_no_email_or_token(sentry):
    handled_error()  # the app attaches ada@example.com and a Bearer token on purpose
    text = json.dumps(sentry.events[0])
    assert "ada@example.com" not in text
    assert "abc123" not in text
    assert "server_name" not in sentry.events[0]
    assert sentry.events[0]["extra"]["customer"] == "[email removed]"


# A real Sentry address looks like https://<key>@o<number>.ingest.<region>.sentry.io/<number>.
# Only the made-up one that ends in .invalid may appear in the files.
DSN_SHAPE = re.compile(r"https?://[0-9a-f]{16,}@[\w.-]+/\d+|https?://\w+@[\w.-]*sentry\.io/\d+")


def scanned_files():
    """Every text file in the package (a .env or .yml too), and the CI workflow."""
    root = Path(__file__).resolve().parent.parent
    skip = {".venv", "reports", "__pycache__", ".pytest_cache"}
    files = [p for p in root.rglob("*") if p.is_file() and not skip & set(p.relative_to(root).parts)]
    return files + [root.parent.parent / ".github" / "workflows" / "ci.yml"]


def test_no_real_looking_dsn_in_any_file():
    leaks = []
    for path in scanned_files():
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue  # a picture or other binary file
        if DSN_SHAPE.search(text):
            leaks.append(path.name)
    assert leaks == []


def test_the_scan_would_catch_a_real_shaped_address():
    real_shaped = "https://" + "0123456789abcdef" * 2 + "@o123.ingest.us." + "sentry.io/456"  # built here so no file holds it
    assert DSN_SHAPE.search(real_shaped)
    assert not DSN_SHAPE.search(FAKE_DSN)
