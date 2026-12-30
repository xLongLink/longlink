#!/bin/sh
set -eu
test "$1" = convert
test "$2" = source.csv
test "$3" = document.xlsx
test ! -e note.txt
grep -q 'Tea,17' "$2"
rm "$2"
printf converted > "$3"
