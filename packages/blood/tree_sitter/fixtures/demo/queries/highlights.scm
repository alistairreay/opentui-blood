(keyword) @keyword
(identifier) @variable
(call name: (identifier) @function)
((identifier) @constant
  (#match? @constant "^[A-Z][A-Z_]*$"))
((identifier) @variable.builtin
  (#any-of? @variable.builtin "self" "this"))
((identifier) @variable.odd
  (#lua-match? @variable.odd "^_[%d]*[a-z]+$"))
(number) @number
(string) @string
(comment) @comment
(operator) @operator
(heading) @markup.heading
((heading (heading_marker) @conceal)
  (#set! conceal ""))
(fence) @markup.raw.block
((fence_delimiter) @conceal
  (#set! conceal "")
  (#set! conceal_lines ""))
((info_string) @conceal
  (#set! conceal "")
  (#set! conceal_lines ""))
