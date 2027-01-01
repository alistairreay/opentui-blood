# Markdown for OpenTUI in Blood

`MarkdownRenderable`: a document drawn with the core's boxes, text, highlighted `code` and `text_table`. Blocks are read
by Blood's `md` package; the text inside them by `inline.blood`, because `md` does not report the markers that
`conceal: false` shows, nor text whose closing marker has not arrived yet.

```blood
let doc = markdown.Markdown.new(mut ui, parent, .{ content: "# Hello\n\nSome **bold** text.", streaming: true })
doc.append(mut ui, " And more.")
doc.set_streaming(mut ui, false)
```

- Headings, emphasis, strikethrough, code spans, links, lists, task markers, quotes, code blocks, tables, rules, math.
- `conceal` hides the source's markers; `set_conceal` changes it.
- `streaming`: more text is to come. Only the last block is read again, and a line whose meaning can still change waits.
- `syntax_style` names colours as the original does (`markup.heading.1`, `markup.strong`, `conceal`, `keyword`, ...).
  `opentui.SyntaxStyle.dark()` is the default; `opentui.SyntaxStyle.new()` starts empty.
- `table_options`: a boxed grid or plain columns, and how columns share the width.
- `hyperlinks`: whether links are clickable or show their URL. By default this follows the terminal: call `follow_caps`
  on `Event.Capabilities`.
- `inline_hook` rewrites the text of each paragraph, heading and cell, and `inline_hook_filter` limits it to those whose
  source holds one of its words. A span the hook gives a `target` is found again by `target_at(mut ui, x, y)`, so a click
  on an ID can mean something to the app. `rerun_inline_hook(mut ui) { source => ... }` runs it again on some of them.
- `render_block` shows a block another way, and `code_renderers` the code blocks of a language. Both add a node to
  `BlockRender.parent` and answer it; `default_render` puts the usual one inside a box of the app's own.
- `conceal_code` hides what a highlighter marks as concealed inside code blocks. `set_...` methods change the options.
- `blocks` lists the document's structure: each block's kind, source, text, language, cells and node.

```blood
fn framed(mut ui: opentui.Ui, mut r: markdown.BlockRender, _context: u64) -> Option<opentui.NodeId> {
    if r.block.kind != markdown.BlockKind.Code { return .None }
    let box = ui.box(r.parent, .{ border: true, title: r.block.lang.clone() })
    let _ = r.default_render(mut ui, box)
    .Some(box)
}
let doc = markdown.Markdown.new(mut ui, parent, .{ render_block: .Some(framed), content: text })
```

`examples/reader` streams a document: `blood run reader.main`.

## Differences from the original

- Code is highlighted by Blood's `syntax` package unless a highlighter is connected (see `opentui.tree_sitter`), so its
  languages and token colours differ.
- A list is loose only as CommonMark says. The original also spaces out a list with an item that ends in a table.
- While streaming, the original shows one more blank row after an open indented code block.
- Hooks and renderers are plain functions, as Blood cannot store a closure that captures. They get a number of the app's
  choosing last (`hook_context`, `render_context`).
- Table rows and cells are no blocks of their own: `BlockInfo.rows` holds what the cells show.
- `InlineSpan.math` never has the delimiters. The original's does when `conceal` is off, against its own description.
- A renderer is asked about a list each time it changes. The original sometimes misses an item that has just begun.
