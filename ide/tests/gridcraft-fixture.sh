#!/bin/sh
set -eu
test "$1" = convert
if test "$2" = source.dwg; then
    test "$3" = document.dxf
    printf 'converted drawing' > "$3"
    exit
fi
test "$2" = source.csv
test "$3" = document.xlsx
test ! -e note.txt
grep -q 'Tea,17' "$2"
rm "$2"
printf converted > "$3"
