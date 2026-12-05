"""Behaviour tests for check-pins.py, run in CI where packaging and pytest are installed."""
import importlib.util
import pathlib
import unittest
from importlib import metadata

spec = importlib.util.spec_from_file_location("check_pins", pathlib.Path(__file__).with_name("check-pins.py"))
check_pins = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check_pins)


def pin(name):
    return f"{name}=={metadata.version(name)}"


class CheckPins(unittest.TestCase):
    def tree(self):
        """pytest with everything check-pins asks for, found one round at a time."""
        lines = [pin("pytest")]
        for _ in range(10):
            added = [p.removeprefix("add ") for p in check_pins.problems(lines) if p.startswith("add ")]
            if not added:
                return lines
            lines += added
        self.fail("the tree never completed")

    def test_a_complete_tree_passes(self):
        self.assertEqual(check_pins.problems(self.tree()), [])

    def test_a_missing_child_is_named(self):
        lines = [l for l in self.tree() if not l.startswith("pluggy==")]
        self.assertEqual(check_pins.problems(lines), [f"add pluggy=={metadata.version('pluggy')}"])

    def test_a_wrong_version_is_reported(self):
        lines = [l if not l.startswith("pluggy==") else "pluggy==0.0.1" for l in self.tree()]
        self.assertIn("pluggy", " ".join(check_pins.problems(lines)))

    def test_a_range_is_reported(self):
        lines = [l.replace("pluggy==", "pluggy>=") for l in self.tree()]
        self.assertIn("pluggy is not pinned with ==", check_pins.problems(lines))

    def test_a_library_that_is_not_installed_is_named(self):
        self.assertIn("no-such-library is not installed", check_pins.problems(["no-such-library==1.0"]))


if __name__ == "__main__":
    unittest.main()
