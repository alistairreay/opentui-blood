# Highlighting against the original

The `.ts` files run `@opentui/core` and write a script and what came of it; `main.blood` replays the script.

```bash
blood build syntax_parity.main --release -o /tmp/sp         # from packages/blood
S=$PWD/syntax_parity
mkdir /tmp/syn && cd /tmp/syn && bun add @opentui/core@0.9.19
```

`styled.ts` highlights files with the original's own grammars, and compares what is made of those highlights: the styled
pieces, with and without `conceal`, the links found in them, and the frames of `CodeRenderable`. `grammar.ts` compares the
clients with one grammar that both load: whole texts, texts that grow, and buffers under random edits. It needs the grammar
twice, as `.wasm` and as the library `tree_sitter/build_grammar.sh` makes. The head of each file shows its arguments.

31 December 2026:

- `styled.ts`, JavaScript, TypeScript, TSX, Zig and Markdown, seeds 1 to 4: about 3,000 sections, all identical.
- `grammar.ts` with Blood's grammar, 4 seeds of 80 texts: highlights are identical but for 1 to 10 of about 550 sections a
  seed, all in broken source (see `../tree_sitter/README.md`). The events after edits differ in 14 to 24 of about 180,
  because the original asks for half the changed range; with that copied, at least 235 of 240 texts match throughout.
- The same with Tree-sitter 0.20.8 and with 0.25.10.

`grammars.ts` compares the client with the original's on the grammars both really use: `main.blood`'s `grammars` mode
reads the libraries `tree_sitter/get_grammars.sh` builds. 1 January 2027, Tree-sitter 0.25.10, JavaScript, TypeScript,
TSX, Zig and Markdown:

- 4 seeds of 250 pieces cut from the repository: 37 differ. 35 hold syntax errors, and the other 2 are Markdown that
  stops at a fence's opening line.
- 67 whole files: 1 differs, in a Markdown file with a fenced snippet that is not valid TypeScript.
