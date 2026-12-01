#!/usr/bin/env bash
# Installs Apache JMeter for the CI job: a pinned version, checked against the SHA-512 Apache
# publishes, so a changed or damaged download fails here instead of running. Sets JMETER_HOME.
#   bash packages/supply-chain-api/scripts/install-jmeter.sh
# Locally (Windows), unzip the same version anywhere and set JMETER_HOME; see JMETER-LESSON.md.
#
# Where it comes from: the mirror (dlcdn) first, about 5 MB/s; the archive (about 165 KB/s, so
# 9 minutes for 87 MB, the first CI run of 2026-12-01) only when the mirror no longer has this
# version. The checksum makes either one safe. CI caches the file (ci.yml), so most runs skip both.
set -euo pipefail

VERSION=5.6.3
SHA512=5978a1a35edb5a7d428e270564ff49d2b1b257a65e17a759d259a9283fc17093e522fe46f474a043864aea6910683486340706d745fcdf3db1505fd71e689083
DEST="${RUNNER_TEMP:-/tmp}/jmeter"
FILE="$DEST/apache-jmeter-$VERSION.tgz"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
PATH_ON_SITE="jmeter/binaries/apache-jmeter-$VERSION.tgz"

verified() { [ -f "$FILE" ] && echo "$SHA512  $FILE" | sha512sum -c --quiet - 2>/dev/null; }

mkdir -p "$DEST"
if verified; then
  echo "JMeter $VERSION: cached copy, checksum OK"
else
  rm -f "$FILE"
  curl -sSfL --max-time 120 -o "$FILE" "https://dlcdn.apache.org/$PATH_ON_SITE" \
    || bash "$ROOT/scripts/retry.sh" curl -sSfL --max-time 900 -o "$FILE" "https://archive.apache.org/dist/$PATH_ON_SITE"
  echo "$SHA512  $FILE" | sha512sum -c -
fi
tar -xzf "$FILE" -C "$DEST"
HOME_DIR="$DEST/apache-jmeter-$VERSION"
"$HOME_DIR/bin/jmeter" --version | tail -n 3
if [ -n "${GITHUB_ENV:-}" ]; then echo "JMETER_HOME=$HOME_DIR" >> "$GITHUB_ENV"; fi
