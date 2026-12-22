import pytest
import sentry_sdk

from demo.app import handled_error
from demo.sentry_setup import init_sentry
from tests.conftest import FakeTransport


@pytest.mark.parametrize("value", [None, "", "   "])
def test_no_dsn_means_sentry_stays_off(monkeypatch, value):
    if value is None:
        monkeypatch.delenv("SENTRY_DSN", raising=False)
    else:
        monkeypatch.setenv("SENTRY_DSN", value)
    transport = FakeTransport()
    assert init_sentry(transport=transport) is False
    handled_error()  # still runs, reports nothing
    assert transport.events == []
    assert not sentry_sdk.get_client().is_active()
