"""A tiny app with the two kinds of error Sentry should tell apart."""
import sentry_sdk


def split_bill(total, people):
    return total / people  # ZeroDivisionError when nobody is at the table


def handled_error():
    """The app expects this one: it catches the error, reports it and carries on."""
    with sentry_sdk.new_scope() as scope:
        scope.set_extra("customer", "ada@example.com")
        scope.set_extra("login", "Bearer abc123")
        try:
            return split_bill(90, 0)
        except ZeroDivisionError as error:
            sentry_sdk.capture_exception(error)
            return None


def unhandled_error():
    """Nothing catches this one, so it ends the program and Sentry sees it on the way out."""
    return split_bill(90, 0)
