import pytest
import sentry_sdk
from sentry_sdk.transport import Transport

from demo.sentry_setup import init_sentry

# A made-up address. The .invalid ending can never be a real server.
FAKE_DSN = "https://public@sentry.example.invalid/1"


class FakeTransport(Transport):
    """Keeps every event in a list instead of sending it."""

    def __init__(self, options=None):
        super().__init__(options)
        self.events = []

    def capture_envelope(self, envelope):
        for item in envelope.items:
            event = item.get_event()
            if event is not None:
                self.events.append(event)


@pytest.fixture
def sentry(monkeypatch):
    monkeypatch.setenv("SENTRY_DSN", FAKE_DSN)
    transport = FakeTransport()
    assert init_sentry(transport=transport)
    yield transport
    sentry_sdk.get_client().close()
    sentry_sdk.get_global_scope().set_client(None)
