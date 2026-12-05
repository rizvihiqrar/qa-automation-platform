#!/usr/bin/env bash
# Audits a requirements file with the pinned pip-audit, installed in its own environment so
# neither set of pins constrains the other:  bash pip-audit.sh requirements.txt
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
env_dir="$(mktemp -d)"
python -m venv "$env_dir"
"$env_dir/bin/pip" install --quiet -r "$here/pip-audit/requirements.txt"
"$env_dir/bin/python" "$here/check-pins.py" "$here/pip-audit/requirements.txt"
"$env_dir/bin/pip-audit" -r "$1"
