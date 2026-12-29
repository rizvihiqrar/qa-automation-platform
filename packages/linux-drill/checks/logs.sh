#!/bin/sh
# LOG-1: no log over 50 MB.  LOG-2: fewer than 5 ERROR lines in the last 100 lines of app.log.
# LOG-3: app.log written in the last 24 hours (measured against now.txt, so the drill is repeatable).
# LOG-4: app.log has been rotated at least once (app.log.1, app.log.1.gz or a dated name such as app.log-20261228).
root=$1
maxbytes=${LOG_MAX_BYTES:-52428800}
errlimit=${ERROR_LIMIT:-5}
awk -v max="$maxbytes" '
  { sub(/\r$/, "") }
  NF >= 8 && $1 ~ /^-/ {
    n++
    if ($5 + 0 > max) bad = bad (bad == "" ? "" : ", ") $8 " " int($5 / 1048576) " MB"
  }
  END {
    if (bad != "") print "FAIL LOG-1  log over " int(max / 1048576) " MB: " bad
    else print "PASS LOG-1  all " n " log files are under " int(max / 1048576) " MB"
  }' "$root/logs.txt"
if [ -f "$root/var/log/app.log" ]; then
  errors=$(tail -n 100 "$root/var/log/app.log" | grep -c ' ERROR ')
  if [ "$errors" -ge "$errlimit" ]; then
    echo "FAIL LOG-2  $errors ERROR lines in the last 100 lines of app.log (limit is under $errlimit)"
  else
    echo "PASS LOG-2  $errors ERROR lines in the last 100 lines of app.log (limit is under $errlimit)"
  fi
else
  echo "FAIL LOG-2  var/log/app.log is missing"
fi
awk -v now="$(tr -d "\r" < "$root/now.txt")" '
  function minutes(date, time,    d, t) {
    split(date, d, "-"); split(time, t, ":")
    y = d[1] + 0; m = d[2] + 0
    if (m <= 2) { y--; m += 12 }
    days = 365 * y + int(y / 4) - int(y / 100) + int(y / 400) + int((153 * (m - 3) + 2) / 5) + d[3]
    return days * 1440 + t[1] * 60 + t[2]
  }
  BEGIN { split(now, p, " "); nowmin = minutes(p[1], p[2]) }
  { sub(/\r$/, "") }
  $8 == "app.log" { found = 1; age = nowmin - minutes($6, $7) }
  END {
    if (!found) print "FAIL LOG-3  app.log is not in the listing"
    else if (age < 0) print "FAIL LOG-3  app.log is dated after the snapshot time (check the clock)"
    else if (age > 1440) print "FAIL LOG-3  app.log was last written " int(age / 60) " hours ago (limit is 24)"
    else print "PASS LOG-3  app.log was last written " int(age / 60) " hours ago (limit is 24)"
  }' "$root/logs.txt"
if tr -d "\r" < "$root/logs.txt" | grep -q ' app\.log[.-][0-9][0-9]*\(\.gz\)\{0,1\}$'; then
  echo "PASS LOG-4  app.log has a rotated copy"
else
  echo "FAIL LOG-4  app.log has no rotated copy (app.log.1 or app.log-20261228)"
fi
