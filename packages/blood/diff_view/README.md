# diff_view: unified and split diffs

OpenTUI's `DiffRenderable` for the Blood port.

```blood
let view = diff_view.DiffView.new(mut ui, parent, .{
    diff: patch, view: .Split, filetype: "blood", wrap_mode: .Word, sync_scroll: true, layout: .{ flex_grow: 1.0 },
})
view.set_diff(mut ui, newer_patch)
view.change(mut ui) { o => { o.view = .Unified } }
```

`DiffOptions` has the original's options under their names in snake_case. `change` takes the place of its setters. The
line-number gutter itself is in `opentui` (`Ui.line_numbers`), and works beside any `code`, `text` or `textarea`.
`hunk_row_offsets` gives the rows to jump to; `Ui.set_code_scroll` goes there. `set_line_color`,
`set_line_colors`, `highlight_lines` and their `clear_` forms colour lines of both panes. `examples/review` shows a diff that
follows a text field, with a scrollbar.

Where it differs from the original:

- Lines after a hunk's counts are ignored, as OpenTUI's `diff.conformance.json` asks. Its own view shows an error.
- An empty diff clears the view, and CRLF patches get no extra last line.
- Line numbers in `highlight_lines` never count the blank rows that line up wrapped lines.
- `wrap_mode` defaults to `.None`.
- Code is coloured by Blood's lexer until a highlighter is connected (`opentui.tree_sitter`, or any other through
  `Ui.connect_highlighter`). `highlighter` says which one it asks, in place of `treeSitterClient`.

[diff_parity](../diff_parity/README.md) compares it with the original.
