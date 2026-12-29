#!/bin/sh
# Runs every check in ../checks against one snapshot folder and prints a PASS or FAIL line for each.
# Usage: sh bin/drill.sh <snapshot folder>        Exit code: 0 all pass, 1 something failed, 2 bad input.
here=$(cd "$(dirname "$0")/.." && pwd)
root=${1:-}
if [ -z "$root" ] || [ ! -d "$root" ]; then
  echo "usage: sh bin/drill.sh <snapshot folder>" >&2
  exit 2
fi
for f in df.txt dfi.txt logs.txt services.txt perms.txt now.txt; do
  if [ ! -f "$root/$f" ]; then
    echo "the snapshot has no $f" >&2
    exit 2
  fi
done
total=0
failed=0
for check in disk logs services permissions; do
  if ! out=$(sh "$here/checks/$check.sh" "$root"); then
    echo "the $check checks stopped with an error" >&2
    exit 2
  fi
  printf '%s\n' "$out"
  n=$(printf '%s\n' "$out" | grep -c '^\(PASS\|FAIL\) ')
  f=$(printf '%s\n' "$out" | grep -c '^FAIL ')
  total=$((total + n))
  failed=$((failed + f))
done
echo "$total checks: $((total - failed)) pass, $failed fail"
if [ "$total" -ne 13 ]; then
  echo "expected 13 checks and a script printed $total" >&2
  exit 2
fi
[ "$failed" -eq 0 ]
