"""python -m demo            sends both errors when SENTRY_DSN is set, else sends nothing."""
import sentry_sdk

from demo.app import handled_error, unhandled_error
from demo.sentry_setup import init_sentry

if init_sentry():
    print("Sentry is on: sending a handled and an unhandled ZeroDivisionError.")
else:
    print("SENTRY_DSN is not set: nothing will be sent.")

handled_error()
print("The handled error was caught; the program carried on.")
sentry_sdk.flush()
unhandled_error()
