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
- `inline_hook` rewrites the text of each paragraph, heading and cell. `blocks` lists the document's structure.

`examples/reader` streams a document: `blood run reader.main`.

## Differences from the original

- Code is highlighted by Blood's `syntax` package, not tree-sitter, so its languages and token colours differ.
- A list is loose only as CommonMark says. The original also spaces out a list with an item that ends in a table.
- While streaming, the original shows one more blank row after an open indented code block.
- `inline_hook` is a plain function: Blood cannot store a closure that captures.
- Not here: `renderBlock` and other custom block renderers, `inlineHookFilter`, the hook's click targets, `concealCode`.
