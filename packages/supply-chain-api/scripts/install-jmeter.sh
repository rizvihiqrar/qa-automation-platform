#!/usr/bin/env bash
# Installs Apache JMeter for the CI job: a pinned version, downloaded through scripts/retry.sh and
# checked against the SHA-512 Apache publishes, so a changed or damaged download fails here instead
# of running. Sets JMETER_HOME for the next steps.
#   bash packages/supply-chain-api/scripts/install-jmeter.sh
# Locally (Windows), unzip the same version anywhere and set JMETER_HOME; see JMETER-LESSON.md.
set -euo pipefail

VERSION=5.6.3
SHA512=5978a1a35edb5a7d428e270564ff49d2b1b257a65e17a759d259a9283fc17093e522fe46f474a043864aea6910683486340706d745fcdf3db1505fd71e689083
DEST="${RUNNER_TEMP:-/tmp}/jmeter"
FILE="$DEST/apache-jmeter-$VERSION.tgz"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"

mkdir -p "$DEST"
# The archive keeps every version at the same address; the mirror (dlcdn) drops old ones.
bash "$ROOT/scripts/retry.sh" curl -sSfL -o "$FILE" "https://archive.apache.org/dist/jmeter/binaries/apache-jmeter-$VERSION.tgz"
echo "$SHA512  $FILE" | sha512sum -c -
tar -xzf "$FILE" -C "$DEST"
HOME_DIR="$DEST/apache-jmeter-$VERSION"
"$HOME_DIR/bin/jmeter" --version | tail -n 3
if [ -n "${GITHUB_ENV:-}" ]; then echo "JMETER_HOME=$HOME_DIR" >> "$GITHUB_ENV"; fi
