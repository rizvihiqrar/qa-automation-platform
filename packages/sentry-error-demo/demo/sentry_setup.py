"""Starts Sentry. The address (DSN) comes only from the SENTRY_DSN environment variable."""
import os
import re

import sentry_sdk

RELEASE = "test-app@0.1.0"
ENVIRONMENT = "local-test"

# What a real event must not carry out of the machine: email addresses and credentials.
# The ending must start with a letter, so a release name like test-app@0.1.0 is left alone.
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[A-Za-z][\w-]*)+")
# A name that ends in token, password, secret or api key (access_token, "password") followed by = or :
# and a value, or Bearer or Basic followed by a credential-shaped value. Plain prose such as
# "invalid token provided" has no = or : after the word, so it is left alone.
_SECRET = re.compile(
    r"""(?ix)
    (?P<named>[\w-]*(?:token|password|passwd|secret|api[_-]?key)["']?\s*[=:]\s*["']?)[^\s"',;&]+
    | (?P<scheme>\b(?:bearer|basic)\s+)[A-Za-z0-9._~+/=-]{6,}
    """
)


def scrub_text(text):
    text = _EMAIL.sub("[email removed]", text)
    return _SECRET.sub(lambda m: (m.group("named") or m.group("scheme")) + "[removed]", text)


def scrub(value):
    """Return a copy of an event with every string cleaned, however deeply it is nested."""
    if isinstance(value, str):
        return scrub_text(value)
    if isinstance(value, dict):
        return {scrub(key): scrub(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return type(value)(scrub(item) for item in value)
    return value


def hide_paths(event):
    """Frames carry the full path of each file (C:\\Users\\<name>\\...); the project-relative filename stays."""
    for exception in event.get("exception", {}).get("values", []):
        for frame in exception.get("stacktrace", {}).get("frames", []):
            frame.pop("abs_path", None)


def before_send(event, hint):
    event = scrub(event)
    hide_paths(event)
    event.pop("server_name", None)  # the computer's name says who ran it
    return event


def init_sentry(transport=None):
    """Turn Sentry on when SENTRY_DSN is set. Returns True when it is on, False when not.

    With no DSN nothing is started, so nothing can be sent. `transport` lets a test
    catch events instead of sending them.
    """
    dsn = os.environ.get("SENTRY_DSN", "").strip()
    if not dsn:
        return False
    sentry_sdk.init(
        dsn=dsn,
        release=RELEASE,
        environment=ENVIRONMENT,
        before_send=before_send,
        transport=transport,
    )
    return True
