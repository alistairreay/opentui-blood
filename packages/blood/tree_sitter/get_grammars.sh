#!/bin/sh
# Downloads the grammars that the original OpenTUI uses, at the versions it pins, and builds them with
# build_grammar.sh into the data folder, with the original's queries. It needs git and a C compiler.
#
#   get_grammars.sh [-d <data folder>]
#
# The data folder is the one build_grammar.sh uses unless given. Each download is checked against the commit
# that was tested; a tag that has moved since stops the script before anything of that grammar is built.
set -eu

here="$(cd "$(dirname "$0")" && pwd)"
queries="$here/../../core/src/lib/tree-sitter/assets"
data="${XDG_DATA_HOME:-$HOME/.local/share}/opentui"
while getopts d:h option; do
  case "$option" in
    d) data="$OPTARG" ;;
    *) sed -n '2,/^set /p' "$0" | sed '$d; s/^# \{0,1\}//' >&2; exit 2 ;;
  esac
done
[ -d "$queries" ] || { echo "The original's queries are not at $queries" >&2; exit 1; }

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# fetch <owner/repository> <tag> <commit>
fetch() {
  folder="$work/${1#*/}"
  git -c advice.detachedHead=false clone --quiet --depth 1 --branch "$2" "https://github.com/$1" "$folder"
  found="$(git -C "$folder" rev-parse HEAD)"
  [ "$found" = "$3" ] || { echo "$1 $2 is now commit $found, not $3. Not building it." >&2; exit 1; }
}

# build <source folder> <file type> [injections]
build() {
  if [ $# -eq 3 ]; then
    "$here/build_grammar.sh" -d "$data" -q "$queries/$2/highlights.scm" -i "$3" "$work/$1" "$2"
  else
    "$here/build_grammar.sh" -d "$data" -q "$queries/$2/highlights.scm" "$work/$1" "$2"
  fi
}

fetch tree-sitter/tree-sitter-javascript v0.25.0 44c892e0be055ac465d5eeddae6d3e194424e7de
fetch tree-sitter/tree-sitter-typescript v0.23.2 f975a621f4e7f532fe322e13c4f79495e0a7b2e7
fetch tree-sitter-grammars/tree-sitter-markdown v0.5.1 2dfd57f547f06ca5631a80f601e129d73fc8e9f0
fetch tree-sitter-grammars/tree-sitter-zig v1.1.2 b670c8df85a1568f498aa5c8cae42f51a90473c0

build tree-sitter-javascript javascript
build tree-sitter-typescript/typescript typescript
build tree-sitter-typescript/tsx typescriptreact
build tree-sitter-markdown/tree-sitter-markdown markdown "$queries/markdown/injections.scm"
build tree-sitter-markdown/tree-sitter-markdown-inline markdown_inline
build tree-sitter-zig zig
