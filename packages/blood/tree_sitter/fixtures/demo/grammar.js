// A small language for this package's tests: statements, headings and fences with other languages inside.
//
//     tree-sitter generate --abi 14
module.exports = grammar({
  name: "demo",
  extras: () => [/[ \t\r]/],
  word: ($) => $.identifier,
  rules: {
    document: ($) => repeat(choice($.heading, $.fence, $._token, "\n")),
    heading: ($) => seq($.heading_marker, $.inline),
    heading_marker: () => /#+/,
    inline: () => token(prec(-1, /[^#\s][^\n]*/)),
    fence: ($) =>
      seq(alias("```", $.fence_delimiter), optional($.info_string), "\n", optional($.code_fence_content), alias("```", $.fence_delimiter)),
    info_string: ($) => $.language,
    language: ($) => $.identifier,
    code_fence_content: () => repeat1(token(prec(1, /[^`\n]*\n/))),
    _token: ($) => choice($.keyword, $.call, $.identifier, $.number, $.string, $.comment, $.operator, $.block),
    keyword: () => choice("let", "fn", "if"),
    call: ($) => prec(1, seq(field("name", $.identifier), "(", repeat($._token), ")")),
    block: ($) => seq("{", repeat(choice($._token, "\n")), "}"),
    identifier: () => /[A-Za-z_\u00e0-\u00ff]+/,
    number: () => /[0-9]+/,
    string: () => /"[^"\n]*"/,
    comment: () => token(seq("//", /[^\n]*/)),
    operator: () => choice("=", "+", "-", "*", ","),
  },
});
