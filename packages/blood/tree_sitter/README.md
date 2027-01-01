# opentui.tree_sitter: highlighting with Tree-sitter grammars

OpenTUI's `TreeSitterClient` for Blood. The Tree-sitter runtime and the grammars are shared libraries that the app opens
while it runs. Without them code keeps the colours of Blood's own lexer, so the same program works on any machine.

```blood
provide { std.Unsafe, opentui.Live, opentui.tree_sitter.Live } {
    let client = opentui.tree_sitter.TreeSitterClient.new(.{ data_path: opentui.tree_sitter.default_data_path("myapp") })
    let ui = opentui.Ui.new(80, 24)
    client.connect(mut ui)                 // every `code`, Markdown and diff in `ui` now waits for the client
    // ... build the screen, then, and after every change:
    client.sync(mut ui)
}
```

`examples/viewer` is a whole program: `blood run viewer.main -- file.ts`.

## Getting grammars

The package comes with no grammar, and the program downloads none. It needs two things on the machine:

- Tree-sitter itself: `libtree-sitter.so` or `.dylib` (macOS: `brew install tree-sitter`), or a path in
  `ClientOptions.runtime`. The original's JavaScript and Markdown grammars are ABI 15 and need Tree-sitter 0.25 or
  later. Ubuntu 24.04's `libtree-sitter0` is 0.20, which reads only ABI 13 and 14; the client says so in `take_events`.
- The grammars. For those the original uses, with its queries:

```bash
tree_sitter/get_grammars.sh                                          # needs git and a C compiler
```

It downloads them from GitHub at the versions below, checks each against a fixed commit, and builds them into the data
folder. For any other grammar, `build_grammar.sh` turns its C sources into a library and puts it there with its queries:

```bash
tree_sitter/build_grammar.sh path/to/tree-sitter-javascript            # needs a C compiler
tree_sitter/build_grammar.sh -q my-highlights.scm path/to/grammar zig  # with another query, under another name
```

The client knows these by itself once they are in the data folder (the original ships them built for WebAssembly).
They are MIT licensed:

| File type                      | Grammar the original uses                                           |
| ------------------------------ | ------------------------------------------------------------------- |
| `javascript` (`javascriptreact`) | tree-sitter/tree-sitter-javascript 0.25.0                         |
| `typescript`, `typescriptreact` | tree-sitter/tree-sitter-typescript 0.23.2 (its `typescript` and `tsx`) |
| `markdown`, `markdown_inline`  | tree-sitter-grammars/tree-sitter-markdown 0.5.1                     |
| `zig`                          | tree-sitter-grammars/tree-sitter-zig 1.1.2                          |

Their queries, as the original changed them, are in `packages/core/src/lib/tree-sitter/assets`. A library is code that
runs in your app, so only use ones you trust.

Any other grammar is one call:

```blood
client.add_filetype_parser(.{
    filetype: "toml", aliases: ["tml"], library: "/opt/grammars/toml.so", highlights: ["/opt/grammars/toml-highlights.scm"],
})
```

`injections` and `injection_mapping` highlight languages inside others, as Markdown's fences.

## The client

- `highlight_once` gives a text's highlights, and `styled_text` its spans for `Ui.text`.
- `create_buffer`, `update_buffer(id, edits, content, version)`, `reset_buffer` and `remove_buffer` follow a text that
  changes: only what an edit touched is read again. `Edit.between(old, new)` makes the edit. Results come from `take_events`.
- `preload_parser`, `performance`, `set_data_path`, `clear_cache`, `close`.
- Queries may use `#eq?`, `#match?`, `#any-of?`, `#lua-match?`, their `not-` and `any-` forms, and `#set!` for `conceal`,
  `conceal_lines`, `priority` and injections.
- File types: `opentui.path_to_filetype`, `ext_to_filetype` and `info_string_to_filetype`.

## Where it differs from the original

- Calls answer at once, on the caller's thread: there is no worker, so no promises and no `initialize`. `sync` is the
  only thing to call after a change, and costs nothing when no code changed.
- Nothing is fetched from URLs, so there is no disk cache: `clear_cache` closes the grammars in memory.
- Paths are a grammar's own library, not a `.wasm` file.
- Offsets count bytes of UTF-8. The original counts UTF-16 units.
- After an edit the original looks for changed highlights in half the range it should, and can leave lines stale.
- In code with syntax errors a few highlights differ, as Tree-sitter weighs errors by bytes and the original's texts are
  UTF-16. That includes Markdown that stops at a fence's opening line, which is highlighted from the newline on.

`syntax_parity/` compares the two. The tests here build the small grammar in `fixtures/demo` with `cc`.
