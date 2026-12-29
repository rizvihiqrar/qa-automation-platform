#!/bin/sh
# DISK-1: no filesystem is 90% full or more.  DISK-2: no filesystem has used 90% of its inodes.
root=$1
limit=${DISK_LIMIT:-90}
usage() {
  # $1 = file, $2 = id, $3 = what is measured
  awk -v id="$2" -v what="$3" -v limit="$limit" '
    { sub(/\r$/, "") }
    NR > 1 && NF >= 6 {
      pct = $5; gsub("%", "", pct)
      if (pct == "-") next
      n++
      if (pct + 0 > top) { top = pct + 0; topmount = $6 }
      if (pct + 0 >= limit) bad = bad (bad == "" ? "" : ", ") $6 " " pct "%"
    }
    END {
      if (n == 0) print "FAIL " id "  " what ": no filesystems listed"
      else if (bad != "") print "FAIL " id "  " what " at or over " limit "%: " bad
      else print "PASS " id "  " what " under " limit "% on all " n " filesystems (highest " top "% on " topmount ")"
    }' "$1"
}
usage "$root/df.txt" DISK-1 "space"
usage "$root/dfi.txt" DISK-2 "inodes"
