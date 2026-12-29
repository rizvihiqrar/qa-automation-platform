#!/bin/sh
# SVC-1: every required service is active and running (names come from required-services.txt, default sshd cron app-api).
# SVC-2: no service is in the failed state.
root=$1
if [ -f "$root/required-services.txt" ]; then required=$(tr -d '\r' < "$root/required-services.txt" | grep -v '^#' | grep -v '^[[:space:]]*$' | sed 's/\.service$//' | tr '\n' ' '); else required="sshd cron app-api"; fi
awk -v required="$required" '
  { sub(/\r$/, ""); sub(/^[^A-Za-z0-9]+/, "") }
  NF >= 4 { state[$1] = $3 "/" $4 }
  END {
    n = split(required, want, " ")
    if (n == 0) { print "FAIL SVC-1  no required services are listed (required-services.txt is empty)"; exit }
    for (i = 1; i <= n; i++) {
      key = want[i] ".service"
      if (!(key in state)) bad = bad (bad == "" ? "" : ", ") want[i] " (not listed)"
      else if (state[key] != "active/running") bad = bad (bad == "" ? "" : ", ") want[i] " (" state[key] ")"
    }
    if (bad != "") print "FAIL SVC-1  required service not running: " bad
    else print "PASS SVC-1  all " n " required services are active and running"
  }' "$root/services.txt"
awk '
  { sub(/\r$/, ""); sub(/^[^A-Za-z0-9]+/, "") }
  NF >= 4 && $3 == "failed" { bad = bad (bad == "" ? "" : ", ") $1 }
  END {
    if (bad != "") print "FAIL SVC-2  failed services: " bad
    else print "PASS SVC-2  no service is in the failed state"
  }' "$root/services.txt"
