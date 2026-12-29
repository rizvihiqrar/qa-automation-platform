#!/bin/sh
# perms.txt has one line per path: <octal mode> <owner> <group> <path>   (from: find ... -printf '%m %u %g %p\n')
# PERM-1 /etc/shadow is 640 or tighter.  PERM-2 no world-writable file outside the temp folders.
# PERM-3 every file in an .ssh folder except public keys, authorized_keys, known_hosts and config is readable by the owner only.  PERM-4 everything under /opt/app belongs to app.
# PERM-5 only the allowed programs are setuid.
root=$1
clean=$(mktemp)
trap 'rm -f "$clean"' EXIT
tr -d '\r' < "$root/perms.txt" > "$clean"
allowed=${SETUID_ALLOWED:-"/usr/bin/sudo /usr/bin/passwd /usr/bin/su /usr/bin/mount"}
awk '
  function pad(m) { while (length(m) < 4) m = "0" m; return m }
  function dig(m, i) { return substr(pad(m), i, 1) + 0 }
  $4 == "/etc/shadow" { found = 1; m = $1; if (dig(m, 4) != 0 || (dig(m, 3) != 0 && dig(m, 3) != 4) || dig(m, 2) > 6 || dig(m, 1) != 0 || $2 != "root") bad = m " " $2 }
  END {
    if (!found) print "FAIL PERM-1  /etc/shadow is not in the listing"
    else if (bad != "") print "FAIL PERM-1  /etc/shadow is " bad " (needs 640 or tighter, owned by root)"
    else print "PASS PERM-1  /etc/shadow is 640 or tighter and owned by root"
  }' "$clean"
awk '
  function dig(m, i) { while (length(m) < 4) m = "0" m; return substr(m, i, 1) + 0 }
  {
    o = dig($1, 4)
    if (o == 2 || o == 3 || o == 6 || o == 7) {
      if ($4 ~ /^\/(tmp|var\/tmp|dev\/shm)(\/|$)/) next
      if (dig($1, 1) % 2 == 1) next
      bad = bad (bad == "" ? "" : ", ") $4 " (" $1 ")"
    }
  }
  END {
    if (bad != "") print "FAIL PERM-2  world-writable outside the temp folders: " bad
    else print "PASS PERM-2  no world-writable files outside the temp folders"
  }' "$clean"
awk '
  function dig(m, i) { while (length(m) < 4) m = "0" m; return substr(m, i, 1) + 0 }
  $4 ~ /\/\.ssh\/[^\/]+$/ && $4 !~ /\.pub$/ && $4 !~ /\/(authorized_keys|known_hosts|config)$/ {
    n++
    if (dig($1, 3) != 0 || dig($1, 4) != 0) bad = bad (bad == "" ? "" : ", ") $4 " (" $1 ")"
  }
  END {
    if (bad != "") print "FAIL PERM-3  private SSH key open to others: " bad
    else if (n == 0) print "PASS PERM-3  no private SSH keys are listed"
    else print "PASS PERM-3  " n " private SSH " (n == 1 ? "key is" : "keys are") " readable by the owner only"
  }' "$clean"
awk '
  $4 == "/opt/app" || $4 ~ /^\/opt\/app\// { n++; if ($2 != "app") bad = bad (bad == "" ? "" : ", ") $4 " (" $2 ")" }
  END {
    if (n == 0) print "FAIL PERM-4  nothing under /opt/app is listed"
    else if (bad != "") print "FAIL PERM-4  not owned by app: " bad
    else print "PASS PERM-4  " n " " (n == 1 ? "path" : "paths") " under /opt/app, all owned by app"
  }' "$clean"
awk -v allowed="$allowed" '
  function dig(m, i) { while (length(m) < 4) m = "0" m; return substr(m, i, 1) + 0 }
  BEGIN { k = split(allowed, a, " "); for (i = 1; i <= k; i++) ok[a[i]] = 1 }
  dig($1, 1) >= 4 { n++; if (!($4 in ok)) bad = bad (bad == "" ? "" : ", ") $4 " (" $1 ")" }
  END {
    if (bad != "") print "FAIL PERM-5  setuid program not on the allowed list: " bad
    else print "PASS PERM-5  " n+0 " setuid " (n == 1 ? "program is" : "programs are") " on the allowed list"
  }' "$clean"
