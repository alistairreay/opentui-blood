#!/bin/sh
# Builds a Tree-sitter grammar that you have the C sources of into the shared library that `opentui.tree_sitter`
# loads, and puts it with its queries in a data folder. Nothing is downloaded.
#
#   build_grammar.sh [options] <source folder> [file type]
#
# The source folder is a grammar's repository, or the folder in it that holds `src/parser.c`. The file type is the
# grammar's own name unless given.
#
#   -d <folder>   the data folder (default: $XDG_DATA_HOME/opentui, or ~/.local/share/opentui)
#   -q <file>     a highlights query, in place of the source's queries/highlights.scm; may be given more than once
#   -i <file>     an injections query, in place of queries/injections.scm
#   -o <file>     only build this library, and install nothing
#
# `CC` and `CXX` name the compilers.
set -eu

usage() { sed -n '2,/^set /p' "$0" | sed '$d; s/^# \{0,1\}//' >&2; exit 2; }

data="${XDG_DATA_HOME:-$HOME/.local/share}/opentui"
out=""
highlights=""
injections=""
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
while getopts d:q:i:o:h option; do
  case "$option" in
    d) data="$OPTARG" ;;
    q) cat "$OPTARG" >> "$work/highlights.scm"; echo >> "$work/highlights.scm"; highlights="$work/highlights.scm" ;;
    i) injections="$OPTARG" ;;
    o) out="$OPTARG" ;;
    *) usage ;;
  esac
done
shift $((OPTIND - 1))
[ $# -ge 1 ] && [ $# -le 2 ] || usage

source="${1%/}"
if [ -f "$source/src/parser.c" ]; then src="$source/src"
elif [ -f "$source/parser.c" ]; then src="$source"; source="$(dirname "$source")"
else echo "$source has no src/parser.c. If it has a grammar.js, run 'tree-sitter generate' there first." >&2; exit 1
fi

name="$(sed -n 's/.*[ *]tree_sitter_\([A-Za-z0-9_]*\)(void) *{.*/\1/p' "$src/parser.c" | grep -v _external_scanner_ | head -n 1)"
[ -n "$name" ] || { echo "$src/parser.c defines no tree_sitter_... function" >&2; exit 1; }
filetype="${2:-$name}"

objects=""
"${CC:-cc}" -c -fPIC -O2 -std=c11 -w -I"$src" -o "$work/parser.o" "$src/parser.c"
objects="$work/parser.o"
link="${CC:-cc}"
if [ -f "$src/scanner.c" ]; then
  "${CC:-cc}" -c -fPIC -O2 -std=c11 -w -I"$src" -o "$work/scanner.o" "$src/scanner.c"
  objects="$objects $work/scanner.o"
elif [ -f "$src/scanner.cc" ]; then
  "${CXX:-c++}" -c -fPIC -O2 -w -I"$src" -o "$work/scanner.o" "$src/scanner.cc"
  objects="$objects $work/scanner.o"
  link="${CXX:-c++}"
fi
# shellcheck disable=SC2086 # the objects are paths this script made, without spaces in them
"$link" -shared -o "$work/grammar.so" $objects

if [ -n "$out" ]; then
  cp "$work/grammar.so" "$out"
  echo "$out: tree_sitter_$name"
  exit 0
fi

root="$data/tree-sitter"
mkdir -p "$root/languages" "$root/queries/$filetype"
# A running app may have the old one open, so it is replaced, not written over.
cp "$work/grammar.so" "$root/languages/.$filetype.new"
mv "$root/languages/.$filetype.new" "$root/languages/$filetype.so"
echo "$root/languages/$filetype.so: tree_sitter_$name"

find_query() {
  for folder in "$source/queries" "$src/../queries" "$source/../queries" "$source/../../queries"; do
    if [ -f "$folder/$1.scm" ]; then echo "$folder/$1.scm"; return; fi
  done
}
[ -n "$highlights" ] || highlights="$(find_query highlights)"
[ -n "$injections" ] || injections="$(find_query injections)"
if [ -n "$highlights" ]; then
  cp "$highlights" "$root/queries/$filetype/highlights.scm"
  echo "$root/queries/$filetype/highlights.scm"
else
  echo "No highlights query: put one at $root/queries/$filetype/highlights.scm" >&2
fi
if [ -n "$injections" ]; then
  cp "$injections" "$root/queries/$filetype/injections.scm"
  echo "$root/queries/$filetype/injections.scm"
fi
